const studentActions = new Set([
  'student-input', 'command', 'config-rejected', 'config-saved', 'verified',
  'hop-answered', 'connect-requested', 'connections-reset', 'client-selected',
]);

function mergeIntervals(intervals, start, end) {
  const sorted = intervals.map(([a, b]) => [Math.max(start, a), Math.min(end, b)])
    .filter(([a, b]) => a < b).sort(([a], [b]) => a - b);
  const merged = [];
  for (const [a, b] of sorted) {
    const last = merged.at(-1);
    if (last && last[1] >= a) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged;
}

function measureGaps(points, excluded) {
  let firstWait = 0;
  let longest = 0;
  let interval = 0;
  for (let i = 1; i < points.length; i++) {
    let cursor = points[i - 1];
    const end = points[i];
    const add = until => {
      const gap = Math.max(0, until - cursor);
      if (i === 1) firstWait += gap;
      longest = Math.max(longest, gap);
    };
    while (interval < excluded.length && excluded[interval][0] < end) {
      const [a, b] = excluded[interval];
      add(a);
      cursor = Math.max(cursor, b);
      if (b > end) break;
      interval++;
    }
    add(end);
  }
  return { firstWaitSeconds: firstWait / 1000, longestIdleSeconds: longest / 1000 };
}

function questionStats(question, endedAt) {
  const start = question.start;
  const end = Math.max(start, question.end ?? endedAt);
  const { hidden, waiting } = question;
  if (question.hiddenAt !== null) hidden.push([question.hiddenAt, end]);
  for (const startAt of question.jobs.values()) waiting.push([startAt, end]);
  const exclude = mergeIntervals([...hidden, ...waiting], start, end);
  const actions = question.actions.filter(at => at >= start && at <= end).sort((a, b) => a - b);
  const seconds = intervals => mergeIntervals(intervals, start, end)
    .reduce((total, [a, b]) => total + b - a, 0) / 1000;
  return {
    step: question.step,
    state: question.completed ? '已完成' : actions.length ? '有操作，未完成' : '未作答',
    ...measureGaps([start, ...actions, end], exclude),
    leaveCount: question.leaveCount,
    hiddenSeconds: seconds(hidden),
    commandSeconds: seconds(waiting),
  };
}

export function questionTimings(item) {
  const endedAt = new Date(item.ended_at).getTime();
  const questions = new Map();
  for (const event of item.operations) {
    const at = Date.parse(event.time);
    if (event.type === 'question-entered' && !questions.has(event.step)) {
      questions.set(event.step, { step: event.step, start: at, end: null, completed: false,
        actions: [], hidden: [], waiting: [], hiddenAt: null, leaveCount: 0, jobs: new Map() });
      continue;
    }
    const question = questions.get(event.step);
    if (!question) continue;
    if (event.type === 'command-ended') {
      const key = event.device + ':' + event.started;
      if (question.jobs.has(key)) question.waiting.push([question.jobs.get(key), at]);
      question.jobs.delete(key);
    }
    if (question.end !== null) continue;
    if (studentActions.has(event.type)) question.actions.push(at);
    if (event.type === 'page-hidden' && question.hiddenAt === null) {
      question.hiddenAt = at;
      question.leaveCount++;
    } else if (event.type === 'page-visible' && question.hiddenAt !== null) {
      question.hidden.push([question.hiddenAt, at]);
      question.hiddenAt = null;
    } else if (event.type === 'command-waiting') {
      question.jobs.set(event.device + ':' + event.started, at);
    } else if (event.type === 'attempt-restored') {
      for (const startAt of question.jobs.values()) question.waiting.push([startAt, at]);
      question.jobs.clear();
    } else if (event.type === 'question-completed' || event.type === 'submitted') {
      question.end = at;
      question.completed = event.type === 'question-completed' || event.acceptedCurrentStep === true;
    }
  }
  return [...questions.values()].map(question => questionStats(question, endedAt));
}
