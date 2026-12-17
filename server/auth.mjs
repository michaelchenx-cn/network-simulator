import { randomBytes, randomUUID } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const flowName = 'ns_exam_login';
const stateCookieName = origin => (origin.protocol === 'https:' ? '__Host-' : '') + flowName;
const loginDuration = 600;
const token = value => typeof value === 'string' && /^[^\s;,\x00-\x1f\x7f]{1,4096}$/.test(value);
const cookieValues = (request, name) => (request.headers.cookie || '').split(';')
  .map(part => part.trim()).filter(part => part.startsWith(name + '=')).map(part => part.slice(name.length + 1));

function cookie(origin, name, value, maxAge) {
  const attributes = ['Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (origin.protocol === 'https:') attributes.push('Secure');
  if (maxAge !== undefined) attributes.push('Max-Age=' + maxAge);
  return [name + '=' + value, ...attributes].join('; ');
}

export function createAuth(env, fetcher = fetch) {
  const provider = new URL(env.YUNGU_LOGIN_ORIGIN || 'https://login.yungu.org');
  if (provider.protocol !== 'https:' || provider.href !== provider.origin + '/') {
    throw new Error('YUNGU_LOGIN_ORIGIN must be an HTTPS origin');
  }
  const school = env.YUNGU_HOST_SCHOOL_ID;
  const teacher = env.EXAM_TEACHER_USER_ID;

  function configured() {
    if (!/^[1-9]\d*$/.test(school || '') || !/^[^\s]{1,100}$/.test(teacher || '')) {
      throw new HttpError(503, '云谷登录尚未配置。');
    }
  }

  async function verify(sessionId, ticket) {
    if (!token(sessionId)) throw new HttpError(401, '请先登录云谷。');
    let data;
    try {
      const response = await fetcher(new URL('/userAuth', provider), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(ticket ? { sessionId, ticket } : { sessionId }),
      });
      if ([401, 403].includes(response.status)) throw new HttpError(401, '请重新登录云谷。');
      if (!response.ok) throw new Error();
      data = await response.json();
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(503, '云谷登录服务暂不可用。');
    }
    if (data?.status === false || data?.unauthorized === true) throw new HttpError(401, '请重新登录云谷。');
    if (data?.status !== true || (data.code !== undefined && data.code !== 1001)) {
      throw new HttpError(503, '云谷登录服务暂不可用。');
    }
    const profile = data.content || {};
    const userId = String(profile.userId ?? profile.currentUserId ?? profile.userInfo?.userId ?? profile.userInfo?.id ?? '');
    const schoolId = String(profile.schoolId ?? '');
    if (!/^[^\s]{1,100}$/.test(userId) || !/^[1-9]\d{0,31}$/.test(schoolId)) {
      throw new HttpError(401, '无法确认云谷账号。');
    }
    if (schoolId !== school) throw new HttpError(403, '此测试仅向本校账号开放。');
    const name = String(profile.userName || profile.name || profile.userInfo?.name || userId).slice(0, 150);
    return { userId, schoolId, name, teacher: userId === teacher };
  }

  async function user(request, teacherOnly = false) {
    configured();
    const sessions = cookieValues(request, 'SESSION').filter(token).slice(0, 2);
    for (const session of sessions) {
      let identity;
      try {
        identity = await verify(session);
      } catch (error) {
        if (error.status === 401) continue;
        throw error;
      }
      if (teacherOnly && !identity.teacher) throw new HttpError(403, '当前账号没有查阅权限。');
      return identity;
    }
    throw new HttpError(401, '请先登录云谷。');
  }

  function begin(url) {
    configured();
    const next = url.searchParams.get('next') === 'teacher' ? '/teacher.html' : '/?exam=1';
    const state = randomBytes(32).toString('base64url');
    const flow = Buffer.from(JSON.stringify({ state, next, at: Date.now() })).toString('base64url');
    const callback = new URL('/api/auth/callback', url);
    callback.searchParams.set('state', state);
    const login = new URL('/cas/login', provider);
    login.searchParams.set('service', callback.href);
    login.searchParams.set('hostSchoolId', school);
    return { location: login.href, cookies: [cookie(url, stateCookieName(url), flow, loginDuration)] };
  }

  async function callback(request, url) {
    configured();
    const name = stateCookieName(url);
    const cookies = [cookie(url, name, '', 0)];
    const raw = cookieValues(request, name)[0];
    const states = url.searchParams.getAll('state');
    const tickets = url.searchParams.getAll('ticket');
    let next = '/?exam=1';
    try {
      const flow = JSON.parse(Buffer.from((raw || '').slice(0, 8192), 'base64url').toString());
      if (states.length !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(states[0]) || states[0] !== flow.state ||
        !Number.isSafeInteger(flow.at) || flow.at > Date.now() || Date.now() - flow.at > loginDuration * 1000) {
        throw new HttpError(400, '登录验证已失效。');
      }
      if (flow.next === '/teacher.html') next = flow.next;
      const existing = cookieValues(request, 'SESSION').find(token);
      const ticket = tickets[0];
      if (tickets.length > 1 || (tickets.length === 1 && !token(ticket)) || (!existing && !ticket)) {
        throw new HttpError(400, '登录验证已失效。');
      }
      const session = existing || randomUUID();
      await verify(session, ticket);
      if (!existing) cookies.push(cookie(url, 'SESSION', session));
      return { location: next, cookies };
    } catch {
      return { location: next + (next.includes('?') ? '&' : '?') + 'login=retry', cookies };
    }
  }

  return { user, begin, callback };
}
