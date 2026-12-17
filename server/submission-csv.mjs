import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { questionTimings } from './exam-timing.mjs';

const headers = [
  '提交编号', '学生账号 ID', '学生姓名', '开考时间（北京时间）', '交卷时间（北京时间）', '总分', '交卷方式',
  '操作序号', '题号', '操作时间（北京时间）', '距开考（秒）', '距上次操作（秒）', '操作类型', '设备', '命令',
  '验证或作答结果', '作答内容', '命令结果', '其他操作详情',
  '本题状态', '本题首次操作前等待（秒）', '本题最长停顿（秒）', '本题切页次数', '本题页面隐藏（秒）', '本题命令等待（秒）',
];
const dateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23',
});

function beijingTime(milliseconds) {
  const p = Object.fromEntries(dateTime.formatToParts(milliseconds).map(part => [part.type, part.value]));
  return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute + ':' + p.second + '.' + p.fractionalSecond;
}

function cell(value) {
  if (typeof value === 'number') return String(value);
  let content = value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value);
  // A visible text prefix also survives reopening or resaving the CSV in a spreadsheet.
  if (/^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(content)) content = '文本 ' + content;
  return '"' + content.replaceAll('"', '""') + '"';
}

function line(values) {
  return values.map(cell).join(',') + '\r\n';
}

async function* rows(submissions) {
  yield '\uFEFF' + line(headers);
  for await (const item of submissions) {
    const started = new Date(item.started_at).getTime();
    const reason = { timeout: '到时交卷', 'page-leave-limit': '切页达到上限' }[item.reason] || '手动交卷';
    const timings = new Map(questionTimings(item).map(timing => [timing.step, timing]));
    const context = [
      item.id, item.student_id, item.student_name, beijingTime(started),
      beijingTime(new Date(item.ended_at).getTime()), item.score, reason,
    ];
    let previous = null;
    for (const [index, event] of item.operations.entries()) {
      const { time, step, type, device, command, passed, answers, result, ...details } = event;
      const timestamp = Date.parse(time);
      const outcome = passed === true ? '通过' : passed === false ? '未通过' : '';
      const timing = timings.get(step);
      yield line([
        ...context, index + 1, step, beijingTime(timestamp), (timestamp - started) / 1000,
        previous === null ? '' : (timestamp - previous) / 1000, type, device, command, outcome, answers, result,
        Object.keys(details).length ? details : '',
        timing?.state, timing?.firstWaitSeconds, timing?.longestIdleSeconds,
        timing?.leaveCount, timing?.hiddenSeconds, timing?.commandSeconds,
      ]);
      previous = timestamp;
    }
  }
}

export async function sendSubmissionCsv(response, submissions, id) {
  const filename = id ? 'exam-operations-' + id + '.csv' : 'exam-operations.csv';
  response.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="' + filename + '"',
  });
  await pipeline(Readable.from(rows(submissions)), response);
}
