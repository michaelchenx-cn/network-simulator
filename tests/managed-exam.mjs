import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { test } from 'node:test';
import pg from 'pg';
import { createExamServer } from '../server/index.mjs';
import { createSubmissions } from '../server/submissions.mjs';

test('examination records are archived once and only the authorized teacher can read or export them', async t => {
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
  const exportPath = path + '.csv';
  const post = (path, session, data) => call(path, session, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const settingsPath = '/api/exam/settings';
  const attemptsPath = '/api/exam/attempts';
  assert.equal((await call('/api/auth/me')).status, 401);
  assert.equal((await call(path)).status, 401);
  assert.equal((await call(path, 'session-a')).status, 403);
  assert.equal((await call(path, 'session-other-teacher')).status, 403);
  assert.equal((await call(path, 'session-unrelated-school')).status, 403);
  assert.equal((await call(exportPath)).status, 401);
  assert.equal((await call(exportPath, 'session-a')).status, 403);
  assert.equal((await call(exportPath, 'session-other-teacher')).status, 403);
  assert.equal((await call(exportPath, 'session-unrelated-school')).status, 403);
  assert.equal((await call('/.env.exam.local')).status, 404);
  assert.equal((await (await call(settingsPath, 'session-a')).json()).endOnLeave, false);
  assert.equal((await post(settingsPath, 'session-a', { endOnLeave: true })).status, 403);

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
  const otherReport = structuredClone(report);
  otherReport.expectedUserId = 'student-b';
  otherReport.operations[1].command = '=1+1, "表格文本"\n换行';
  assert.equal((await submit('session-b', otherReport)).status, 200);
  const secondStudent = await (await call(path + '?q=student-b', 'session-teacher')).json();
  assert.equal(secondStudent.submissions.length, 1);
  assert.equal(secondStudent.submissions[0].student_name, '示例学生乙');

  const exportOne = exportPath + '?id=' + secondStudent.submissions[0].id;
  assert.equal((await call(exportOne, 'session-b')).status, 403);
  assert.equal((await call(exportPath + '?id=invalid', 'session-teacher')).status, 400);
  const single = await call(exportOne, 'session-teacher');
  assert.equal(single.status, 200);
  assert.equal(single.headers.get('content-type'), 'text/csv; charset=utf-8');
  assert.equal(single.headers.get('cache-control'), 'no-store');
  assert.match(single.headers.get('content-disposition'), /attachment; filename="exam-operations-\d+\.csv"/);
  const bytes = Buffer.from(await single.arrayBuffer());
  assert.equal(bytes.subarray(0, 3).toString('hex'), 'efbbbf');
  const csv = bytes.toString('utf8');
  assert.ok(csv.includes('"文本 =1+1, ""表格文本""\n换行"'));
  assert.ok(csv.includes('距上次操作（秒）'));
  assert.doesNotMatch(csv, /student-a|示例学生甲/);
  const stranger = { schoolId: '2', userId: 'unrelated-student', name: '校外测试账号' };
  await submissions.save(stranger, report);
  const external = (await submissions.list(stranger.schoolId)).submissions[0];
  assert.equal((await call(exportPath + '?id=' + external.id, 'session-teacher')).status, 404);

  const paginationUser = { schoolId: '1', userId: 'pagination-probe', name: '分页测试账号' };
  for (let i = 0; i < 26; i++) await submissions.save(paginationUser, { ...report, attemptId: randomUUID() });
  const query = '?q=pagination-probe';
  const listPage = await (await call(path + query, 'session-teacher')).json();
  assert.equal(listPage.submissions.length, 25);
  assert.ok(listPage.next);
  const filtered = await (await call(exportPath + query, 'session-teacher')).text();
  assert.equal(filtered.match(/"pagination-probe"/g)?.length, 26 * report.operations.length);
  assert.doesNotMatch(filtered, /student-a|student-b|unrelated-student/);
  const full = await (await call(exportPath, 'session-teacher')).text();
  assert.match(full, /示例学生甲/);
  assert.match(full, /示例学生乙/);
  assert.doesNotMatch(full, /unrelated-student/);

  // Exercise upgrading the original constraint and keeping records already archived.
  await admin.query('ALTER TABLE ' + schema + '.exam_submissions DROP CONSTRAINT exam_submissions_reason_check,' +
    ' ADD CONSTRAINT exam_submissions_reason_check CHECK (reason IN (\'manual\', \'timeout\'))');
  await submissions.migrate();
  assert.equal((await (await call(detailPath, 'session-teacher')).json()).submission.operations[1].command, 'ipconfig');
  const attemptId = randomUUID();
  const attemptPath = attemptsPath + '/' + attemptId;
  assert.equal((await post(settingsPath, 'session-teacher', { endOnLeave: true })).status, 200);
  assert.equal((await (await post(attemptsPath, 'session-b', { attemptId })).json()).endOnLeave, true);
  assert.equal((await post(settingsPath, 'session-teacher', { endOnLeave: false })).status, 200);
  assert.equal((await (await post(attemptsPath, 'session-b', { attemptId })).json()).endOnLeave, true);
  assert.equal((await call(attemptPath, 'session-a')).status, 404);
  assert.equal((await (await post(attemptPath, 'session-b', { count: 1 })).json()).leaveCount, 1);
  assert.equal((await (await post(attemptPath, 'session-b', { count: 1 })).json()).leaveCount, 1);
  assert.equal((await (await post(attemptPath, 'session-b', { count: 2 })).json()).leaveCount, 2);
  assert.equal((await (await post(attemptPath, 'session-b', { count: 1 })).json()).leaveCount, 2);
  const stamp = ms => new Date(Date.parse(time) + ms).toISOString();
  const event = (ms, step, type, extra) => ({ time: stamp(ms), step, type, ...extra });
  const cut = {
    ...report, attemptId, expectedUserId: 'student-b', endedAt: stamp(20000), reason: 'page-leave-limit',
    operations: [
      event(0, 1, 'started'), event(0, 1, 'question-entered'),
      event(2000, 1, 'student-input'),
      event(4000, 1, 'command', { command: 'ping' }),
      event(4000, 1, 'command-waiting', { started: Date.parse(stamp(4000)), device: 'PC1' }),
      event(7000, 1, 'command-ended', { started: Date.parse(stamp(4000)), device: 'PC1' }),
      event(8000, 1, 'command', { command: 'ping' }),
      event(8000, 1, 'command-waiting', { started: Date.parse(stamp(8000)), device: 'PC1' }),
      event(9000, 1, 'attempt-restored'),
      event(10000, 1, 'verified', { passed: true }), event(10000, 1, 'question-completed'),
      event(10000, 2, 'question-entered'),
      event(14000, 2, 'page-hidden'), event(18000, 2, 'page-visible'), event(20000, 2, 'page-hidden'),
      event(20000, 2, 'submitted', { reason: 'page-leave-limit', acceptedCurrentStep: false }),
    ],
  };
  assert.equal((await submit('session-b', { ...cut, attemptId: randomUUID() })).status, 422);
  const manual = structuredClone(cut);
  manual.reason = manual.operations.at(-1).reason = 'manual';
  assert.equal((await submit('session-b', manual)).status, 422);
  assert.equal((await submit('session-b', cut)).status, 200);
  assert.equal((await submit('session-b', cut)).status, 200);
  const afterCut = await (await call(path + '?q=student-b', 'session-teacher')).json();
  const cutId = afterCut.submissions.find(item => item.reason === 'page-leave-limit').id;
  const cutDetail = await (await call(path + '/' + cutId, 'session-teacher')).json();
  assert.deepEqual(cutDetail.questionTimings, [
    { step: 1, state: '已完成', firstWaitSeconds: 2, longestIdleSeconds: 2, leaveCount: 0, hiddenSeconds: 0, commandSeconds: 4 },
    { step: 2, state: '未作答', firstWaitSeconds: 6, longestIdleSeconds: 4, leaveCount: 2, hiddenSeconds: 4, commandSeconds: 0 },
  ]);
  assert.match(await (await call(exportPath + '?id=' + cutId, 'session-teacher')).text(), /切页达到上限/);
  assert.equal((await (await call(attemptPath, 'session-b')).json()).archived, true);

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
