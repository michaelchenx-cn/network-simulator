/* 上机测试使用独立的页面会话和拓扑，不写入练习存档。 */
(function (root) {
  const NS = root.NS;
  const IP = NS.IP;
  const $ = id => document.getElementById(id);
  const t = key => NS.t('exam.' + key);
  const l = (zh, en) => NS.I18N.lang === 'zh' ? zh : en;
  const mode = new URLSearchParams(root.location.search).has('exam');
  const managed = document.documentElement.dataset.managedExam === 'true';
  let storageKey = 'ns.exam.v1';
  let account = null;
  let authState = 'loading';
  let submissionState = '';
  let endOnLeave = false;
  let starting = false;
  const leaveLimit = 2;
  const duration = 30 * 60 * 1000;
  const mask = '255.255.255.0';
  const gateway = '192.168.10.1';
  const pc1Ip = '192.168.10.10';
  const pc3Ip = '192.168.20.20';
  const serverIp = '192.168.20.30';
  const servicePort = 23;
  const pcIds = ['exam-pc1', 'exam-pc2'];
  const pc = id => NS.world.devices.get(id);
  const config = dev => {
    const { ip, mask, gw } = dev.interfaces[0];
    return { ip, mask, gw };
  };

  const steps = [
    ['查看 PC1 的 IP 地址', 'Inspect the IP address of PC1'],
    ['为 PC2 配置 IP 地址', 'Configure an IP address for PC2'],
    ['验证两台 PC 连通', 'Test connectivity between the PCs'],
    ['追踪到 PC3 的路径', 'Trace the route to PC3'],
    ['比较 TCP 连接表', 'Compare TCP connection tables'],
  ];
  const prompts = [
    ['查明 PC1 的 IPv4 地址。', 'Determine the IPv4 address of PC1.'],
    ['为 PC2 分配一个有效且未被占用的 IPv4 主机地址。', 'Assign an unused, valid IPv4 host address to PC2.'],
    ['确认 PC1 和 PC2 位于同一 /24 网段，并验证两台设备连通。', 'Confirm that PC1 and PC2 are on the same /24 subnet and can reach each other.'],
    [`从 PC1 或 PC2 到 PC3（${pc3Ip}）的跳数是多少？PC3 本身计作一跳。`,
      `How many hops are there from either PC to PC3 (${pc3Ip})? Count PC3 itself as one hop.`],
    [`比较同一台 PC 到 ${serverIp}:${servicePort} 的 TCP 连接表在新增连接前后的变化，辨认两条连接各自的本地端口与新增连接的状态。`,
      `Compare the TCP connection table on one PC before and after adding a connection to ${serverIp}:${servicePort}. Identify the local port of each connection and the state of the new one.`],
  ];

  let attempt = null;
  const connections = [];
  const lastInput = new Map();
  let storageFailed = false;

  function topology({ ip, mask: pc2Mask }) {
    const iface = (name, ip, subnet = mask, gw = '') => ({ name, ip, mask: subnet, gw });
    const device = (name, type, x, y, ifaces, extra) =>
      ({ id: 'exam-' + name.toLowerCase(), name, type, x, y, ifaces, ...extra });
    const endpoint = (dev, port) => ({ dev: 'exam-' + dev, if: port });
    const link = (a, p, b, q) => ({ a: endpoint(a, p), b: endpoint(b, q) });
    return { version: 1,
      devices: [
        device('PC1', 'pc', 58, 82, [iface('eth0', pc1Ip, mask, gateway)]),
        device('PC2', 'pc', 58, 238, [iface('eth0', ip, pc2Mask, gateway)]),
        device('Switch1', 'switch', 177, 160),
        device('R1', 'router', 288, 160, [iface('ge0/0', gateway), iface('ge0/1', '10.0.0.1', '255.255.255.252')],
          { staticRoutes: [{ dest: '192.168.20.0', mask, nh: '10.0.0.2' }] }),
        device('R2', 'router', 400, 160, [iface('ge0/0', '10.0.0.2', '255.255.255.252'), iface('ge0/1', '192.168.20.1')],
          { staticRoutes: [{ dest: '192.168.10.0', mask, nh: '10.0.0.1' }] }),
        device('Switch2', 'switch', 518, 160),
        device('PC3', 'pc', 635, 82, [iface('eth0', pc3Ip, mask, '192.168.20.1')]),
        device('Server1', 'server', 635, 238, [iface('eth0', serverIp, mask, '192.168.20.1')],
          { services: { telnet: true, http: false } }),
      ],
      links: [
        link('pc1', 'eth0', 'switch1', 'port1'), link('pc2', 'eth0', 'switch1', 'port2'),
        link('switch1', 'port3', 'r1', 'ge0/0'), link('r1', 'ge0/1', 'r2', 'ge0/0'),
        link('r2', 'ge0/1', 'switch2', 'port1'), link('switch2', 'port2', 'pc3', 'eth0'),
        link('switch2', 'port3', 'server1', 'eth0'),
      ],
    };
  }

  function persist() {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(attempt));
    } catch (error) {
      storageFailed = true;
      $('exam-storage-warning').hidden = false;
    }
  }

  function record(type, details = {}, time = Date.now(), step = attempt.step) {
    attempt.log.push({ time, step: Math.min(step + 1, steps.length), type, ...details });
    persist();
  }

  function recordInput(field) {
    if (!running() || attempt.step >= steps.length) return;
    const time = Date.now();
    const previous = lastInput.get(field);
    if (previous !== undefined && time - previous < 1000) return;
    lastInput.set(field, time);
    record('student-input', { field }, time);
  }

  function node(tag, text) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    return el;
  }

  function button(text, action, primary = false) {
    const el = node('button', text);
    el.type = 'button';
    el.className = 'insp-btn' + (primary ? ' primary' : '');
    el.addEventListener('click', action);
    return el;
  }

  function field(id, label, input) {
    const group = node('div');
    group.className = 'exam-field';
    input.id = id;
    const caption = node('label', label);
    caption.htmlFor = id;
    group.append(caption, input);
    return group;
  }

  function choice(items, selected, onChange) {
    const select = node('select');
    items.forEach(([value, label]) => select.add(new Option(label, value)));
    select.value = selected;
    if (onChange) select.addEventListener('change', () => onChange(select.value));
    return select;
  }

  function answer(id, label, key, numeric = true) {
    const input = node('input');
    input.name = key;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = attempt.answers[key] || '';
    if (numeric) {
      input.inputMode = 'numeric';
      input.pattern = '[0-9]+';
    } else {
      input.maxLength = 20;
    }
    input.addEventListener('input', () => {
      if (!running()) return;
      attempt.answers[key] = input.value.trim();
      persist();
      recordInput(key);
    });
    return field(id, label, input);
  }

  function show(message = '') { $('exam-status').textContent = message; }

  function link(text, href) {
    const el = node('a', text);
    el.href = href;
    return el;
  }

  function examLogin() { return link(t('signIn'), './api/auth/login'); }

  function setWorkspaceAvailable(available) {
    for (const id of ['canvas-wrap', 'inspector', 'bottom', 'tb-sim']) $(id).inert = !available;
  }

  function clock() {
    const seconds = attempt ? Math.max(0, Math.ceil((attempt.deadline - (attempt.endedAt ?? Date.now())) / 1000)) : 1800;
    const time = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
    const timer = $('exam-clock');
    if (timer.textContent !== time) timer.textContent = time;
    const label = t('remaining') + ' ' + time;
    if (timer.getAttribute('aria-label') !== label) timer.setAttribute('aria-label', label);
  }

  function fitTopology() {
    if (!attempt || !pc(pcIds[0])) return;
    const canvas = $('canvas');
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const k = Math.min(1, width / 695, height / 298);
    if (k > 0) {
      NS.Canvas.view = { k, x: (width - 695 * k) / 2, y: (height - 298 * k) / 2 };
      NS.Canvas.applyView();
    }
  }

  function render(focusHeading = false) {
    const content = $('exam-content');
    content.replaceChildren();
    clock();
    setWorkspaceAvailable(Boolean(attempt && !attempt.endedAt));
    $('exam-storage-warning').hidden = !storageFailed;
    if (managed && !account) {
      if (authState === 'loading') content.append(node('p', t('loadingAccount')));
      else if (authState === 'login') {
        const retry = new URLSearchParams(root.location.search).has('login');
        content.append(node('p', t(retry ? 'loginRetry' : 'loginRequired')), examLogin());
      } else if (authState === 'forbidden') content.append(node('p', t('schoolOnly')));
      else content.append(node('p', t('authUnavailable')), button(t('retry'), loadAccount));
      return;
    }
    if (account) {
      content.append(node('p', t('currentAccount') + ' ' + account.name));
      if (account.teacher) content.append(link(t('teacherSubmissions'), './teacher.html'));
    }
    if (!attempt) {
      content.append(node('p', t('intro')));
      if (managed && endOnLeave) content.append(node('p', t('leaveRule')));
      const startButton = button(t('start'), start, true);
      startButton.disabled = starting;
      content.append(startButton);
      return;
    }
    if (attempt.endedAt) {
      const archived = !managed || attempt.archived;
      const result = { timeout: 'timeout', 'page-leave-limit': 'leaveTerminated' }[attempt.reason];
      content.append(node('h3', t(result || (archived ? 'submitted' : 'finished'))));
      if (managed) {
        if (archived) content.append(node('p', t('archived')));
        else if (submissionState === 'sending') content.append(node('p', t('sending')));
        else if (submissionState === 'login') content.append(node('p', t('submissionLogin')), examLogin());
        else content.append(node('p', t('archivePending')), button(t('retrySubmit'), archive));
      }
      if (attempt.revealed) {
        const score = node('p', l('总分 ', 'Score ') + attempt.score + ' / ' + steps.length);
        score.id = 'exam-score';
        score.tabIndex = -1;
        content.append(score, button(t('download'), download));
        if (archived) content.append(button(t('restart'), restart));
        if (focusHeading) score.focus();
      } else {
        const scoreButton = button(t('grade'), () => {
          attempt.revealed = true;
          persist();
          render(true);
        }, true);
        content.append(scoreButton);
        if (focusHeading) scoreButton.focus();
      }
      return;
    }
    const progress = node('ol');
    progress.className = 'exam-progress';
    steps.forEach((title, index) => {
      const item = node('li', l(...title));
      if (attempt.step > index) item.classList.add('done');
      if (attempt.step === index) item.setAttribute('aria-current', 'step');
      progress.append(item);
    });
    content.append(progress);
    if (attempt.step === steps.length) {
      content.append(node('p', t('allComplete')));
    } else {
      const heading = node('h3', l(...steps[attempt.step]));
      heading.tabIndex = -1;
      content.append(heading, node('p', l(...prompts[attempt.step])));
      if (attempt.step === 1 || attempt.step === 2) content.append(button(t('configure'), openConfig));
      const terminals = node('div');
      terminals.className = 'exam-actions';
      const slots = attempt.step === 0 ? pcIds.slice(0, 1) : pcIds;
      for (const id of slots) terminals.append(button(pc(id).name + ' ' + t('terminal'), () => openTerminal(id)));
      content.append(terminals);
      if (attempt.step === 4) {
        const select = choice(pcIds.map(id => [id, pc(id).name]), attempt.client, setClient);
        const controls = node('div');
        controls.className = 'exam-actions';
        const create = button(t('connect'), connect);
        create.id = 'exam-connect';
        const reset = button(t('resetConnections'), () => resetConnections(attempt.client));
        reset.id = 'exam-reset-connections';
        controls.append(create, reset);
        content.append(field('exam-client', t('client'), select), controls);
        updateConnectionControls();
      }
      const traceTask = attempt.step === 3;
      const answeringTrace = traceTask && attempt.evidence?.kind === 'trace-verified';
      if (answeringTrace || attempt.step === 4) {
        const form = node('form');
        heading.id = 'exam-step-title';
        form.setAttribute('aria-labelledby', heading.id);
        if (answeringTrace) {
          const hop = answer('exam-hop', t('hop'), 'hop');
          const input = hop.querySelector('input');
          input.required = true;
          input.enterKeyHint = 'next';
          form.append(hop);
        } else {
          form.append(answer('exam-first-port', t('firstPort'), 'baselinePort'),
            answer('exam-port', t('newPort'), 'port'), answer('exam-state', t('newState'), 'state', false));
        }
        const submit = node('button', t(answeringTrace ? 'next' : 'verify'));
        submit.type = 'submit';
        submit.className = 'insp-btn primary';
        form.append(submit);
        form.addEventListener('submit', event => {
          event.preventDefault();
          if (answeringTrace) submitHop();
          else verify();
        });
        content.append(form);
      } else {
        content.append(button(t('verify'), traceTask ? verifyTrace : verify, true));
      }
      if (focusHeading) heading.focus();
    }
    content.append(button(t('finish'), () => {
      if (running() && window.confirm(t('confirmFinish'))) finish('manual');
    }));
  }

  async function start() {
    if (attempt || starting || (managed && !account)) return;
    let id;
    if (managed) {
      const shownRule = endOnLeave;
      starting = true;
      render();
      id = root.crypto.randomUUID();
      try {
        const state = await examRequest('./api/exam/attempts', { attemptId: id });
        endOnLeave = state.endOnLeave;
        if (endOnLeave !== shownRule) {
          show(t('rulesChanged'));
          return;
        }
      } catch {
        show(t('startError'));
        return;
      } finally {
        starting = false;
        render();
      }
    }
    const startedAt = Date.now();
    attempt = {
      startedAt, deadline: startedAt + duration, endedAt: null, step: 0, score: 0,
      revision: 0, pc2: { ip: '', mask: '' }, evidence: null, answers: {}, client: pcIds[0], log: [],
      endOnLeave: managed && endOnLeave, leaveCount: 0, hiddenSince: null,
    };
    if (managed) attempt.id = id;
    if (!NS.loadTopology(topology(attempt.pc2))) {
      attempt = null;
      show(t('loadError'));
      return;
    }
    NS.SimLoop.play();
    fitTopology();
    lastInput.clear();
    record('started', { endOnLeave: attempt.endOnLeave }, startedAt);
    record('question-entered', {}, startedAt);
    show();
    render(true);
  }

  function running(time = Date.now()) {
    if (!attempt || attempt.endedAt !== null) return false;
    if (time >= attempt.deadline) {
      finish('timeout', time);
      return false;
    }
    return true;
  }

  function openTerminal(id) {
    if (!running()) return;
    NS.App.showTab('terminals');
    NS.Terminals.open(id);
  }

  function openConfig() {
    if (!running()) return;
    NS.Canvas.select({ type: 'device', id: pcIds[1] });
    $('exam-ip')?.focus();
  }

  function renderInspector(container, selection) {
    const selected = selection?.type === 'device' ? pc(selection.id) : null;
    const box = node('section');
    box.className = 'insp-section exam-inspector';
    box.append(node('h3', selected?.name || t('device')));
    container.append(box);
    if (!selected) {
      box.append(node('p', t('selectDevice')));
      return;
    }
    if (selected.id !== pcIds[1] || !attempt || ![1, 2].includes(attempt.step) || attempt.endedAt) {
      box.append(node('p', t(selected.id === pcIds[0] ? 'addressHidden' : 'fixedConfig')));
      return;
    }
    const ip = node('input');
    ip.value = attempt.pc2.ip;
    ip.autocomplete = 'off';
    ip.maxLength = 18;
    const masks = [['', t('choose')], ...Array.from({ length: 33 }, (_, prefix) => [
      IP.str(IP.maskOf(prefix)), '/' + prefix + ' · ' + IP.str(IP.maskOf(prefix)),
    ])];
    const subnet = choice(masks, attempt.pc2.mask);
    ip.addEventListener('input', () => recordInput('pc2-ip'));
    subnet.addEventListener('change', () => recordInput('pc2-mask'));
    const form = node('form');
    form.append(field('exam-ip', NS.t('insp.ip'), ip), field('exam-mask', NS.t('insp.mask'), subnet));
    const save = node('button', t('saveConfig'));
    save.type = 'submit';
    save.className = 'insp-btn primary';
    form.append(save);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!running() || ![1, 2].includes(attempt.step)) return;
      const nextIp = IP.normalize(ip.value);
      if (!validPc2Address(nextIp, subnet.value) || selected.setIfConfig('eth0', { ip: nextIp, mask: subnet.value })) {
        record('config-rejected', { device: selected.name, ip: ip.value, mask: subnet.value });
        show(t('invalidAddress'));
        return;
      }
      const changed = nextIp !== attempt.pc2.ip || subnet.value !== attempt.pc2.mask;
      attempt.pc2 = { ip: nextIp, mask: subnet.value };
      if (changed) {
        attempt.revision++;
        attempt.evidence = null;
      }
      record('config-saved', { device: selected.name, ...config(selected) });
      if (attempt.step === 1) remember('configured', { ip: nextIp });
      ip.value = nextIp;
      show(t('saved'));
    });
    box.append(form);
  }

  function validPc2Address(ip, subnet = '') {
    const effectiveMask = subnet || mask;
    if (!IP.validUnicast(ip) || !IP.validMask(effectiveMask)) return false;
    const hostMask = ~IP.parse(effectiveMask) >>> 0;
    const host = (IP.parse(ip) & hostMask) >>> 0;
    if (hostMask > 1 && (host === 0 || host === hostMask)) return false;
    return [...NS.world.devices.values()].every(dev =>
      dev.id === pcIds[1] || !dev.interfaces.some(iface => iface.ip === ip));
  }

  function sameNetwork() {
    const a = config(pc(pcIds[0])), b = config(pc(pcIds[1]));
    return a.mask === mask && b.mask === mask && validPc2Address(b.ip) && IP.inSubnet(a.ip, b.ip, mask);
  }

  function remember(kind, details) {
    attempt.evidence = { kind, ...details };
    persist();
  }

  function command(dev, line) {
    if (!running()) return { allowed: false };
    const [name, ...args] = line.trim().toLowerCase().split(/\s+/);
    const allowed = pcIds.includes(dev.id) && ['ipconfig', 'ping', 'tracert', 'netstat', 'cls', 'clear', 'exit'].includes(name);
    const started = Date.now();
    const step = attempt.step, revision = attempt.revision, owner = attempt;
    const source = dev.interfaces.length ? config(dev) : {};
    record('command', { device: dev.name, command: line.slice(0, 240), allowed, config: source }, started);
    const other = pc(pcIds.find(id => id !== dev.id));
    const expected = name === 'ping' ? other : name === 'tracert' ? pc('exam-pc3') : null;
    const expectedResponder = dst => expected?.interfaces[0].ip === dst ? expected : undefined;
    function timing(type) {
      if (attempt === owner && running()) record(type, { device: dev.name, started }, Date.now(), step);
    }
    return { allowed, expectedResponder,
      waiting: () => timing('command-waiting'),
      ended: () => timing('command-ended'),
      report(kind, result) {
        if (attempt !== owner || !running()) return;
        record('command-result', { device: dev.name, command: line.slice(0, 240), started, result }, Date.now(), step);
        if (attempt.step !== step || attempt.revision !== revision) return;
        if (step === 0 && kind === 'ipconfig' && dev.id === pcIds[0] &&
          (args.length === 0 || (args.length === 1 && args[0] === '/all')) &&
          result.interfaces.some(iface => iface.ip === pc1Ip)) {
          remember('ipconfig', { ip: pc1Ip });
        } else if (step === 2 && kind === 'ping' && sameNetwork() &&
          expectedResponder(result.target) === other && result.from === result.target) {
          remember('ping', { from: dev.name, target: result.target });
        } else if (step === 3 && kind === 'tracert' && result.target === pc3Ip && result.hop > 0 &&
          attempt.evidence?.kind !== 'trace-verified') {
          remember('trace', { hop: result.hop, client: dev.id });
        } else if (step === 4 && kind === 'netstat' && args.join(' ') === '-an' &&
          dev.id === attempt.client) {
          observeConnections(result.rows);
        }
      },
    };
  }

  function observeConnections(rows) {
    const [first, second] = connections;
    const establishedRow = conn => conn && rows.find(row =>
      row.foreign === conn.remoteIp + ':' + conn.remotePort &&
      row.local === conn.localIp + ':' + conn.localPort && row.state === 'ESTABLISHED');
    if (!establishedRow(first)) return;
    if (!second) {
      remember('netstat-baseline', { baselinePort: first.localPort });
      return;
    }
    const row = establishedRow(second);
    if (row && attempt.evidence?.baselinePort === first.localPort) {
      remember('netstat', { baselinePort: first.localPort, port: second.localPort, state: row.state });
    }
  }

  function closeConnections() {
    for (const conn of connections.splice(0)) NS.Proto.tcp.abort(conn, true);
  }

  function resetConnections(id) {
    if (!running() || attempt.step !== 4) return;
    const clientChanged = id !== attempt.client;
    closeConnections();
    attempt.client = id;
    attempt.answers = {};
    attempt.evidence = null;
    record(clientChanged ? 'client-selected' : 'connections-reset', { device: pc(id).name });
    render();
    show();
    $(clientChanged ? 'exam-client' : 'exam-connect').focus();
  }

  function setClient(id) {
    if (id !== attempt.client) resetConnections(id);
  }

  function updateConnectionControls() {
    const create = $('exam-connect');
    const full = connections.length === 2;
    const connecting = connections.some(conn => conn.state === 'SYN_SENT');
    create.textContent = t(full && !connecting ? 'connectionsCreated' :
      connections[0]?.state === 'ESTABLISHED' ? 'addConnection' : 'connect');
    create.disabled = full || connecting;
    $('exam-reset-connections').disabled = !connections.length && !attempt.evidence;
  }

  function connect() {
    if (!running() || attempt.step !== 4 || connections.length === 2 ||
      connections.some(conn => conn.state === 'SYN_SENT')) return;
    if (!connections.length) attempt.evidence = null;
    const client = pc(attempt.client);
    const number = connections.length + 1;
    record('connect-requested', { device: client.name, target: serverIp, port: servicePort, number });
    show(t('connecting'));
    const conn = NS.Proto.tcp.open(client, serverIp, servicePort, {
      onOpen(conn) {
        if (!connections.includes(conn) || !running() || attempt.step !== 4) return;
        record('connected', { device: client.name, localPort: conn.localPort, target: serverIp, port: servicePort, number });
        updateConnectionControls();
        show(t(number === 1 ? 'connected' : 'bothConnected'));
        openTerminal(client.id);
      },
      onErr(reason) {
        const index = connections.indexOf(conn);
        if (index < 0 || !running() || attempt.step !== 4) return;
        connections.splice(index, 1);
        record('connection-failed', { device: client.name, reason, number });
        updateConnectionControls();
        show(t('connectError'));
      },
      onPeerFin(conn) { conn.close(); },
    });
    connections.push(conn);
    updateConnectionControls();
  }

  function integer(value) {
    return /^[0-9]+$/.test(value || '') ? Number(value) : NaN;
  }

  function ready() {
    const evidence = attempt.evidence, answers = attempt.answers;
    if (!evidence) return false;
    switch (attempt.step) {
      case 0: return evidence.kind === 'ipconfig';
      case 1: return evidence.kind === 'configured' && attempt.pc2.ip === evidence.ip &&
        validPc2Address(evidence.ip, attempt.pc2.mask);
      case 2: return evidence.kind === 'ping' && sameNetwork();
      case 3: return evidence.kind === 'trace-verified' && integer(answers.hop) === evidence.hop;
      case 4: return evidence.kind === 'netstat' && integer(answers.baselinePort) === evidence.baselinePort &&
        integer(answers.port) === evidence.port && answers.state?.toUpperCase() === evidence.state;
      default: return false;
    }
  }

  function advance(pass) {
    if (attempt.step === 3 && attempt.evidence?.client) attempt.client = attempt.evidence.client;
    if (pass) attempt.score++;
    attempt.step++;
    attempt.evidence = null;
    attempt.answers = {};
  }

  function verify() {
    if (!running() || attempt.step === 3 || attempt.step >= steps.length) return;
    const pass = ready();
    record('verified', { passed: pass, answers: { ...attempt.answers } });
    if (!pass) {
      show(t('notVerified'));
      return;
    }
    continueToNextTask(true, t('passed'));
  }

  function verifyTrace() {
    if (!running() || attempt.step !== 3) return;
    const passed = attempt.evidence?.kind === 'trace';
    if (passed) {
      attempt.evidence.kind = 'trace-verified';
      delete attempt.answers.hop;
    }
    record('verified', { passed });
    if (!passed) {
      show(t('notVerified'));
      return;
    }
    render();
    show(t('passed'));
    $('exam-hop').focus();
  }

  function submitHop() {
    if (!running() || attempt.step !== 3 || attempt.evidence?.kind !== 'trace-verified' ||
      Number.isNaN(integer(attempt.answers.hop))) return;
    const pass = ready();
    record('hop-answered', { passed: pass, answers: { ...attempt.answers } });
    continueToNextTask(pass, t('answerRecorded'));
  }

  function continueToNextTask(pass, message) {
    const time = Date.now();
    record('question-completed', {}, time);
    advance(pass);
    lastInput.clear();
    if (attempt.step < steps.length) record('question-entered', {}, time);
    persist();
    NS.Inspector.render();
    render(true);
    show(message);
  }

  function finish(reason, now = Date.now()) {
    if (!attempt || attempt.endedAt !== null) return;
    const at = Math.min(now, attempt.deadline);
    if (now >= attempt.deadline && reason !== 'page-leave-limit') reason = 'timeout';
    const pass = reason === 'page-leave-limit' ? false : ready();
    record('submitted', { reason, acceptedCurrentStep: pass, answers: { ...attempt.answers } }, at);
    if (pass) advance(true);
    attempt.endedAt = at;
    attempt.reason = reason;
    persist();
    NS.SimLoop.pause();
    closeConnections();
    NS.Terminals.map.forEach(terminal => terminal.abortJob());
    show();
    render(true);
    if (managed) archive();
  }

  function restart() {
    if (!attempt?.revealed || (managed && !attempt.archived) || !window.confirm(t('confirmRestart'))) return;
    attempt = null;
    persist();
    NS.world.clear();
    show();
    render();
    $('exam-content').querySelector('button').focus();
  }

  function report() {
    return {
      startedAt: new Date(attempt.startedAt).toISOString(), endedAt: new Date(attempt.endedAt).toISOString(),
      score: attempt.score, maxScore: steps.length, reason: attempt.reason,
      operations: attempt.log.map(entry => ({ ...entry, time: new Date(entry.time).toISOString() })),
    };
  }

  async function examRequest(path, payload, keepalive = false) {
    const response = await fetch(path, {
      signal: AbortSignal.timeout(15000),
      ...(payload && { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), keepalive }),
    });
    if (!response.ok) throw new Error('Exam request failed');
    return response.json();
  }

  const attemptPath = () => './api/exam/attempts/' + encodeURIComponent(attempt.id);

  function applyLeaveCount(owner, state) {
    if (attempt !== owner || attempt.endedAt || state.leaveCount <= attempt.leaveCount) return;
    attempt.leaveCount = state.leaveCount;
    persist();
    if (attempt.leaveCount >= leaveLimit) finish('page-leave-limit');
  }

  function syncLeaveCount() {
    if (!attempt?.endOnLeave || !attempt.leaveCount || attempt.endedAt) return;
    const owner = attempt;
    examRequest(attemptPath(), { count: attempt.leaveCount }, true)
      .then(state => applyLeaveCount(owner, state))
      .catch(() => {}); // The persisted count is retried on return or reconnect, and included in the final log.
  }

  function visibilityChanged() {
    if (managed && attempt?.endedAt && !document.hidden) {
      archive();
      return;
    }
    const time = Date.now();
    if (!running(time)) return;
    if (document.hidden && attempt.hiddenSince == null) {
      attempt.hiddenSince = time;
      attempt.leaveCount = (attempt.leaveCount || 0) + 1;
      record('page-hidden', { leaveCount: attempt.leaveCount }, time);
      syncLeaveCount();
      if (attempt.endOnLeave && attempt.leaveCount >= leaveLimit) finish('page-leave-limit', time);
    } else if (!document.hidden && attempt.hiddenSince != null) {
      record('page-visible', { hiddenMs: Math.max(0, time - attempt.hiddenSince) }, time);
      attempt.hiddenSince = null;
      persist();
      if (attempt.endOnLeave && attempt.leaveCount === 1) show(t('leaveWarning'));
      syncLeaveCount();
    }
  }

  function download() {
    if (!attempt?.revealed) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(report(), null, 2)], { type: 'application/json' }));
    const a = node('a');
    a.href = url;
    a.download = 'network-exam-' + attempt.startedAt + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function archive() {
    if (!account || !attempt?.endedAt || attempt.archived || submissionState === 'sending') return;
    submissionState = 'sending';
    render();
    show(t('sending'));
    try {
      const body = JSON.stringify({
        ...report(), attemptId: attempt.id,
        expectedUserId: account.userId, expectedSchoolId: account.schoolId,
      });
      const response = await fetch('./api/exam/submissions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        keepalive: attempt.reason === 'page-leave-limit' && new TextEncoder().encode(body).length < 48 * 1024,
        body,
      });
      if (response.ok && (await response.json()).ok === true) {
        attempt.archived = true;
        persist();
        submissionState = '';
        show(t('archived'));
      } else {
        submissionState = [401, 409].includes(response.status) ? 'login' : 'error';
        show(t(submissionState === 'login' ? 'submissionLogin' : 'archivePending'));
      }
    } catch {
      submissionState = 'error';
      show(t('archivePending'));
    }
    const focused = $('exam-content').contains(document.activeElement);
    render(focused);
  }

  function restoreAttempt() {
    try {
      attempt = JSON.parse(sessionStorage.getItem(storageKey));
    } catch (e) {}
    if (attempt) {
      attempt.score ??= attempt.step; // 旧版在每步通过后才前进，步数即得分。
      if (attempt.step === 4 && (attempt.evidence?.kind !== 'netstat' || !attempt.evidence.baselinePort)) {
        attempt.evidence = null; // 已完成的比对可以评分，未完成的连接不会在刷新后恢复。
      }
    }
    if (attempt && !NS.loadTopology(topology(attempt.pc2))) attempt = null;
    if (attempt?.endedAt === null) record('attempt-restored', {}, Math.min(Date.now(), attempt.deadline));
    render();
  }

  async function loadAccount() {
    authState = 'loading';
    render();
    try {
      const response = await fetch('./api/auth/me', { signal: AbortSignal.timeout(12000) });
      if (response.status === 401) authState = 'login';
      else if (response.status === 403) authState = 'forbidden';
      else if (!response.ok) authState = 'unavailable';
      else {
        const data = await response.json();
        if (data.ok !== true || !data.user?.userId || !data.user?.schoolId) throw new Error();
        account = data.user;
        storageKey += ':' + account.schoolId + ':' + encodeURIComponent(account.userId);
        restoreAttempt();
        if (!attempt) {
          examRequest('./api/exam/settings').then(settings => {
            endOnLeave = settings.endOnLeave;
            if (!attempt && !starting) render();
          }).catch(() => {}); // The current rule is also confirmed before an attempt starts.
        } else if (attempt.endOnLeave && !attempt.endedAt) {
          const owner = attempt;
          examRequest(attemptPath()).then(state => applyLeaveCount(owner, state)).catch(() => {});
        }
        if (running()) NS.SimLoop.play();
        visibilityChanged();
        if (attempt?.endedAt) archive();
        return;
      }
    } catch {
      authState = 'unavailable';
    }
    render();
  }

  function init() {
    document.body.classList.add('exam-mode');
    $('exam-panel').hidden = false;
    if (managed) {
      loadAccount();
      window.addEventListener('online', () => { syncLeaveCount(); archive(); });
    } else restoreAttempt();
    new ResizeObserver(fitTopology).observe($('canvas-wrap'));
    const tick = () => { running(); clock(); };
    tick();
    setInterval(tick, 250);
    document.addEventListener('visibilitychange', () => { visibilityChanged(); tick(); });
    window.addEventListener('pageshow', () => { visibilityChanged(); tick(); });
    NS.I18N.onChange(() => render());
  }

  NS.Exam = { mode, init, running, command, recordInput, renderInspector };
  NS.I18N.register(Object.fromEntries(Object.entries({
    entry: ['上机测试', 'Practical test'],
    loadingAccount: ['正在确认云谷账号…', 'Checking your Yungu account…'],
    currentAccount: ['已登录', 'Signed in as'],
    signIn: ['使用云谷账号登录', 'Sign in with Yungu'],
    loginRequired: ['请登录后开始上机测试。', 'Sign in to start the test.'],
    loginRetry: ['上次登录未完成，请重试。', 'Sign-in was incomplete. Try again.'],
    schoolOnly: ['此测试仅向本校账号开放。', 'This test is available to school accounts.'],
    authUnavailable: ['暂时无法确认云谷账号。', 'Could not verify your Yungu account.'],
    retry: ['重试', 'Try again'],
    teacherSubmissions: ['查看学生提交', 'View student submissions'],
    finished: ['测试已结束', 'Test ended'],
    archived: ['操作记录已归档。', 'Activity record archived.'],
    sending: ['正在提交操作记录…', 'Submitting your activity record…'],
    archivePending: ['提交暂未成功，记录保存在此标签页。', 'Submission failed. Your record is saved in this tab.'],
    submissionLogin: ['请用原账号重新登录以提交本次记录。', 'Sign in with the same account to submit this record.'],
    retrySubmit: ['重试提交', 'Retry submission'],
    remaining: ['剩余时间', 'Time remaining'],
    intro: ['测试共五题，时限 30 分钟。交卷后可查看总分。', 'Five tasks in 30 minutes. See your total after submitting.'],
    leaveRule: ['离开考试页面达到两次会自动交卷。切换标签页或将窗口最小化也会计入。', 'Leaving the exam page twice submits the test. Switching tabs or minimizing the window counts.'],
    leaveWarning: ['已离开考试页面 1 次。再次离开将自动交卷。', 'You have left the exam page once. Leaving again will submit the test.'],
    leaveTerminated: ['离开考试页面达到两次，已结束测试', 'Test ended after leaving the exam page twice'],
    rulesChanged: ['考试规则已更新。请查看后重新点击开始测试。', 'The exam rules changed. Review them and start again.'],
    startError: ['暂时无法开始考试，请重试。', 'The test could not start. Try again.'],
    start: ['开始测试', 'Start test'],
    finish: ['完成测试', 'Finish test'],
    verify: ['验证', 'Verify'],
    next: ['下一题', 'Next question'],
    grade: ['评分', 'Show score'],
    restart: ['重新测试', 'Start another test'],
    download: ['下载操作记录', 'Download activity log'],
    submitted: ['测试已提交', 'Test submitted'],
    timeout: ['时间到，测试已结束', 'Time is up. Test ended.'],
    confirmFinish: ['提交后将结束测试，确定现在提交？', 'Finish and submit the test now?'],
    confirmRestart: ['开始新一轮将替换此标签页中的测试记录。确定继续？', 'Starting again replaces the record in this tab. Continue?'],
    configure: ['打开 PC2 属性', 'Open PC2 properties'],
    saveConfig: ['保存配置', 'Save configuration'],
    saved: ['PC2 配置已保存。', 'PC2 configuration saved.'],
    invalidAddress: ['请输入有效且未被占用的 IPv4 主机地址。', 'Enter a valid, unused IPv4 host address.'],
    terminal: ['终端', 'Terminal'],
    addressHidden: ['IPv4 地址已隐藏。', 'IPv4 address hidden.'],
    fixedConfig: ['该设备的网络配置已预设。', 'This device has a preset network configuration.'],
    selectDevice: ['选择画布上的设备查看属性。', 'Select a device on the canvas to view its properties.'],
    device: ['设备属性', 'Device properties'],
    hop: ['PC3 所在行的跳号', 'Hop number for PC3'],
    client: ['建立连接的设备', 'Device for the test connection'],
    connect: ['建立测试连接', 'Create test connection'],
    addConnection: ['新增一条连接', 'Add a connection'],
    connectionsCreated: ['两条连接已建立', 'Two connections established'],
    resetConnections: ['重置连接', 'Reset connections'],
    connecting: ['正在建立连接…', 'Connecting…'],
    connected: ['第一条连接已建立。', 'First connection established.'],
    bothConnected: ['两条连接已建立。', 'Two connections established.'],
    connectError: ['连接未建立，请重试。', 'Could not connect. Try again.'],
    firstPort: ['原有连接的本地端口', 'Local port of the original connection'],
    newPort: ['新增连接的本地端口', 'Local port of the new connection'],
    newState: ['新增连接的状态', 'State of the new connection'],
    choose: ['请选择', 'Select an option'],
    allComplete: ['已完成全部步骤，可提交测试。', 'All tasks verified. You can submit the test.'],
    passed: ['验证通过。', 'Verified.'],
    notVerified: ['未通过验证。', 'Verification unsuccessful.'],
    answerRecorded: ['已记录作答。', 'Answer recorded.'],
    commandUnavailable: ['当前测试终端不支持这项操作。', 'This operation is unavailable in the test terminal.'],
    storage: ['浏览器无法保存测试记录，请保持此标签页开启。', 'The browser could not save your progress. Keep this tab open.'],
    loadError: ['测试拓扑未能加载，请刷新重试。', 'The test topology could not load. Reload and try again.'],
  }).map(([key, [zh, en]]) => ['exam.' + key, { zh, en }])));
})(window);
