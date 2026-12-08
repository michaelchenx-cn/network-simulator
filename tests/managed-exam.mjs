import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { test } from 'node:test';
import pg from 'pg';
import { createExamServer } from '../server/index.mjs';
import { createSubmissions } from '../server/submissions.mjs';

test('authenticated examination records are archived once and only the authorized teacher can read them', async t => {
  const url = process.env.EXAM_TEST_DATABASE_URL;
  assert.ok(url, 'EXAM_TEST_DATABASE_URL must point to an isolated PostgreSQL test database');
  const schema = 'exam_test_' + randomBytes(8).toString('hex');
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query('CREATE SCHEMA ' + schema);
  const env = {
    YUNGU_HOST_SCHOOL_ID: '1', EXAM_TEACHER_USER_ID: 'teacher',
    DATABASE_URL: url, DATABASE_SCHEMA: schema,
  };
  const profiles = new Map([
    ['session-a', { userId: 'student-a', userName: '示例学生甲', schoolId: '1' }],
    ['session-b', { userId: 'student-b', userName: '示例学生乙', schoolId: '1' }],
    ['session-teacher', { userId: 'teacher', userName: '示例教师', schoolId: '1' }],
    ['session-other-teacher', { userId: 'other-teacher', userName: '另一位教师', schoolId: '1', currentIdentity: 'teacher' }],
    ['session-unrelated-school', { userId: 'teacher', schoolId: '2' }],
  ]);
  const provider = async (target, options) => {
    assert.equal(target.href, 'https://login.yungu.org/userAuth');
    const { sessionId, ticket } = JSON.parse(options.body);
    if (ticket === 'one-time-test-ticket') profiles.set(sessionId, profiles.get('session-a'));
    const profile = profiles.get(sessionId);
    return Response.json({ status: Boolean(profile), ...(profile && { code: 1001, content: profile }) });
  };
  const submissions = createSubmissions(env);
  const server = createExamServer({ env, fetcher: provider, submissions });
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await submissions.close().catch(() => {});
    await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
    await admin.end();
  });
  await submissions.migrate();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const call = (path, session, options = {}) => fetch(origin + path, {
    redirect: 'manual', ...options,
    headers: { ...(session && { Cookie: 'SESSION=' + session }), ...options.headers },
  });
  const path = '/api/teacher/submissions';
  assert.equal((await call('/api/auth/me')).status, 401);
  assert.equal((await call(path)).status, 401);
  assert.equal((await call(path, 'session-a')).status, 403);
  assert.equal((await call(path, 'session-other-teacher')).status, 403);
  assert.equal((await call(path, 'session-unrelated-school')).status, 403);
  assert.equal((await call('/.env.exam.local')).status, 404);

  const login = await call('/api/auth/login?next=teacher');
  assert.equal(login.status, 303);
  const flow = login.headers.getSetCookie()[0].split(';')[0];
  const cas = new URL(login.headers.get('location'));
  const callback = new URL(cas.searchParams.get('service'));
  assert.equal(callback.origin, origin);
  callback.searchParams.set('ticket', 'one-time-test-ticket');
  const callbackPath = callback.pathname + callback.search;
  const missingState = await call(callbackPath);
  assert.match(missingState.headers.get('location'), /login=retry/);
  assert.equal(missingState.headers.getSetCookie().length, 1);
  const bound = await call(callbackPath, null, { headers: { Cookie: flow } });
  assert.equal(bound.headers.get('location'), '/teacher.html');
  const session = bound.headers.getSetCookie().find(cookie => cookie.startsWith('SESSION='));
  assert.ok(session?.includes('HttpOnly'));
  const user = await call('/api/auth/me', null, { headers: { Cookie: session.split(';')[0] } });
  assert.equal((await user.json()).user.userId, 'student-a');

  const time = new Date().toISOString();
  const report = {
    attemptId: randomUUID(), expectedUserId: 'student-a', expectedSchoolId: '1',
    startedAt: time, endedAt: time, score: 1, reason: 'manual', student_id: 'fake-owner',
    operations: [
      { type: 'started', step: 1, time },
      { type: 'command', step: 1, time, device: 'PC1', command: 'ipconfig' },
      { type: 'verified', step: 1, time, passed: true },
      { type: 'submitted', step: 2, time, reason: 'manual', acceptedCurrentStep: false },
    ],
  };
  const submit = (identity, body = report, requestOrigin = origin) => call('/api/exam/submissions', identity, {
    method: 'POST', headers: { Origin: requestOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal((await submit('session-b')).status, 409);
  assert.equal((await submit('session-a', report, 'https://unrelated.example')).status, 403);
  assert.equal((await submit('session-a', { ...report, score: 5 })).status, 400);
  assert.equal((await submit('session-a')).status, 200);
  const changed = structuredClone(report);
  changed.operations[1].command = 'changed on retry';
  assert.equal((await submit('session-a', changed)).status, 200);
  const records = await (await call(path, 'session-teacher')).json();
  assert.equal(records.submissions.length, 1);
  assert.equal(records.submissions[0].student_id, 'student-a');
  assert.equal(records.submissions[0].operations, undefined);
  const detailPath = path + '/' + records.submissions[0].id;
  assert.equal((await call(detailPath, 'session-b')).status, 403);
  const detail = await (await call(detailPath, 'session-teacher')).json();
  assert.equal(detail.submission.operations[1].command, 'ipconfig');
  assert.equal((await submit('session-b', { ...report, expectedUserId: 'student-b' })).status, 200);
  const secondStudent = await (await call(path + '?q=student-b', 'session-teacher')).json();
  assert.equal(secondStudent.submissions.length, 1);
  assert.equal(secondStudent.submissions[0].student_name, '示例学生乙');

  if (process.env.EXAM_TEST_CHROME) {
    try {
      const { stdout } = await promisify(execFile)('python3', [
        'tests/managed-exam-browser.py', origin, process.env.EXAM_TEST_CHROME,
      ], { timeout: 90000 });
      console.log(stdout.trim());
    } catch (error) {
      assert.fail(error.stderr || error.message);
    }
  }
});
