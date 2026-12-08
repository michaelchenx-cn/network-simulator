import pg from 'pg';
import { HttpError } from './auth.mjs';

const duration = 30 * 60 * 1000;
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const eventType = /^[a-z][a-z-]{0,29}$/;
const fields = 'id::text, student_name, student_id, started_at, ended_at, received_at, reason, score';
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);

export function validateReport(value) {
  const invalid = () => { throw new HttpError(400, '提交记录格式无效。'); };
  if (!isObject(value) || typeof value.attemptId !== 'string' || !uuid.test(value.attemptId) ||
    !Number.isInteger(value.score) || value.score < 0 || value.score > 5 ||
    !['manual', 'timeout'].includes(value.reason) ||
    typeof value.startedAt !== 'string' || typeof value.endedAt !== 'string') invalid();
  const start = Date.parse(value.startedAt);
  const end = Date.parse(value.endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > duration) invalid();

  const operations = value.operations;
  if (!Array.isArray(operations) || operations.length < 2 || operations.length > 10000 ||
    operations[0]?.type !== 'started' || operations.at(-1)?.type !== 'submitted' ||
    operations.at(-1).reason !== value.reason) invalid();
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
  const table = '"' + (schema || '') + '".exam_submissions';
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
    await database().query(
      'INSERT INTO ' + table + ' (school_id, student_id, student_name, attempt_id, started_at, ended_at, reason, score, operations) ' +
      'VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb) ON CONFLICT (school_id, student_id, attempt_id) DO NOTHING',
      [user.schoolId, user.userId, user.name, report.attemptId, report.startedAt, report.endedAt,
        report.reason, report.score, JSON.stringify(report.operations)],
    );
  }

  async function list(schoolId, { query = '', before = null } = {}) {
    const term = query.slice(0, 100).replace(/[\\%_]/g, '\\$&');
    const { rows } = await database().query(
      'SELECT ' + fields + ' FROM ' + table +
      ' WHERE school_id = $1 AND ($2::bigint IS NULL OR id < $2)' +
      ' AND ($3 = \'\' OR student_name ILIKE \'%\' || $3 || \'%\' OR student_id ILIKE \'%\' || $3 || \'%\')' +
      ' ORDER BY id DESC LIMIT 26', [schoolId, before, term],
    );
    return { submissions: rows.slice(0, 25), next: rows.length > 25 ? rows[24].id : null };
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
      '  received_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL CHECK (reason IN (\'manual\', \'timeout\')),',
      '  score integer NOT NULL CHECK (score BETWEEN 0 AND 5), operations jsonb NOT NULL,',
      '  UNIQUE (school_id, student_id, attempt_id)',
      ');',
      'CREATE INDEX IF NOT EXISTS exam_submissions_school_idx ON ' + table + ' (school_id, id DESC);',
    ].join('\n'));
  }

  return { save, list, read, migrate, close: () => closing ||= pool?.end() };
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
