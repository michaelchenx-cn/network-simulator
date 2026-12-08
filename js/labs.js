/* ═══════════════ labs.js — 预置实验场景 ═══════════════
 * 每个实验 = 拓扑构建 + 双语任务目标 + 自动验收检查（部分）+ 参考答案。
 */
(function (root) {
  const NS = root.NS = root.NS || {};
  const pick = (o) => (NS.I18N.lang === 'zh' ? o.zh : o.en);

  /* ═══ 教师模式：参考答案默认对学生完全隐藏 ═══
   * 入口：在网址后加 #teacher，输入口令后这台浏览器进入教师模式（localStorage 记住）。
   * 改口令：只改下面这一行，重新部署即可。
   * 注意：静态网页没有真正的权限控制，这是课堂层面的隐藏，不是安全防护。 */
  const TEACHER_PASSCODE = '314159';
  const TEACHER_KEY = 'ns.teacher';

  const Teacher = {
    _unlocked: false,
    _listeners: [],
    get unlocked() { return this._unlocked; },
    init() { try { this._unlocked = localStorage.getItem(TEACHER_KEY) === '1'; } catch (e) {} },
    unlock(passcode) {
      if (String(passcode).trim() !== TEACHER_PASSCODE) return false;
      this._unlocked = true;
      try { localStorage.setItem(TEACHER_KEY, '1'); } catch (e) {}
      this._notify();
      return true;
    },
    lock() {
      this._unlocked = false;
      try { localStorage.removeItem(TEACHER_KEY); } catch (e) {}
      this._notify();
    },
    onChange(fn) {
      this._listeners.push(fn);
      return () => { const i = this._listeners.indexOf(fn); if (i >= 0) this._listeners.splice(i, 1); };
    },
    _notify() {
      [...this._listeners].forEach(fn => { try { fn(this._unlocked); } catch (e) { console.error(e); } });
    },
  };
  NS.Teacher = Teacher;

  function cfg(dev, ifName, ip, mask, gw) { dev.setIfConfig(ifName, { ip, mask, gw: gw || '' }); }

  /* ping 型验收 */
  function pingCheck(from, targetIp, done, expectedResponder) {
    return NS.Proto.icmpEcho(from, targetIp, { timeout: 3000, expectedResponder }, res => done(res.kind === 'reply'));
  }

  function sameSubnetPCs() {
    const [a, b] = [...NS.world.devices.values()].filter(d => d.type === 'pc');
    const source = a?.interfaces[0], target = b?.interfaces[0];
    const IP = NS.IP;
    if (!source || !target || source.ip === target.ip) return null;
    if (!IP.validUnicast(source.ip) || !IP.validUnicast(target.ip)) return null;
    if (!IP.inSubnet(source.ip, target.ip, source.mask) || !IP.inSubnet(source.ip, target.ip, target.mask)) return null;
    return { a, b, target };
  }

  const LABS = [
    /* ════════ 第二单元 · 两课时实验（配套《第二单元实验手册》）════════ */
    {
      id: 'unit2-1',
      group: 'unit2',
      title: { zh: '课时 1 · 实验一　查看与配置 IP 地址', en: 'Period 1 · Lab 1: Inspect & configure IP' },
      desc: { zh: '（手册课时 1）双击设备开终端，用 ipconfig 观察未配置状态，再在属性面板配置同网段地址；测试非法地址和重复地址。',
              en: '(Manual P1) Inspect with ipconfig, configure same-subnet addresses, test an invalid and a duplicate address.' },
      goals: {
        zh: [
          '加载后画布上已经放好并连好 <code>PC1</code>、<code>Switch1</code>、<code>PC2</code>。双击 PC1 打开终端，执行 <code>ipconfig</code>，记录“未配置”时的显示',
          '单击 PC1，在右侧属性面板配置 <code>192.168.1.10 / 255.255.255.0</code>（填完按回车生效）；同样为 <code>PC2</code> 配置 <code>192.168.1.20</code>，再执行一次 <code>ipconfig</code> 对比',
          '把 PC1 的 IP 改成 <code>192.168.1.260</code>：提示“IP 地址格式不正确”，输入框自动恢复原值。再把 PC2 改成和 PC1 相同的地址，观察右上角的提示，然后改回 <code>192.168.1.20</code>',
          '执行 <code>ipconfig /all</code>，找到并记录 PC1 网卡的<b>物理地址（MAC）</b>',
          '完成记录单后点击【验证】（ping 测试在下一个实验进行）',
        ],
        en: [
          'The lab pre-builds and links <code>PC1</code>, <code>Switch1</code> and <code>PC2</code>. Double-click PC1, run <code>ipconfig</code> and note the "not configured" state',
          'Click PC1 and set <code>192.168.1.10 / 255.255.255.0</code> in the inspector (press Enter to apply); set <code>192.168.1.20</code> on <code>PC2</code>, then run <code>ipconfig</code> again to compare',
          'Set PC1 to <code>192.168.1.260</code>: you get "invalid IP address" and the field reverts. Then give PC2 the same address as PC1, read the warning in the top-right corner, and restore <code>192.168.1.20</code>',
          'Run <code>ipconfig /all</code> and record PC1\'s <b>physical (MAC) address</b>',
          'Fill in your worksheet, then press Verify (the ping test is the next lab)',
        ],
      },
      build() {
        const sw = NS.createDevice('switch', 400, 240);
        const pc1 = NS.createDevice('pc', 160, 150);
        const pc2 = NS.createDevice('pc', 160, 330);
        NS.connectDevices(pc1, sw); NS.connectDevices(pc2, sw);
      },
      checks: [
        { label: { zh: '两台 PC 已配置同网段合法 IP', en: 'Both PCs configured with valid same-subnet IPs' },
          run(done) { done(Boolean(sameSubnetPCs())); } },
      ],
    },

    {
      id: 'unit2-2',
      group: 'unit2',
      title: { zh: '课时 1 · 实验二　ping 连通测试与 ARP', en: 'Period 1 · Lab 2: ping & ARP' },
      desc: { zh: '（手册课时 1）ping 检测连通；观察"ping 之前先 ARP"——黄色广播包先行，抓包逐层解码，arp -a 对照。',
              en: '(Manual P1) Test connectivity with ping; watch ARP-before-ping via the sniffer and arp -a.' },
      goals: {
        zh: [
          '点击底部【抓包】页签，确认捕获点为<b>所有链路</b>',
          '在 PC1 执行 <code>ping 192.168.1.20</code>：观察终端回复（字节/时间/TTL）与画布上先飞过的<b>黄色 ARP 广播</b>',
          '在抓包列表点击<b>第一条 ARP 报文</b>，在下方的逐层解码里找到“目的 MAC：FF:FF:FF:FF:FF:FF（广播）”（同一个报文每经过一段链路会被记录一次，所以列表里会成对出现）',
          '在 PC1 执行 <code>arp -a</code>，记录 192.168.1.20 对应的物理地址，与实验一记录的 PC2 MAC 对照',
          '在 PC2 上执行 <code>ping 192.168.1.10</code>（反向测试），然后点击【验证】',
        ],
        en: [
          'Open the Sniffer tab with capture point = all links',
          'From PC1 run <code>ping 192.168.1.20</code>: watch the reply line and the <b>yellow ARP broadcast</b> flying first',
          'Click the first ARP frame and find "Destination: FF:FF:FF:FF:FF:FF (Broadcast)" in the decode view below the list (each frame is logged once per link, so rows come in pairs)',
          'Run <code>arp -a</code> on PC1; compare the MAC for 192.168.1.20 with PC2\'s MAC from Lab 1',
          'Run <code>ping 192.168.1.10</code> on PC2 (reverse test), then press Verify',
        ],
      },
      build() {
        const sw = NS.createDevice('switch', 400, 240);
        const pc1 = NS.createDevice('pc', 160, 150);
        const pc2 = NS.createDevice('pc', 160, 330);
        NS.connectDevices(pc1, sw); NS.connectDevices(pc2, sw);
        cfg(pc1, 'eth0', '192.168.1.10', '255.255.255.0');
        cfg(pc2, 'eth0', '192.168.1.20', '255.255.255.0');
      },
      checks: [
        { label: { zh: 'PC1 的 ARP 缓存已学到 PC2', en: 'PC1 ARP cache learned PC2' },
          run(done) {
            const pc1 = [...NS.world.devices.values()].find(d => d.name === 'PC1');
            const cache = pc1 && pc1.arpCaches && pc1.arpCaches.get('eth0');
            done(Boolean(cache && cache.has('192.168.1.20')));
          } },
        { label: { zh: 'PC1 → PC2 ping 连通', en: 'PC1 → PC2 ping succeeds' },
          run(done) {
            const st = sameSubnetPCs();
            if (!st) return done(false);
            pingCheck(st.a, st.b.interfaces[0].ip, done);
          } },
      ],
    },

    {
      id: 'unit2-3',
      group: 'unit2',
      title: { zh: '课时 1 · 实验三　默认网关与 tracert 路径追踪', en: 'Period 1 · Lab 3: default gateway & tracert' },
      desc: { zh: '（手册课时 1）ipconfig 找默认网关，tracert 数跳数；断开中间链路观察超时，再恢复。',
              en: '(Manual P1) Find the default gateway, count hops with tracert; break the middle link and watch timeouts.' },
      answer: {
        zh: '断开 R1—R2 后：tracert 第 1 跳（192.168.1.1）仍正常应答，从第 2 跳起显示"请求超时"。恢复方法：单击该链路 → 属性面板 → 连通。',
        en: 'After breaking R1—R2: hop 1 (192.168.1.1) still answers; from hop 2 on you get timeouts. Restore: click the link → inspector → Up.',
      },
      goals: {
        zh: [
          '双击 <code>PC1</code> 执行 <code>ipconfig</code>，找到<b>默认网关</b>一行——它就是通信经过的第一个路由器',
          '执行 <code>tracert 192.168.2.10</code>，数出经过的路由器数量（不含本机与目标），注意每行的 3 个时间值',
          '单击画布上 <b>Router1—Router2 之间的链路</b>，在属性面板把“链路状态”点成<b>断开</b>；再次 tracert：第 1 跳仍正常应答，第 2 跳起显示“请求超时”。看到第 2 跳的结果后按 Ctrl+C 中断（否则会一直试到第 30 跳，约 5 分钟）',
          '把链路点回<b>连通</b>，在 Router1 终端执行 <code>show ip route</code> 查看路由表，然后点击【验证】',
        ],
        en: [
          'On <code>PC1</code> run <code>ipconfig</code> and locate the <b>default gateway</b> line — the first router on the path',
          'Run <code>tracert 192.168.2.10</code>; count the routers on the way and the 3 time columns per line',
          'Click the <b>Router1—Router2 link</b> and set "Link state" to <b>Down</b> in the inspector; tracert again — hop 1 still answers, hop 2 reports a timeout. Press Ctrl+C once hop 2 appears (otherwise it keeps trying up to hop 30, about 5 minutes)',
          'Set the link back to <b>Up</b>, run <code>show ip route</code> on Router1, then press Verify',
        ],
      },
      build() {
        const pc1 = NS.createDevice('pc', 90, 240);
        const r1 = NS.createDevice('router', 300, 240);
        const r2 = NS.createDevice('router', 520, 240);
        const pc2 = NS.createDevice('pc', 730, 240);
        NS.connectDevices(pc1, r1); NS.connectDevices(r1, r2); NS.connectDevices(r2, pc2);
        cfg(pc1, 'eth0', '192.168.1.10', '255.255.255.0', '192.168.1.1');
        cfg(r1, 'ge0/0', '192.168.1.1', '255.255.255.0');
        cfg(r1, 'ge0/1', '10.0.0.1', '255.255.255.252');
        cfg(r2, 'ge0/0', '10.0.0.2', '255.255.255.252');
        cfg(r2, 'ge0/1', '192.168.2.1', '255.255.255.0');
        cfg(pc2, 'eth0', '192.168.2.10', '255.255.255.0', '192.168.2.1');
        r1.addRoute('192.168.2.0', '255.255.255.0', '10.0.0.2');   /* 路由已配好，tracert 开箱即用 */
        r2.addRoute('192.168.1.0', '255.255.255.0', '10.0.0.1');
      },
      checks: [
        { label: { zh: '链路已恢复且 PC1 → 192.168.2.10 路径连通', en: 'Link restored; PC1 → 192.168.2.10 reachable' },
          run(done) {
            const pc1 = [...NS.world.devices.values()].find(d => d.name === 'PC1');
            if (!pc1) return done(false);
            pingCheck(pc1, '192.168.2.10', done);
          } },
      ],
    },

    {
      id: 'unit2-4',
      group: 'unit2',
      title: { zh: '课时 2 · 实验四　netstat 与 TCP 三次握手', en: 'Period 2 · Lab 4: netstat & TCP handshake' },
      desc: { zh: '（手册课时 2）telnet 建立连接，从服务器侧 netstat 看 ESTABLISHED；抓包逐层解码三次握手；单步慢放重演。',
              en: '(Manual P2) Establish a session, watch ESTABLISHED via netstat on the server; decode the handshake in the sniffer.' },
      goals: {
        zh: [
          '在 PC1 执行 <code>netstat -an</code>：只有表头，还没有任何连接',
          '执行 <code>telnet 192.168.1.20</code>，随意发一句话（注意：会话期间终端输入都发给服务器，不能再执行命令）',
          '<b>双击 Server1</b>，在服务器终端执行 <code>netstat -an</code>：记录 ESTABLISHED 行的本地/外部地址与端口',
          '打开【抓包】面板，依次点击最前面的三条 TCP 报文，下方的逐层解码会显示 Ethernet II → IP → TCP 三层：记录 SYN / SYN·ACK / ACK',
          '回到 PC1 输入 <code>quit</code> 退出会话（会话结束后提示符才会回来，才能继续执行命令）',
          '慢放重演：点 ⏸ 暂停，再执行 telnet，连按 ⏭ 单步，看 SYN 飞出 → SYN·ACK 飞回 → ACK 飞出；看完点 ▶ 继续',
          '观察 <b>TIME_WAIT</b>：先把仿真倍速调到 <b>0.1×</b>，再输入 <code>quit</code>，提示符回来后马上执行 <code>netstat -an</code>（这个状态约保留 1 分钟）。最后点击【验证】',
        ],
        en: [
          'On PC1 run <code>netstat -an</code>: only the header, no connections yet',
          'Run <code>telnet 192.168.1.20</code> and send a line (during the session the terminal input goes to the server)',
          '<b>Double-click Server1</b> and run <code>netstat -an</code> there: record the ESTABLISHED local/foreign addresses',
          'In the Sniffer, click the first three TCP frames; the decode view below lists Ethernet II → IP → TCP: record SYN / SYN·ACK / ACK',
          'Back on PC1 type <code>quit</code> to leave the session (the prompt only returns afterwards, so no other command can run before that)',
          'Replay in slow motion: pause (⏸), run telnet again and press step (⏭) repeatedly — SYN out, SYN·ACK back, ACK out; then press ▶ to resume',
          'Watch <b>TIME_WAIT</b>: set the speed to <b>0.1×</b> first, type <code>quit</code>, and run <code>netstat -an</code> as soon as the prompt returns (the state lasts about a minute). Finally press Verify',
        ],
      },
      build() {
        const sw = NS.createDevice('switch', 400, 240);
        const pc1 = NS.createDevice('pc', 140, 150);
        const srv = NS.createDevice('server', 140, 340);
        NS.connectDevices(pc1, sw); NS.connectDevices(srv, sw);
        cfg(pc1, 'eth0', '192.168.1.10', '255.255.255.0');
        cfg(srv, 'eth0', '192.168.1.20', '255.255.255.0');
      },
      checks: [
        { label: { zh: '服务器出现过 ESTABLISHED 连接', en: 'An ESTABLISHED connection appeared on the server' },
          run(done) {
            const srv = [...NS.world.devices.values()].find(d => d.type === 'server');
            done(!!(srv && srv._tcpHist && srv._tcpHist.established >= 1));
          } },
        { label: { zh: '会话已通过 quit 完整关闭（挥手完成）', en: 'Session closed cleanly via quit (FIN close)' },
          run(done) {
            const srv = [...NS.world.devices.values()].find(d => d.type === 'server');
            done(!!(srv && srv._tcpHist && srv._tcpHist.finClosed >= 1));
          } },
      ],
    },

    {
      id: 'unit2-5',
      group: 'unit2',
      title: { zh: '课时 2 · 实验五　综合组网：校园直播网络', en: 'Period 2 · Lab 5: build a campus live-streaming network' },
      desc: { zh: '（手册课时 2）按需求从零搭建双房间直播网络：选设备、连线、规划地址、配置参数，用 ping/http 验收。',
              en: '(Manual P2) Build the two-room streaming network from scratch: devices, links, addressing, verify with ping/http.' },
      answer: {
        zh: '参考方案：A 房 推流机 192.168.10.10、直播服务器 192.168.10.20、观看机 192.168.10.11，掩码均为 255.255.255.0，默认网关 192.168.10.1。<br>路由器：接 A 房交换机的接口 192.168.10.1，接 B 房交换机的接口 192.168.20.1（路由器接口不填默认网关）。<br>B 房观看机 192.168.20.10 / 255.255.255.0，默认网关 192.168.20.1。<br>验收结果：ping 通（TTL=127）；tracert 两行——网关一行、服务器一行，经过 1 个路由器；服务器 80 端口 LISTENING；http 返回 HTTP/1.1 200 OK。',
        en: 'Reference: Room A — streamer 192.168.10.10, live server 192.168.10.20, viewer 192.168.10.11, mask 255.255.255.0, gateway 192.168.10.1.<br>Router: the interface toward the Room A switch is 192.168.10.1, toward the Room B switch 192.168.20.1 (router interfaces get no default gateway).<br>Room B viewer: 192.168.20.10 / 255.255.255.0, gateway 192.168.20.1.<br>Expected results: ping replies (TTL=127); tracert shows two lines — the gateway and the server — i.e. one router; port 80 LISTENING on the server; http returns HTTP/1.1 200 OK.',
      },
      goals: {
        zh: [
          '<b>需求</b>：A 房间（直播现场）有推流机、直播服务器和 1 台观看机；B 房间有 1 台观看机。两个房间是不同的网段，中间用一台路由器相连',
          '地址规划：A 网段用 <code>192.168.10.0/24</code>，B 网段用 <code>192.168.20.0/24</code>（自己给每台设备分配地址，填进记录单）',
          '工具栏选好设备后单击画布放置；点【连线】再依次点击两台设备把它们连起来。给所有设备配 IP 和掩码；路由器接两个房间的接口分别作为各自的网关；每台 PC 和服务器都填默认网关',
          '验收：B 房观看机 <code>ping</code> 服务器 → 通；<code>tracert</code> 服务器 → 记录跳数；服务器 <code>netstat -an</code> → 80 端口 LISTENING；推流机 <code>http 服务器IP</code> → HTTP/1.1 200 OK',
          '拓展：和同伴互相制造一处故障（断开链路 / 改错掩码或网关），用 ping、ipconfig、tracert 找出来并修复，然后点击【验证】',
        ],
        en: [
          '<b>Requirement</b>: Room A (the live event) has a streamer, a live server and one viewer; Room B has one viewer. The rooms are different subnets, joined by one router',
          'Addressing: room A uses <code>192.168.10.0/24</code>, room B uses <code>192.168.20.0/24</code> (assign each device an address and fill in your worksheet)',
          'Pick a device in the toolbar and click the canvas to place it; press Link and click two devices to connect them. Give every device an IP and mask; the router interface toward each room is that room\'s gateway; every PC and the server need a default gateway',
          'Acceptance: the Room B viewer <code>ping</code>s the server (ok), <code>tracert</code>s it (record hops), the server shows port 80 LISTENING in <code>netstat -an</code>, and the streamer\'s <code>http server-ip</code> returns HTTP/1.1 200 OK',
          'Extension: hide one fault for a partner (downed link / wrong mask or gateway), find and fix it with ping, ipconfig and tracert, then press Verify',
        ],
      },
      build() { /* 学生从零搭建，本实验不预置拓扑 */ },
      checks: [
        { label: { zh: '拓扑规模满足需求（≥5 台设备，含服务器/路由器/≥2 台 PC）', en: 'Topology meets the requirement (≥5 devices incl. server, router, ≥2 PCs)' },
          run(done) {
            const ds = [...NS.world.devices.values()];
            const has = (t) => ds.filter(d => d.type === t).length;
            done(ds.length >= 5 && has('server') >= 1 && has('router') >= 1 && has('pc') >= 2);
          } },
        { label: { zh: '跨网段直播链路打通（不同网段的 PC 能 ping 通服务器）', en: 'Cross-subnet streaming path works (a PC in another subnet reaches the server)' },
          run(done) {
            const srv = [...NS.world.devices.values()].find(d => d.type === 'server' && d.interfaces[0].ip);
            if (!srv) return done(false);
            const IP = NS.IP;
            const pc = [...NS.world.devices.values()].find(d =>
              d.type === 'pc' && d.interfaces[0].ip && d.interfaces[0].mask &&
              !IP.inSubnet(d.interfaces[0].ip, srv.interfaces[0].ip, d.interfaces[0].mask));
            if (!pc) return done(false);
            pingCheck(pc, srv.interfaces[0].ip, done);
          } },
      ],
    },

    /* ════════ 基础练习 ════════ */
    {
      id: 'lab-ip',
      title: { zh: '实验 1 · IP 配置与直连通', en: 'Lab 1 · IP configuration & direct connectivity' },
      desc: { zh: '两台 PC 通过交换机相连。学习配置 IP 地址 / 子网掩码，理解同网段直连通信。',
              en: 'Two PCs on one switch. Configure IP/mask and understand same-subnet communication.' },
      goals: {
        zh: [
          '双击 <code>PC1</code> 打开终端，执行 <code>ipconfig</code> 查看初始状态（未配置 IP）',
          '在右侧属性面板为 <code>PC1</code> 配置 <code>192.168.1.10 / 255.255.255.0</code>，为 <code>PC2</code> 配置 <code>192.168.1.20 / 255.255.255.0</code>（同网段，无需网关）',
          '在 PC1 上执行 <code>ping 192.168.1.20</code>，应能 ping 通',
          '打开底部【抓包】页签观察：第一个报文是 <b>ARP 广播请求</b>（Who has…），然后是 ARP 应答，之后才是 ICMP——理解"ping 之前先 ARP"',
          '在 PC1 执行 <code>arp -a</code> 查看 ARP 缓存；单击 Switch1 查看 MAC 地址表',
        ],
        en: [
          'Double-click <code>PC1</code> to open a terminal; run <code>ipconfig</code> (no IP yet)',
          'In the inspector, give <code>PC1</code> <code>192.168.1.10/255.255.255.0</code> and <code>PC2</code> <code>192.168.1.20/255.255.255.0</code> (same subnet, no gateway needed)',
          'From PC1 run <code>ping 192.168.1.20</code> — it should succeed',
          'Open the Sniffer tab: the first frame is an <b>ARP broadcast</b> (Who has…), then the reply, and only then ICMP — "ARP before ping"',
          'Run <code>arp -a</code> on PC1; click Switch1 to inspect its MAC table',
        ],
      },
      build() {
        const sw = NS.createDevice('switch', 400, 240);
        const pc1 = NS.createDevice('pc', 160, 150);
        const pc2 = NS.createDevice('pc', 160, 330);
        NS.connectDevices(pc1, sw); NS.connectDevices(pc2, sw);
      },
      checks: [
        {
          label: { zh: '两台 PC 已配置同网段 IP', en: 'Both PCs have IPs in the same subnet' },
          run(done) { done(Boolean(sameSubnetPCs())); },
        },
        {
          label: { zh: 'PC1 → PC2 ping 连通', en: 'PC1 → PC2 ping succeeds' },
          run(done) {
            const pair = sameSubnetPCs();
            if (!pair || !pair.a.on || !pair.b.on) return done(false);
            return pingCheck(pair.a, pair.target.ip, done, pair.b);
          },
        },
      ],
    },

    {
      id: 'lab-route',
      title: { zh: '实验 2 · 跨网段通信与静态路由', en: 'Lab 2 · Cross-subnet routing & static routes' },
      desc: { zh: 'PC1—R1—R2—PC2 链型拓扑，接口 IP 已配好，但两台路由器缺少去对侧的路由。',
              en: 'PC1—R1—R2—PC2. Interface IPs are set, but both routers lack routes to the far side.' },
      goals: {
        zh: [
          '在 PC1 上 <code>ping 192.168.2.10</code>：观察"无法访问目标网络"（R1 无路由，回 ICMP 不可达）',
          '为 <code>Router1</code> 添加静态路由：目标 <code>192.168.2.0</code> 掩码 <code>255.255.255.0</code> 下一跳 <code>10.0.0.2</code>',
          '再次 ping：这次报文能到 R2，但回程丢失——为 <code>Router2</code> 添加返回路由：目标 <code>192.168.1.0</code> 掩码 <code>255.255.255.0</code> 下一跳 <code>10.0.0.1</code>',
          'ping 通后执行 <code>tracert 192.168.2.10</code>，观察两跳路径（TTL 递增 + 路由器回 ICMP 超时）',
          '在路由器终端可用 <code>show ip route</code> 查看路由表',
        ],
        en: [
          'From PC1 <code>ping 192.168.2.10</code>: note "Destination net unreachable" (R1 has no route)',
          'Add a static route on <code>Router1</code>: dest <code>192.168.2.0/255.255.255.0</code> via <code>10.0.0.2</code>',
          'Ping again: the request now reaches R2 but the reply is lost — add the return route on <code>Router2</code>: dest <code>192.168.1.0/255.255.255.0</code> via <code>10.0.0.1</code>',
          'Once it works, run <code>tracert 192.168.2.10</code> and watch the two hops (increasing TTL + ICMP time-exceeded)',
          'On a router terminal, <code>show ip route</code> lists the table',
        ],
      },
      build() {
        const pc1 = NS.createDevice('pc', 100, 240);
        const r1 = NS.createDevice('router', 300, 240);
        const r2 = NS.createDevice('router', 520, 240);
        const pc2 = NS.createDevice('pc', 720, 240);
        NS.connectDevices(pc1, r1); NS.connectDevices(r1, r2); NS.connectDevices(r2, pc2);
        cfg(pc1, 'eth0', '192.168.1.10', '255.255.255.0', '192.168.1.1');
        cfg(r1, 'ge0/0', '192.168.1.1', '255.255.255.0');
        cfg(r1, 'ge0/1', '10.0.0.1', '255.255.255.252');
        cfg(r2, 'ge0/0', '10.0.0.2', '255.255.255.252');
        cfg(r2, 'ge0/1', '192.168.2.1', '255.255.255.0');
        cfg(pc2, 'eth0', '192.168.2.10', '255.255.255.0', '192.168.2.1');
      },
      checks: [
        { label: { zh: 'Router1 与 Router2 均已配置去对侧的静态路由', en: 'Both routers have static routes to the far subnet' },
          run(done) {
            const routers = [...NS.world.devices.values()].filter(d => d.type === 'router');
            const hasRoute = (name, dest, nh) => routers.find(r => r.name === name)?.staticRoutes.some(
              r => r.dest === dest && r.mask === '255.255.255.0' && r.nh === nh);
            done(Boolean(hasRoute('Router1', '192.168.2.0', '10.0.0.2') &&
              hasRoute('Router2', '192.168.1.0', '10.0.0.1')));
          } },
        { label: { zh: 'PC1 → 192.168.2.10 ping 连通', en: 'PC1 → 192.168.2.10 ping succeeds' },
          run(done) {
            const pcs = [...NS.world.devices.values()].filter(d => d.type === 'pc');
            const pc1 = pcs.find(d => d.name === 'PC1'), pc2 = pcs.find(d => d.name === 'PC2');
            if (!pc1?.on || !pc2?.on || pc2.getInterface('eth0')?.ip !== '192.168.2.10') return done(false);
            return pingCheck(pc1, '192.168.2.10', done, pc2);
          } },
      ],
    },

    {
      id: 'lab-arp',
      title: { zh: '实验 3 · ARP 解析与交换机 MAC 学习', en: 'Lab 3 · ARP resolution & switch MAC learning' },
      desc: { zh: '3 台 PC + 1 台交换机。观察 ARP 广播/泛洪过程与交换机 MAC 地址表的学习。',
              en: '3 PCs + 1 switch. Watch ARP broadcast flooding and MAC-table learning.' },
      goals: {
        zh: [
          '先单击 <code>Switch1</code>：MAC 地址表当前为空',
          '在 <code>PC1</code> 上执行 <code>ping 192.168.1.20</code>（PC2），观察黄色 ARP 广播包从交换机<b>泛洪</b>到所有端口（PC3 也收到了广播）',
          '注意 PC3 收到"不是找自己"的 ARP 请求后<b>不回应</b>；只有 PC2 单播应答',
          '再次单击 Switch1：MAC 表已学习到 2 条记录；PC1 执行 <code>arp -a</code> 查看缓存',
          '再 ping PC3（<code>ping 192.168.1.30</code>），观察交换机对<b>已知单播</b>只发对应端口（无泛洪）',
        ],
        en: [
          'Click <code>Switch1</code> first: its MAC table is empty',
          'From <code>PC1</code> run <code>ping 192.168.1.20</code> (PC2): the yellow ARP broadcast is <b>flooded</b> to all ports (PC3 also receives it)',
          'PC3 does <b>not</b> reply to an ARP request not asking for it; only PC2 replies (unicast)',
          'Click Switch1 again: two entries learned; run <code>arp -a</code> on PC1',
          'Ping PC3 (<code>ping 192.168.1.30</code>): a <b>known unicast</b> is forwarded to one port only (no flooding)',
        ],
      },
      build() {
        const sw = NS.createDevice('switch', 430, 240);
        const pc1 = NS.createDevice('pc', 130, 120);
        const pc2 = NS.createDevice('pc', 130, 360);
        const pc3 = NS.createDevice('pc', 700, 240);
        NS.connectDevices(pc1, sw); NS.connectDevices(pc2, sw); NS.connectDevices(pc3, sw);
        cfg(pc1, 'eth0', '192.168.1.10', '255.255.255.0');
        cfg(pc2, 'eth0', '192.168.1.20', '255.255.255.0');
        cfg(pc3, 'eth0', '192.168.1.30', '255.255.255.0');
      },
      checks: [
        { label: { zh: 'Switch1 MAC 表已学习 ≥ 3 条', en: 'Switch1 learned ≥ 3 MAC entries' },
          run(done) {
            const sw = [...NS.world.devices.values()].find(d => d.type === 'switch');
            done(!!(sw && NS.Proto.macEntries(sw).length >= 3));
          } },
        { label: { zh: 'PC1 的 ARP 缓存中有 PC2 与 PC3', en: 'PC1 ARP cache has PC2 and PC3' },
          run(done) {
            const pc1 = [...NS.world.devices.values()].find(d => d.name === 'PC1');
            if (!pc1) return done(false);
            done(Boolean(NS.Proto.arpLookup(pc1, 'eth0', '192.168.1.20') && NS.Proto.arpLookup(pc1, 'eth0', '192.168.1.30')));
          } },
      ],
    },

    {
      id: 'lab-tcp',
      title: { zh: '实验 4 · TCP 三次握手与四次挥手', en: 'Lab 4 · TCP 3-way handshake & 4-way close' },
      desc: { zh: 'PC 与服务器（HTTP/Telnet 已开启）。用 telnet / netstat / 抓包 / 单步慢放观察 TCP 连接全过程。',
              en: 'PC + server (HTTP/Telnet on). Use telnet / netstat / sniffer / single-step to watch TCP lifecycle.' },
      goals: {
        zh: [
          '在 <code>PC1</code> 执行 <code>telnet 192.168.1.20</code> 前先点击工具栏 <b>⏸ 暂停</b>，输入命令后连按 <b>⏭ 单步</b>：逐帧观察 <code>SYN → SYN·ACK → ACK</code> 三次握手',
          '单击 <code>PC1</code> 或服务器，在右侧属性面板的 TCP 连接表观察 <code>SYN_SENT</code>、<code>SYN_RCVD</code> 和 <code>ESTABLISHED</code> 状态',
          '输入任意文字回车（作为数据发送），再输入 <code>quit</code> 断开：单步观察四次挥手 <code>FIN → ACK → FIN → ACK</code>',
          '观察 <code>TIME_WAIT</code>：重新 <code>telnet</code> 连一次，把仿真倍速调到 0.1×，输入 <code>quit</code>，然后在 PC1 执行 <code>netstat</code>——这个状态约保留 1 分钟（1× 时只有 6 秒，来不及输入）',
          '再试 <code>http 192.168.1.20</code> 观察完整流程：握手 → GET → 响应 → 服务器主动挥手；把服务器 HTTP 服务关掉重试，观察 <code>RST</code>（连接被拒绝）',
        ],
        en: [
          'Pause the sim (⏸), then run <code>telnet 192.168.1.20</code> on <code>PC1</code> and press <b>step (⏭)</b> repeatedly: watch <code>SYN → SYN·ACK → ACK</code>',
          'Select <code>PC1</code> or the server to watch <code>SYN_SENT</code>, <code>SYN_RCVD</code> and <code>ESTABLISHED</code> in the inspector’s TCP table',
          'Type a line (data), then <code>quit</code>: step through the 4-way close <code>FIN → ACK → FIN → ACK</code>',
          'Watch <code>TIME_WAIT</code>: open a new telnet session, set the speed to 0.1×, type <code>quit</code> and run <code>netstat</code> on PC1 — the state lasts about a minute (only 6 s at 1×)',
          'Try <code>http 192.168.1.20</code>: handshake → GET → response → server-initiated close. Disable HTTP on the server and retry to see <code>RST</code> (refused)',
        ],
      },
      build() {
        const sw = NS.createDevice('switch', 400, 240);
        const pc1 = NS.createDevice('pc', 140, 150);
        const srv = NS.createDevice('server', 140, 340);
        NS.connectDevices(pc1, sw); NS.connectDevices(srv, sw);
        cfg(pc1, 'eth0', '192.168.1.10', '255.255.255.0');
        cfg(srv, 'eth0', '192.168.1.20', '255.255.255.0');
      },
      checks: [
        { label: { zh: '服务器出现过 ESTABLISHED 连接', en: 'An ESTABLISHED connection appeared on the server' },
          run(done) {
            const srv = [...NS.world.devices.values()].find(d => d.type === 'server');
            done(!!(srv && srv._tcpHist && srv._tcpHist.established >= 1));
          } },
        { label: { zh: '至少一条连接通过 FIN 挥手完整关闭', en: 'At least one connection closed cleanly via FIN' },
          run(done) {
            const srv = [...NS.world.devices.values()].find(d => d.type === 'server');
            done(!!(srv && srv._tcpHist && srv._tcpHist.finClosed >= 1));
          } },
      ],
    },

    {
      id: 'lab-trouble',
      title: { zh: '实验 5 · 网络故障排查', en: 'Lab 5 · Troubleshooting' },
      desc: { zh: '网络"不通"了——用 ipconfig / ping / tracert 等命令定位并修复两处故障。',
              en: 'The network is down — use ipconfig / ping / tracert to locate and fix two faults.' },
      answer: {
        zh: '故障 1：PC2 的子网掩码被错误配置为 255.255.0.0（应为 255.255.255.0）。<br>故障 2：Switch2 与 PC2 之间的链路被断开（点击该链路恢复）。',
        en: 'Fault 1: PC2 has the wrong mask 255.255.0.0 (should be 255.255.255.0).<br>Fault 2: the Switch2–PC2 link is down (click it to restore).',
      },
      goals: {
        zh: [
          '需求：PC1（192.168.1.10）必须能 ping 通 PC2（192.168.2.10）',
          '排查思路：先 <code>ping</code> 看现象 → <code>ipconfig</code> 检查本机配置 → <code>tracert</code> 定位断点 → 检查链路状态',
          '共 <b>2 处</b>故障：一处配置错误、一处链路断开（画布上断开的链路显示为红色虚线）',
          '修好后用实验面板的【验证】按钮验收；卡住了请向老师要提示',
        ],
        en: [
          'Goal: PC1 (192.168.1.10) must ping PC2 (192.168.2.10)',
          'Method: <code>ping</code> to observe → <code>ipconfig</code> to check local config → <code>tracert</code> to find the break → check link state',
          'There are <b>2</b> faults: one misconfiguration and one downed link (red dashed line on canvas)',
          'Verify with the check button; ask your teacher for a hint if stuck',
        ],
      },
      build() {
        const pc1 = NS.createDevice('pc', 90, 240);
        const sw1 = NS.createDevice('switch', 240, 240);
        const r1 = NS.createDevice('router', 400, 240);
        const sw2 = NS.createDevice('switch', 560, 240);
        const pc2 = NS.createDevice('pc', 710, 240);
        NS.connectDevices(pc1, sw1); NS.connectDevices(sw1, r1); NS.connectDevices(r1, sw2); NS.connectDevices(sw2, pc2);
        cfg(pc1, 'eth0', '192.168.1.10', '255.255.255.0', '192.168.1.1');
        cfg(r1, 'ge0/0', '192.168.1.1', '255.255.255.0');
        cfg(r1, 'ge0/1', '192.168.2.1', '255.255.255.0');
        /* 故障 1：PC2 掩码配错 */
        cfg(pc2, 'eth0', '192.168.2.10', '255.255.0.0', '192.168.2.1');
        /* 故障 2：末段链路断开 */
        const lastLink = [...NS.world.links.values()].find(l => {
          const [e1, e2] = l.endpoints();
          return (e1.dev === pc2 || e2.dev === pc2);
        });
        if (lastLink) lastLink.up = false;
      },
      checks: [
        { label: { zh: 'PC1 → 192.168.2.10 ping 连通（两处故障均已修复）', en: 'PC1 → 192.168.2.10 ping succeeds (both faults fixed)' },
          run(done) {
            const pcs = [...NS.world.devices.values()].filter(d => d.type === 'pc');
            const pc1 = pcs.find(d => d.name === 'PC1'), pc2 = pcs.find(d => d.name === 'PC2');
            if (!pc1?.on || !pc2?.on) return done(false);
            const target = pc2.getInterface('eth0');
            if (target?.ip !== '192.168.2.10' || target.mask !== '255.255.255.0' ||
                !NS.world.links.get(target.linkId)?.up) return done(false);
            return pingCheck(pc1, target.ip, done, pc2);
          } },
      ],
    },
  ];

  const topologySignature = ({ devices, links }) => JSON.stringify({ devices, links });

  const Labs = {
    active: null,
    builtSnapshot: null,
    _checkRun: null,

    init() {
      NS.I18N.onChange(() => { this.renderList(); this.renderActive(); });
      NS.Teacher.onChange(() => { if (this.active && this.active.answer) this.renderActive(); });
      NS.Bus.on('world:cleared', () => {
        this.active = null;
        this.builtSnapshot = null;
        this.renderActive();
      });
      this.renderList();
    },

    isPristineTopology(topology) {
      return this.builtSnapshot === topologySignature(topology);
    },

    renderList() {
      const box = document.getElementById('labs-list');
      box.replaceChildren();
      const GROUPS = {
        unit2: { zh: '📗 第二单元 · 两课时实验（配套实验手册）', en: '📗 Unit 2 · Two-period labs (from the lab manual)' },
        basic: { zh: '📘 基础练习', en: '📘 Basic practice' },
      };
      const zh = NS.I18N.lang === 'zh';
      Object.keys(GROUPS).forEach(g => {
        const labs = LABS.filter(l => (l.group || 'basic') === g);
        if (!labs.length) return;
        const h = document.createElement('div');
        h.className = 'lab-group-title';
        h.textContent = zh ? GROUPS[g].zh : GROUPS[g].en;
        box.appendChild(h);
        labs.forEach(lab => {
          const item = document.createElement('div');
          item.className = 'lab-item';
          item.innerHTML = `<h4>${lab.title[zh ? 'zh' : 'en']}</h4><p>${lab.desc[zh ? 'zh' : 'en']}</p>`;
          const b = document.createElement('button');
          b.className = 'lab-load';
          b.dataset.labId = lab.id;
          b.textContent = zh ? '加载实验' : 'Load lab';
          b.addEventListener('click', () => this.load(lab.id));
          item.appendChild(b);
          box.appendChild(item);
        });
      });
    },

    load(id) {
      const lab = LABS.find(l => l.id === id);
      if (!lab || !NS.App.confirmReplacement('toast.confirmLab')) return;
      NS.world.clear();                 /* 实验替换整个拓扑，必须先清空 */
      lab.build();
      this.active = lab;
      this.builtSnapshot = topologySignature(NS.saveTopology());
      NS.toast && NS.toast(NS.t('toast.labLoad') + ' · ' + pick(lab.title), 'ok');
      this.renderActive();
      document.getElementById('labs-panel').classList.toggle('collapsed', window.matchMedia('(max-width: 1080px)').matches);
    },

    renderActive() {
      this.stopChecks();
      const box = document.getElementById('labs-list');
      const exist = document.getElementById('lab-active');
      if (exist) exist.remove();
      const lab = this.active;
      if (!lab) return;
      const div = document.createElement('div');
      div.id = 'lab-active';
      const goals = pick(lab.goals).map(g => `<li>${g}</li>`).join('');
      div.innerHTML = `<h3>${pick(lab.title)}</h3><div class="lab-goal"><ol style="padding-left:0;list-position:inside;">${goals}</ol></div>`;

      const actions = document.createElement('div');
      actions.className = 'lab-actions';
      const chk = document.createElement('button');
      chk.id = 'lab-verify';
      chk.textContent = NS.I18N.lang === 'zh' ? '✓ 验证' : '✓ Verify';
      chk.addEventListener('click', () => this.runChecks());
      actions.appendChild(chk);
      const back = document.createElement('button');
      back.textContent = NS.I18N.lang === 'zh' ? '返回列表' : 'Back';
      back.addEventListener('click', () => { this.active = null; this.renderActive(); this.renderList(); });
      actions.appendChild(back);
      div.appendChild(actions);

      const checks = document.createElement('div');
      checks.id = 'lab-checks';
      div.appendChild(checks);

      /* 参考答案只在教师模式下才渲染进 DOM——学生端连这个节点都不存在 */
      if (lab.answer && NS.Teacher.unlocked) {
        const details = document.createElement('details');
        details.className = 'lab-answer';
        const summary = document.createElement('summary');
        summary.textContent = NS.t('teacher.answer');
        details.appendChild(summary);
        pick(lab.answer).split(/<br\s*\/?>/i).map(s => s.trim()).filter(Boolean).forEach(line => {
          const p = document.createElement('p');
          p.textContent = line;
          details.appendChild(p);
        });
        div.appendChild(details);
      }
      box.prepend(div);
    },

    stopChecks() {
      const run = this._checkRun;
      if (!run) return;
      this._checkRun = null;
      clearTimeout(run.timer);
      run.cancel?.();
      run.button.disabled = false;
    },

    runChecks() {
      if (this._checkRun) return;
      const lab = this.active;
      const box = document.getElementById('lab-checks');
      const button = document.getElementById('lab-verify');
      if (!lab || !box || !button || !lab.checks.length) return;
      const run = { button, timer: null, cancel: null };
      this._checkRun = run;
      button.disabled = true;
      box.replaceChildren();
      NS.SimLoop.play();
      const queue = lab.checks.slice();
      const next = () => {
        if (this._checkRun !== run) return;
        const c = queue.shift();
        const row = document.createElement('div');
        row.className = 'lab-check';
        row.innerHTML = `<span class="mark">…</span><span>${pick(c.label)}</span>`;
        box.appendChild(row);
        const mark = row.querySelector('.mark');
        const done = (pass) => {
          if (this._checkRun !== run) return;
          run.cancel = null;
          row.classList.add(pass ? 'ok' : 'bad');
          mark.textContent = pass ? '✓' : '✗';
          if (queue.length) run.timer = setTimeout(next, 300);
          else this.stopChecks();
        };
        try {
          run.cancel = c.run(done);
        } catch (e) { console.error(e); done(false); }
      };
      next();
    },
  };

  NS.Labs = Labs;
  NS.LABS = LABS;
})(typeof window !== 'undefined' ? window : globalThis);
