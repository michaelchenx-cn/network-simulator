import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuth, HttpError } from './auth.mjs';
import { createSubmissions } from './submissions.mjs';
import { sendSubmissionCsv } from './submission-csv.mjs';
import { questionTimings } from './exam-timing.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const maxBody = 2 * 1024 * 1024;
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.pdf': 'application/pdf',
};

function json(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

function redirect(response, { location, cookies }) {
  response.writeHead(303, { Location: location, 'Set-Cookie': cookies });
  response.end();
}

function requestUrl(request, appOrigin) {
  let origin = appOrigin;
  if (!origin) {
    if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(request.headers.host || '')) {
      throw new HttpError(503, '应用访问地址尚未配置。');
    }
    origin = 'http://' + request.headers.host;
  }
  const url = new URL(request.url, origin);
  if (url.origin !== origin) throw new HttpError(400, '无效的请求地址。');
  return url;
}

async function readBody(request, url) {
  if (request.headers.origin !== url.origin) throw new HttpError(403, '禁止跨站提交。');
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
    throw new HttpError(415, '需要 JSON 提交。');
  }
  if (Number(request.headers['content-length']) > maxBody) throw new HttpError(413, '操作记录过大。');
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBody) throw new HttpError(413, '操作记录过大。');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, '提交记录格式无效。');
  }
}

async function servePage(request, response, pathname) {
  let path;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, '无效的请求地址。');
  }
  if (path === '/') path = '/index.html';
  const type = mime[extname(path)];
  const filename = resolve(root, '.' + path);
  if (!type || !filename.startsWith(resolve(root) + sep) ||
    (!/^\/(?:index|teacher)\.html$/.test(path) && !/^\/(?:css|js|docs)\/[^/]+$/.test(path))) {
    throw new HttpError(404, '页面不存在。');
  }
  let contents;
  try {
    contents = await readFile(filename);
  } catch (error) {
    if (error.code === 'ENOENT') throw new HttpError(404, '页面不存在。');
    throw error;
  }
  if (path === '/index.html') contents = contents.toString().replace('<html', '<html data-managed-exam="true"');
  response.writeHead(200, { 'Content-Type': type });
  response.end(request.method === 'HEAD' ? undefined : contents);
}

export function createExamServer({ env = process.env, fetcher, submissions = createSubmissions(env) } = {}) {
  const auth = createAuth(env, fetcher);
  const appOrigin = env.APP_ORIGIN ? new URL(env.APP_ORIGIN).origin : '';
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
    try {
      const method = request.method;
      if (request.url === '/api/health' && method === 'GET') return json(response, 200, { ok: true });
      const url = requestUrl(request, appOrigin);
      if (method === 'GET' && url.pathname === '/api/auth/login') return redirect(response, auth.begin(url));
      if (method === 'GET' && url.pathname === '/api/auth/callback') return redirect(response, await auth.callback(request, url));
      if (method === 'GET' && url.pathname === '/api/auth/me') {
        return json(response, 200, { ok: true, user: await auth.user(request) });
      }
      if (url.pathname === '/api/exam/settings' && ['GET', 'POST'].includes(method)) {
        const user = await auth.user(request, method === 'POST');
        const settings = method === 'POST'
          ? await submissions.saveSettings(user.schoolId, (await readBody(request, url))?.endOnLeave)
          : await submissions.getSettings(user.schoolId);
        return json(response, 200, { ok: true, ...settings });
      }
      if (method === 'POST' && url.pathname === '/api/exam/attempts') {
        const user = await auth.user(request);
        const input = await readBody(request, url);
        return json(response, 200, { ok: true, ...await submissions.startAttempt(user, input?.attemptId) });
      }
      const attemptId = url.pathname.match(/^\/api\/exam\/attempts\/([\da-f-]+)$/i)?.[1];
      if (attemptId && ['GET', 'POST'].includes(method)) {
        const user = await auth.user(request);
        const attempt = method === 'POST'
          ? await submissions.noteLeave(user, attemptId, (await readBody(request, url))?.count)
          : await submissions.getAttempt(user, attemptId);
        return json(response, 200, { ok: true, ...attempt });
      }
      if (method === 'POST' && url.pathname === '/api/exam/submissions') {
        const user = await auth.user(request);
        const report = await readBody(request, url);
        if (report?.expectedUserId !== user.userId || report?.expectedSchoolId !== user.schoolId) {
          throw new HttpError(409, '请使用开始测试时的云谷账号提交。');
        }
        await submissions.save(user, report);
        return json(response, 200, { ok: true });
      }
      if (method === 'GET' && url.pathname === '/api/teacher/submissions') {
        const teacher = await auth.user(request, true);
        const before = url.searchParams.get('before');
        if (before !== null && !/^[1-9]\d{0,17}$/.test(before)) throw new HttpError(400, '页码无效。');
        const query = url.searchParams.get('q') || '';
        return json(response, 200, { ok: true, ...await submissions.list(teacher.schoolId, { query, before }) });
      }
      if (method === 'GET' && url.pathname === '/api/teacher/submissions.csv') {
        const teacher = await auth.user(request, true);
        const id = url.searchParams.get('id');
        if (id !== null && !/^[1-9]\d{0,17}$/.test(id)) throw new HttpError(400, '提交编号无效。');
        const records = id ? [await submissions.read(teacher.schoolId, id)] :
          await submissions.findForExport(teacher.schoolId, url.searchParams.get('q') || '');
        return await sendSubmissionCsv(response, records, id);
      }
      const id = url.pathname.match(/^\/api\/teacher\/submissions\/([1-9]\d{0,17})$/)?.[1];
      if (method === 'GET' && id) {
        const teacher = await auth.user(request, true);
        const submission = await submissions.read(teacher.schoolId, id);
        return json(response, 200, { ok: true, submission, questionTimings: questionTimings(submission) });
      }
      if (url.pathname.startsWith('/api/') || !['GET', 'HEAD'].includes(method)) {
        throw new HttpError(404, '接口不存在。');
      }
      return await servePage(request, response, url.pathname);
    } catch (error) {
      if (!response.destroyed) {
        if (error instanceof HttpError) json(response, error.status, { ok: false, error: error.message });
        else {
          console.error('Exam request failed:', error.code || error.name);
          json(response, 503, { ok: false, error: '服务暂不可用，请稍后重试。' });
        }
      }
    }
  });
  server.on('close', () => submissions.close());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080);
  const host = process.env.HOST || (process.env.APP_ORIGIN ? '0.0.0.0' : '127.0.0.1');
  createExamServer().listen(port, host, () => console.log('Network Simulator listening on ' + host + ':' + port));
}
