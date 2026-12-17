(function () {
  const $ = id => document.getElementById(id);
  const status = $('teacher-status');
  const list = $('submissions');
  const detail = $('submission-detail');
  const filterForm = $('filter');
  const filterButton = filterForm.querySelector('button');
  const exportList = $('export-submissions');
  const exportPath = './api/teacher/submissions.csv?';
  const rulePanel = $('rule-panel');
  const ruleControls = $('rule-controls');
  const ruleCheckbox = $('end-on-leave');
  const ruleStatus = $('rule-status');
  const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium' });
  const time = new Intl.DateTimeFormat('zh-CN', { timeStyle: 'medium' });
  let query = '';
  let cursorStack = [null];
  let next = null;
  let active = false;
  let selectedButton = null;

  const labels = {
    started: '开始测试', command: '输入命令', 'command-result': '命令结果',
    'config-rejected': '配置未保存', 'config-saved': '保存配置', verified: '验证操作',
    'hop-answered': '提交跳数', 'connect-requested': '尝试建立连接', connected: '连接已建立',
    'connection-failed': '连接失败', 'connections-reset': '重置连接', 'client-selected': '切换终端设备',
    'question-entered': '进入本题', 'question-completed': '提交本题', 'student-input': '学生输入',
    'command-waiting': '等待命令返回', 'command-ended': '命令结束',
    'page-hidden': '离开考试页面', 'page-visible': '返回考试页面',
    'attempt-restored': '恢复考试页面', submitted: '交卷',
  };
  const reason = value => ({ timeout: '到时自动交卷', 'page-leave-limit': '切页达到上限' })[value] || '手动交卷';
  const seconds = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });

  function node(tag, text) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    return el;
  }

  async function request(path, options) {
    const response = await fetch(path, { signal: AbortSignal.timeout(12000), ...options });
    if (response.status === 401 || response.status === 403) {
      list.hidden = detail.hidden = rulePanel.hidden = true;
      $('teacher-login').hidden = response.status !== 401;
      throw new Error(response.status === 401 ? '请登录有查阅权限的云谷账号。' : '当前云谷账号没有查阅权限。');
    }
    if (!response.ok) throw new Error('暂时无法读取记录，请稍后重试。');
    return response.json();
  }

  async function loadRule() {
    try {
      const data = await request('./api/exam/settings');
      ruleCheckbox.checked = data.endOnLeave;
      ruleControls.disabled = false;
    } catch (error) {
      ruleStatus.textContent = error.message;
    }
  }

  function showTimings(timings) {
    $('question-timings').hidden = !timings.length;
    $('no-question-timings').hidden = Boolean(timings.length);
    const rows = timings.map(timing => {
      const row = node('tr');
      const heading = node('th', '第 ' + timing.step + ' 题');
      heading.scope = 'row';
      row.append(heading, node('td', timing.state), node('td', seconds.format(timing.firstWaitSeconds)),
        node('td', seconds.format(timing.longestIdleSeconds)), node('td', timing.leaveCount),
        node('td', seconds.format(timing.hiddenSeconds)), node('td', seconds.format(timing.commandSeconds)));
      return row;
    });
    $('timing-rows').replaceChildren(...rows);
  }

  function showRows(records) {
    const tbody = $('submission-rows');
    tbody.replaceChildren();
    for (const item of records) {
      const row = node('tr');
      const student = node('th', item.student_name);
      student.scope = 'row';
      student.append(node('small', item.student_id));
      const action = node('button', '查看');
      action.type = 'button';
      action.setAttribute('aria-label', '查看 ' + item.student_name + ' 的操作记录');
      action.addEventListener('click', () => loadDetail(item.id, action));
      const cell = node('td');
      cell.append(action);
      row.append(student, node('td', date.format(new Date(item.ended_at))), node('td', item.score + ' / 5'),
        node('td', reason(item.reason)), cell);
      tbody.append(row);
    }
    status.textContent = records.length ? '' : '没有符合条件的提交。';
  }

  async function loadList(search = query, cursors = cursorStack) {
    if (active) return;
    active = true;
    filterButton.disabled = $('previous-page').disabled = $('next-page').disabled = true;
    exportList.hidden = true;
    status.textContent = '正在读取提交…';
    const searchParams = new URLSearchParams({ q: search });
    if (cursors.at(-1)) searchParams.set('before', cursors.at(-1));
    try {
      const data = await request('./api/teacher/submissions?' + searchParams);
      query = search;
      cursorStack = cursors;
      next = data.next;
      showRows(data.submissions);
      exportList.href = exportPath + new URLSearchParams({ q: query });
      exportList.hidden = !data.submissions.length;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      active = false;
      filterButton.disabled = false;
      $('previous-page').disabled = cursorStack.length < 2;
      $('next-page').disabled = !next;
    }
  }

  async function loadDetail(id, button) {
    if (active) return;
    active = true;
    status.textContent = '正在读取操作记录…';
    try {
      const { submission, questionTimings = [] } = await request('./api/teacher/submissions/' + encodeURIComponent(id));
      showTimings(questionTimings);
      $('export-submission').href = exportPath + new URLSearchParams({ id: submission.id });
      const heading = $('detail-title');
      heading.textContent = submission.student_name + '的操作记录';
      $('detail-summary').textContent = '成绩 ' + submission.score + ' / 5 · ' + reason(submission.reason) +
        ' · ' + date.format(new Date(submission.ended_at));
      const events = document.createDocumentFragment();
      for (const { type, step, time: timestamp, ...event } of submission.operations) {
        const row = node('li');
        const details = node('details');
        const title = [time.format(new Date(timestamp)), '第 ' + step + ' 题', labels[type] || type,
          typeof event.device === 'string' ? event.device : '',
          typeof event.command === 'string' && type === 'command' ? event.command : ''].filter(Boolean).join(' · ');
        details.append(node('summary', title), node('pre', JSON.stringify(event, null, 2)));
        row.append(details);
        events.append(row);
      }
      $('activity-log').replaceChildren(events);
      selectedButton = button;
      list.hidden = true;
      detail.hidden = false;
      status.textContent = '';
      heading.focus();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      active = false;
    }
  }

  $('rule-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (ruleControls.disabled) return;
    ruleControls.disabled = true;
    ruleStatus.textContent = '正在保存设置…';
    try {
      const data = await request('./api/exam/settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endOnLeave: ruleCheckbox.checked }),
      });
      ruleCheckbox.checked = data.endOnLeave;
      ruleStatus.textContent = '设置已保存，对新开始的考试生效。';
    } catch {
      ruleStatus.textContent = '保存失败，请重试。';
    } finally {
      ruleControls.disabled = false;
    }
  });

  filterForm.addEventListener('submit', event => {
    event.preventDefault();
    loadList($('student-search').value.trim(), [null]);
  });
  $('previous-page').addEventListener('click', () => loadList(query, cursorStack.slice(0, -1)));
  $('next-page').addEventListener('click', () => loadList(query, [...cursorStack, next]));
  $('back-to-list').addEventListener('click', () => {
    detail.hidden = true;
    list.hidden = false;
    selectedButton?.focus();
  });

  (async () => {
    try {
      const { user } = await request('./api/auth/me');
      if (!user.teacher) throw new Error('当前云谷账号没有查阅权限。');
      $('teacher-account').textContent = '已登录 ' + user.name;
      $('teacher-account').hidden = false;
      list.hidden = false;
      rulePanel.hidden = false;
      await Promise.all([loadList(), loadRule()]);
    } catch (error) {
      status.textContent = error.message;
    }
  })();
})();
