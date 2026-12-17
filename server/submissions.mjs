import pg from 'pg';
import { HttpError } from './auth.mjs';

const duration = 30 * 60 * 1000;
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const eventType = /^[a-z][a-z-]{0,29}$/;
const fields = 'id::text, student_name, student_id, started_at, ended_at, received_at, reason, score';
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const leaveLimit = 2;
const leaveReason = 'page-leave-limit';

function attemptKey(user, id) {
  if (typeof id !== 'string' || !uuid.test(id)) throw new HttpError(400, '测试编号无效。');
  return [user.schoolId, user.userId, id];
}

export function validateReport(value) {
  const invalid = () => { throw new HttpError(400, '提交记录格式无效。'); };
  if (!isObject(value) || typeof value.attemptId !== 'string' || !uuid.test(value.attemptId) ||
    !Number.isInteger(value.score) || value.score < 0 || value.score > 5 ||
    !['manual', 'timeout', leaveReason].includes(value.reason) ||
    typeof value.startedAt !== 'string' || typeof value.endedAt !== 'string') invalid();
  const start = Date.parse(value.startedAt);
  const end = Date.parse(value.endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > duration) invalid();

  const operations = value.operations;
  if (!Array.isArray(operations) || operations.length < 2 || operations.length > 10000 ||
    operations[0]?.type !== 'started' || operations.at(-1)?.type !== 'submitted' ||
    operations.at(-1).reason !== value.reason ||
    (value.reason === leaveReason && operations.at(-1).acceptedCurrentStep === true)) invalid();
  const passed = new Set();
  for (const event of operations) {
    if (!isObject(event) || typeof event.type !== 'string' || !eventType.test(event.type) ||
      typeof event.time !== 'string' || !Number.isFinite(Date.parse(event.time)) ||
      !Number.isInteger(event.step) || event.step < 1 || event.step > 5) invalid();
    if ((event.type === 'verified' && event.step !== 4 && event.passed === true) ||
      (event.type === 'hop-answered' && event.step === 4 && event.passed === true) ||
      (event.type === 'submitted' && event.acceptedCurrentStep === true)) passed.add(event.step);
  }
  if (passed.size !== value.score) invalid();
  return {
    attemptId: value.attemptId, startedAt: new Date(start), endedAt: new Date(end),
    score: value.score, reason: value.reason, operations,
  };
}

export function createSubmissions(env) {
  const schema = env.DATABASE_SCHEMA;
  let pool;
  let closing;
  const namespace = '"' + (schema || '') + '".';
  const table = namespace + 'exam_submissions';
  const settingsTable = namespace + 'exam_settings';
  const attemptsTable = namespace + 'exam_attempts';
  const attemptWhere = ' WHERE school_id = $1 AND student_id = $2 AND attempt_id = $3';
  const attemptFields = 'end_on_leave AS "endOnLeave", leave_count AS "leaveCount", archived';
  function database() {
    if (!env.DATABASE_URL || !/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(schema || '')) {
      throw new HttpError(503, '考试数据库尚未配置。');
    }
    return pool ||= new pg.Pool({
      connectionString: env.DATABASE_URL, max: 4, connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 15000, statement_timeout: 8000,
    }).on('error', () => console.error('Examination database connection interrupted'));
  }

  async function save(user, input) {
    const report = validateReport(input);
    const key = attemptKey(user, report.attemptId);
    const client = await database().connect();
    try {
      await client.query('BEGIN');
      const { rows: [attempt] } = await client.query(
        'SELECT ' + attemptFields + ' FROM ' + attemptsTable + attemptWhere + ' FOR UPDATE', key,
      );
      if (!attempt?.archived) {
        const observed = report.operations.filter(event => event.type === 'page-hidden').length;
        const mustEnd = !!attempt?.endOnLeave && Math.max(attempt.leaveCount, observed) >= leaveLimit;
        if (mustEnd !== (report.reason === leaveReason)) {
          throw new HttpError(422, '交卷原因与本次测试的切页记录不一致。');
        }
        await client.query(
          'INSERT INTO ' + table + ' (school_id, student_id, student_name, attempt_id, started_at, ended_at, reason, score, operations) ' +
          'VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb) ON CONFLICT (school_id, student_id, attempt_id) DO NOTHING',
          [user.schoolId, user.userId, user.name, report.attemptId, report.startedAt, report.endedAt,
            report.reason, report.score, JSON.stringify(report.operations)],
        );
        if (attempt) {
          await client.query('UPDATE ' + attemptsTable + ' SET archived = true, leave_count = GREATEST(leave_count, $4)' +
            attemptWhere, [...key, attempt.endOnLeave ? Math.min(observed, leaveLimit) : 0]);
        }
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function getSettings(schoolId) {
    const { rows: [setting] } = await database().query(
      'SELECT end_on_leave AS "endOnLeave" FROM ' + settingsTable + ' WHERE school_id = $1', [schoolId],
    );
    return setting || { endOnLeave: false };
  }

  async function saveSettings(schoolId, endOnLeave) {
    if (typeof endOnLeave !== 'boolean') throw new HttpError(400, '请选择是否开启切页规则。');
    await database().query(
      'INSERT INTO ' + settingsTable + ' (school_id, end_on_leave) VALUES ($1, $2)' +
      ' ON CONFLICT (school_id) DO UPDATE SET end_on_leave = EXCLUDED.end_on_leave', [schoolId, endOnLeave],
    );
    return { endOnLeave };
  }

  async function startAttempt(user, id) {
    const { rows: [attempt] } = await database().query(
      'INSERT INTO ' + attemptsTable + ' (school_id, student_id, attempt_id, end_on_leave)' +
      ' VALUES ($1, $2, $3, COALESCE((SELECT end_on_leave FROM ' + settingsTable + ' WHERE school_id = $1), false))' +
      ' ON CONFLICT (school_id, student_id, attempt_id) DO UPDATE SET attempt_id = EXCLUDED.attempt_id' +
      ' RETURNING ' + attemptFields, attemptKey(user, id),
    );
    return attempt;
  }

  async function getAttempt(user, id) {
    const { rows: [attempt] } = await database().query(
      'SELECT ' + attemptFields + ' FROM ' + attemptsTable + attemptWhere, attemptKey(user, id),
    );
    if (!attempt) throw new HttpError(404, '测试记录不存在。');
    return attempt;
  }

  async function noteLeave(user, id, count) {
    if (!Number.isInteger(count) || count < 1 || count > leaveLimit) throw new HttpError(400, '切页次数无效。');
    const { rows: [attempt] } = await database().query(
      'UPDATE ' + attemptsTable + ' SET leave_count = GREATEST(leave_count, $4)' +
      attemptWhere + ' AND end_on_leave AND NOT archived RETURNING ' + attemptFields, [...attemptKey(user, id), count],
    );
    return attempt || getAttempt(user, id);
  }

  async function matchedSubmissions(schoolId, { query = '', before = null, limit, includeOperations = false }) {
    const term = query.slice(0, 100).replace(/[\\%_]/g, '\\$&');
    const { rows } = await database().query(
      'SELECT ' + fields + (includeOperations ? ', operations' : '') + ' FROM ' + table + ' AS s' +
      ' WHERE school_id = $1 AND ($2::bigint IS NULL OR s.id < $2)' +
      ' AND ($3 = \'\' OR student_name ILIKE \'%\' || $3 || \'%\' OR student_id ILIKE \'%\' || $3 || \'%\')' +
      ' ORDER BY s.id DESC LIMIT $4', [schoolId, before, term, limit],
    );
    return rows;
  }

  async function list(schoolId, { query, before } = {}) {
    const rows = await matchedSubmissions(schoolId, { query, before, limit: 26 });
    return { submissions: rows.slice(0, 25), next: rows.length > 25 ? rows[24].id : null };
  }

  async function findForExport(schoolId, query) {
    const limit = 10;
    const batch = before => matchedSubmissions(schoolId, { query, before, limit, includeOperations: true });
    const first = await batch(null);
    return (async function* records() {
      let page = first;
      while (page.length) {
        yield* page;
        if (page.length < limit) break;
        page = await batch(page.at(-1).id);
      }
    })();
  }

  async function read(schoolId, id) {
    const { rows } = await database().query(
      'SELECT ' + fields + ', operations FROM ' + table + ' WHERE school_id = $1 AND id = $2',
      [schoolId, id],
    );
    if (!rows.length) throw new HttpError(404, '该提交不存在。');
    return rows[0];
  }

  async function migrate() {
    await database().query([
      'CREATE TABLE IF NOT EXISTS ' + table + ' (',
      '  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,',
      '  school_id text NOT NULL, student_id text NOT NULL, student_name text NOT NULL,',
      '  attempt_id uuid NOT NULL, started_at timestamptz NOT NULL, ended_at timestamptz NOT NULL,',
      '  received_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL,',
      '  score integer NOT NULL CHECK (score BETWEEN 0 AND 5), operations jsonb NOT NULL,',
      '  UNIQUE (school_id, student_id, attempt_id)',
      ');',
      'ALTER TABLE ' + table + ' DROP CONSTRAINT IF EXISTS exam_submissions_reason_check,',
      ' ADD CONSTRAINT exam_submissions_reason_check CHECK (reason IN (\'manual\', \'timeout\', \'page-leave-limit\'));',
      'CREATE INDEX IF NOT EXISTS exam_submissions_school_idx ON ' + table + ' (school_id, id DESC);',
      'CREATE TABLE IF NOT EXISTS ' + settingsTable + ' (school_id text PRIMARY KEY, end_on_leave boolean NOT NULL);',
      'CREATE TABLE IF NOT EXISTS ' + attemptsTable + ' (',
      ' school_id text NOT NULL, student_id text NOT NULL, attempt_id uuid NOT NULL, end_on_leave boolean NOT NULL,',
      ' leave_count integer NOT NULL DEFAULT 0 CHECK (leave_count BETWEEN 0 AND 2), archived boolean NOT NULL DEFAULT false,',
      ' PRIMARY KEY (school_id, student_id, attempt_id)',
      ');',
    ].join('\n'));
  }

  return { save, list, read, findForExport, migrate, getSettings, saveSettings, startAttempt, getAttempt, noteLeave,
    close: () => closing ||= pool?.end() };
}

if (process.argv[2] === '--migrate') {
  const store = createSubmissions(process.env);
  try {
    await store.migrate();
    console.log('考试记录表已准备。');
  } catch {
    console.error('数据库迁移失败，请核对连接地址、专属 Schema 和权限。');
    process.exitCode = 1;
  } finally {
    await store.close();
  }
}
