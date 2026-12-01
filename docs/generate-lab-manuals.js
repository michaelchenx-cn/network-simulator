/* 生成两份《网络模拟器上机实验手册》docx（课时 1 / 课时 2）
 * 规范：讲义/实验单场景 —— A4 紧凑边距、黑白灰、SimHei 标题 + SimSun 正文、
 * 手工编号（禁 numbering 样式）、表格百分比宽度、行距 1.3x、正文首行缩进 2 字符。
 */
'use strict';
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, Footer,
  AlignmentType, HeadingLevel, WidthType, BorderStyle, ShadingType, PageNumber, VerticalAlign,
} = require('docx');
const fs = require('fs');

/* ── 调色（黑白灰，便于复印） ── */
const C = { title: '000000', body: '000000', section: '333333', hint: '555555', headerBg: 'F0F0F0', line: '999999', soft: 'CCCCCC' };

/* ── 组件 ── */
const HEI = { ascii: 'Times New Roman', eastAsia: 'SimHei' };
const SONG = { ascii: 'Times New Roman', eastAsia: 'SimSun' };
const MONO = { ascii: 'Courier New', eastAsia: 'SimSun' };

function docTitle(text) {
  return new Paragraph({
    alignment: AlignmentType.CENTER, spacing: { before: 120, after: 60, line: 400, lineRule: 'atLeast' },
    children: [new TextRun({ text, bold: true, size: 32, font: HEI, color: C.title })],
  });
}
function subTitle(text) {
  return new Paragraph({
    alignment: AlignmentType.CENTER, spacing: { after: 120, line: 340, lineRule: 'atLeast' },
    children: [new TextRun({ text, bold: true, size: 26, font: HEI, color: C.section })],
  });
}
function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1, spacing: { before: 320, after: 100, line: 340, lineRule: 'atLeast' },
    children: [new TextRun({ text, bold: true, size: 28, font: HEI, color: C.title })],
  });
}
function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2, spacing: { before: 200, after: 80, line: 312 },
    children: [new TextRun({ text, bold: true, size: 24, font: HEI, color: C.section })],
  });
}
/* 正文段（首行缩进） */
function body(text, opts = {}) {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED, indent: { firstLine: 480 }, spacing: { line: 312, after: opts.after ?? 40 },
    children: runs(text),
  });
}
/* 步骤条目：手工编号、不缩进、命令等宽 */
function step(no, text) {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED, indent: { left: 240, hanging: 0 }, spacing: { line: 312, after: 40 },
    children: [new TextRun({ text: `${no}. `, size: 24, font: SONG, color: C.body }), ...runs(text)],
  });
}
/* 支持 **cmd** 片段转等宽加粗黑色（黑白复印清晰） */
function runs(text) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return parts.map(p => p.startsWith('**') && p.endsWith('**')
    ? new TextRun({ text: p.slice(2, -2), size: 22, font: MONO, bold: true, color: '000000' })
    : new TextRun({ text: p, size: 24, font: SONG, color: C.body }));
}
function blank(label, width) {
  return new Paragraph({
    spacing: { line: 360, after: 60 }, indent: { left: 240 },
    children: [
      new TextRun({ text: label + '：', size: 24, font: SONG, color: C.body }),
      new TextRun({ text: '_'.repeat(width || 22), size: 24, font: SONG, color: C.body }),
    ],
  });
}
function checkline(text) {
  return new Paragraph({
    spacing: { line: 360, after: 60 }, indent: { left: 240 },
    children: [new TextRun({ text: '　'.repeat(2) + text, size: 24, font: SONG, color: C.body })],
  });
}
const cellMargins = { top: 60, bottom: 60, left: 100, right: 100 };
function th(text, pct) {
  return new TableCell({
    width: { size: pct, type: WidthType.PERCENTAGE }, margins: cellMargins, verticalAlign: VerticalAlign.CENTER,
    shading: { type: ShadingType.CLEAR, fill: C.headerBg },
    children: [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { line: 280 },
      children: [new TextRun({ text, bold: true, size: 21, font: HEI, color: C.title })] })],
  });
}
function td(text, pct, opts = {}) {
  return new TableCell({
    width: { size: pct, type: WidthType.PERCENTAGE }, margins: cellMargins, verticalAlign: VerticalAlign.CENTER,
    children: [new Paragraph({
      alignment: opts.center ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { line: 280 },
      children: [new TextRun({ text: String(text), size: 21, font: opts.mono ? MONO : SONG, color: C.body })],
    })],
  });
}
function tableTitle(text) {
  return new Paragraph({
    keepNext: true, spacing: { before: 80, after: 60 },
    children: [new TextRun({ text, bold: true, size: 21, font: HEI, color: C.section })],
  });
}
function makeTable(headerCells, rows) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: headerCells }),
      ...rows.map(r => new TableRow({ cantSplit: true, children: r })),
    ],
  });
}
/* 学生信息行（无密封线 → 页眉横排） */
function infoRow() {
  const W = [21, 23, 23, 33];
  const cell = (text, align, pct) => new TableCell({
    width: { size: pct, type: WidthType.PERCENTAGE }, margins: { top: 40, bottom: 40, left: 40, right: 40 },
    children: [new Paragraph({ alignment: align, spacing: { line: 300 },
      children: [new TextRun({ text, size: 21, font: SONG, color: C.body })] })],
  });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [new TableRow({ cantSplit: true, children: [
      cell('班级：________', AlignmentType.LEFT, W[0]),
      cell('姓名：________', AlignmentType.CENTER, W[1]),
      cell('学号：________', AlignmentType.CENTER, W[2]),
      cell('日期：____年__月__日', AlignmentType.RIGHT, W[3]),
    ] })],
  });
}
/* 使用说明框（细边框，左对齐避免两端对齐拉大字距） */
function noteBox(lines) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [new TableRow({ cantSplit: true, children: [new TableCell({
      width: { size: 100, type: WidthType.PERCENTAGE }, margins: { top: 100, bottom: 100, left: 160, right: 160 },
      shading: { type: ShadingType.CLEAR, fill: 'FAFAFA' },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 4, color: C.soft }, bottom: { style: BorderStyle.SINGLE, size: 4, color: C.soft },
        left: { style: BorderStyle.SINGLE, size: 4, color: C.soft }, right: { style: BorderStyle.SINGLE, size: 4, color: C.soft },
      },
      children: lines.map((t, i) => new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: { line: 300, after: i === lines.length - 1 ? 0 : 40 },
        children: runs(t),
      })),
    })] })],
  });
}
const footer = () => new Footer({ children: [new Paragraph({
  alignment: AlignmentType.CENTER,
  children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, font: SONG, color: C.hint })],
})] });

const URL = 'https://network-simulator-shangyin-6gbcyt4s16c1d1ea.webapps.tcloudbase.com';
const commonNotes = [
  '打开网络模拟器（任选其一）：浏览器访问 ' + URL + '；或双击老师下发的 index.html 文件。',
  '操作约定：**单击**设备＝选中（右侧面板配置参数）；**双击**设备＝打开命令行终端；底部可切换【终端】【抓包】【事件日志】页签。',
  '本手册实验已内置在模拟器中：点击工具栏【实验】，在\u201c第二单元·两课时实验\u201d分组里加载对应实验，按步骤操作并填写记录单。',
];

/* ══════════════ 课时 1 ══════════════ */
const p1 = new Document({
  styles: { default: { document: {
    run: { font: SONG, size: 24, color: C.body },
    paragraph: { spacing: { line: 312 } },
  } } },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 850, bottom: 850, left: 1200, right: 1200 } } },
    footers: { default: footer() },
    children: [
      docTitle('网络模拟器上机实验手册（课时一）'),
      subTitle('连入网络：IP 地址与通信路径'),
      infoRow(),
      new Paragraph({ spacing: { after: 60 }, children: [] }),
      noteBox(commonNotes.concat(['对应课本：第二单元第 6 课《数字身份辨设备》、第 8 课《路由路径靠算法》。建议用时：45 分钟。'])),
      body('本课时通过三个实验，学会查看和配置本机 IP 地址，会用 ping 检测连通性并观察地址解析（ARP）过程，会用 tracert 追踪通信路径、理解默认网关与路由器的作用。', { after: 80 }),

      /* ── 实验一 ── */
      h1('实验一　查看与配置 IP 地址（15 分钟）'),
      body('实验目的：知道 IP 地址的作用与点分十进制表示；体会同一网络中 IP 地址不能随意设置——地址必须合法。'),
      h2('实验步骤'),
      step(1, '新建拓扑：工具栏依次点击 PC、交换机、PC，在画布上放置两台 PC 和一台交换机；点击\u201c连线\u201d按钮，依次点击 PC1→Switch1、PC2→Switch1 完成连线。'),
      step(2, '双击 PC1 打开终端，输入 **ipconfig** 回车，观察并记录显示结果。'),
      step(3, '单击选中 PC1，在右侧属性面板的 IP 地址栏填入 **192.168.1.10**，子网掩码选择 **255.255.255.0**；用同样方法为 PC2 配置 **192.168.1.20**。'),
      step(4, '再次在 PC1 执行 **ipconfig**，与第 2 步对比变化。'),
      step(5, '把 PC1 的 IP 改成 **192.168.1.260**，观察系统提示；之后改回 **192.168.1.10**。'),
      step(6, '执行 **ipconfig /all**，找到并记录 PC1 网卡的物理地址（MAC 地址）。'),
      h2('实验记录'),
      tableTitle('记录单 1-1'),
      makeTable(
        [th('观察项', 46), th('记录', 38), th('选项', 16)],
        [
          [td('未配置时 ipconfig 显示的 IPv4 地址', 46), td('___________', 38), td('', 16)],
          [td('配置后 PC1 的 IPv4 地址 / 子网掩码', 46), td('___________ / ___________', 38), td('', 16)],
          [td('该地址属于（课本 6.1）', 46), td('', 38), td('□公用 □私有', 16, { center: true })],
          [td('末位改成 260 后系统提示', 46), td('', 38), td('□不合法 □冲突', 16, { center: true })],
          [td('PC1 网卡物理地址（MAC）', 46), td('___________', 38), td('', 16)],
        ],
      ),
      body('思考：课本第 6 课实验里\u201c把本机 IP 改成教师用机的 IP\u201d会在真实计算机上提示什么？为什么模拟器里两台设备配相同地址不会报错？（提示：模拟器没有模拟\u201c地址冲突检测\u201d，这个观察点要在真实计算机上完成。）', { after: 60 }),

      /* ── 实验二 ── */
      h1('实验二　ping 连通测试与 ARP（10 分钟）'),
      body('实验目的：会用 ping 检测设备是否接入网络；知道 ping 之前系统要先完成 ARP 地址解析——把 IP 地址对应到 MAC 地址。'),
      h2('实验步骤'),
      step(1, '点击底部【抓包】页签，确认\u201c捕获点\u201d为\u201c所有链路\u201d。'),
      step(2, '在 PC1 终端执行 **ping 192.168.1.20**，观察：终端的回复信息（字节/时间/TTL），以及画布上先后飞过的报文（第一个是黄色的 ARP 广播，之后才是青色的 ICMP）。'),
      step(3, '在抓包列表点击第一条 ARP 报文，右侧\u201c逐层解码\u201d中找到\u201c目标 MAC：FF:FF:FF:FF:FF:FF（广播）\u201d。'),
      step(4, '在 PC1 执行 **arp -a**，记录 192.168.1.20 对应的物理地址，与记录单 1-1 中 PC2 的 MAC 对照。'),
      step(5, '在 PC2 终端执行 **ping 192.168.1.10**（反向测试）。'),
      h2('实验记录'),
      blank('ping 通时每条回复显示的字节 / 时间 / TTL', 30),
      blank('排在 ICMP 之前的报文协议及其目标形式（单播/广播）'),
      blank('arp -a 查到的 192.168.1.20 物理地址', 30),
      checkline('它与记录单 1-1 中 PC2 的 MAC 是否一致：□ 一致　□ 不一致'),

      /* ── 实验三 ── */
      h1('实验三　默认网关与 tracert 路径追踪（15 分钟）'),
      body('实验目的：会用 tracert 追踪通信路径并数出经过的路由器；理解默认网关就是通信要经过的第一个路由器（课本 8.1、8.2）。'),
      h2('实验步骤'),
      step(1, '点击工具栏【实验】，加载\u201c课时 1·实验三　默认网关与 tracert 路径追踪\u201d（拓扑：PC1—Router1—Router2—PC2，网络参数已配好）。'),
      step(2, '双击 PC1，执行 **ipconfig**，找到\u201c默认网关\u201d一行并记录——它就是通信经过的第一个路由器。'),
      step(3, '执行 **tracert 192.168.2.10**，观察逐行输出：每行是一跳，每跳显示 3 个时间值。'),
      step(4, '数一数：到达目的地共经过几个路由器（不含本机与目标 PC2）。'),
      step(5, '单击画布上 Router1—Router2 之间的链路，在属性面板点击\u201c断开\u201d；再次执行 **tracert 192.168.2.10**，观察从第几跳开始显示\u201c请求超时\u201d（提示：第 1 跳 Router1 仍会正常应答）。'),
      step(6, '把链路恢复为\u201c连通\u201d；双击 Router1，执行 **show ip route** 查看路由表。完成后点击实验面板的\u201c验证\u201d按钮。'),
      h2('实验记录'),
      blank('PC1 的默认网关及对应的设备名'),
      blank('tracert 共经过的路由器数量', 16),
      blank('断开中间链路后，从第几跳开始\u201c请求超时\u201d', 16),
      blank('路由器转发依据的表叫什么（课本 8.2）'),
      body('小结：报文每经过一台路由器称为一跳；路由表记录的是\u201c下一站\u201d而不是最终目的地；这正是第 4 课\u201c存储转发\u201d思想在现实网络中的体现。', { after: 60 }),

      /* ── 附录 ── */
      h1('附录　本课时命令速查卡'),
      makeTable(
        [th('命令', 30), th('作用', 70)],
        [
          [td('ipconfig', 30, { mono: true }), td('查看本机 IP 地址、子网掩码、默认网关', 70)],
          [td('ipconfig /all', 30, { mono: true }), td('加参数 /all：查看物理地址（MAC）等更多信息', 70)],
          [td('ping 对方IP', 30, { mono: true }), td('检测能否与对方通信；回复中含字节数、时间和 TTL', 70)],
          [td('arp -a', 30, { mono: true }), td('查看 ARP 缓存：已学到的 IP 地址与 MAC 地址对应关系', 70)],
          [td('tracert 目标IP', 30, { mono: true }), td('追踪并显示到达目标经过的每一跳路由器', 70)],
        ],
      ),
      body('课后延伸（需真实联网计算机，由老师安排）：在真实计算机上把本机 IP 改成同学计算机的 IP，观察\u201c地址冲突\u201d提示；用 ipconfig 查看本机 IPv6 地址（模拟器暂不支持 IPv6）。', { after: 0 }),
    ],
  }],
});

/* ══════════════ 课时 2 ══════════════ */
const p2 = new Document({
  styles: { default: { document: {
    run: { font: SONG, size: 24, color: C.body },
    paragraph: { spacing: { line: 312 } },
  } } },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 850, bottom: 850, left: 1200, right: 1200 } } },
    footers: { default: footer() },
    children: [
      docTitle('网络模拟器上机实验手册（课时二）'),
      subTitle('看见协议：连接、握手与组网'),
      infoRow(),
      new Paragraph({ spacing: { after: 60 }, children: [] }),
      noteBox(commonNotes.concat(['对应课本：第二单元第 5 课《网络协议分层设》、第 9 课《数据传输有新意》、第 10 课《综合所学建网络》。建议用时：45 分钟。'])),
      body('本课时先借助 netstat 和抓包工具\u201c看见\u201dTCP 三次握手，再综合运用组网知识，从零搭建一个具有直播功能的小型网络并完成验收。', { after: 80 }),

      /* ── 实验四 ── */
      h1('实验四　netstat 与 TCP\u201c三次握手\u201d（20 分钟）'),
      body('实验目的：会用 netstat 查看 TCP 连接状态；通过抓包分析出三次握手 SYN → SYN·ACK → ACK 的过程（课本 9.2）。'),
      h2('实验步骤'),
      step(1, '点击工具栏【实验】，加载\u201c课时 2·实验四　netstat 与 TCP 三次握手\u201d（拓扑：PC1 + Server1）。'),
      step(2, '在 PC1 执行 **netstat -an**：此时连接表里没有任何 PC1 的连接。'),
      step(3, '执行 **telnet 192.168.1.20**，连接后随意输入一行文字回车（会收到服务器回显）。注意：会话期间终端输入都发给了服务器，不能再执行命令——真实的 telnet 也是这样。'),
      step(4, '双击画布上的 Server1，在服务器的终端执行 **netstat -an**：可以看到一条状态为 ESTABLISHED（已建立）的连接，记录两边的地址和端口。'),
      step(5, '打开【抓包】面板，依次点击最前面的三条 TCP 报文，在\u201c逐层解码\u201d中展开 Ethernet II → IP → TCP 三层，填写记录单 2-1。'),
      step(6, '进阶（可由老师演示）：先点\u201c暂停\u201d，再重新执行 telnet，然后连续点击\u201c单步\u201d按钮，逐帧观看 SYN 飞出 → SYN·ACK 飞回 → ACK 飞出。'),
      step(7, '回到 PC1 输入 **quit** 退出会话，立即执行 **netstat -an**，可以看到 TIME_WAIT 状态——连接要等待一段时间才彻底释放。然后点击实验面板\u201c验证\u201d。'),
      h2('实验记录'),
      blank('ESTABLISHED 行：本地地址（服务器侧）与外部地址（PC1 侧）'),
      tableTitle('记录单 2-1　三次握手报文（按顺序）'),
      makeTable(
        [th('次序', 12), th('源 IP : 端口', 30), th('目标 IP : 端口', 30), th('标识（Flags）', 28)],
        [
          [td('1', 12, { center: true }), td('', 30), td('', 30), td('', 28)],
          [td('2', 12, { center: true }), td('', 30), td('', 30), td('', 28)],
          [td('3', 12, { center: true }), td('', 30), td('', 30), td('', 28)],
        ],
      ),
      blank('一条 TCP 连接由几次报文交互建立；第 1 步发起方发送的标识是', 24),
      blank('quit 之后 netstat 显示的状态及含义'),
      blank('每条报文从外到内分几层，分别是什么（体现课本第 5 课的什么思想）'),

      /* ── 实验五 ── */
      h1('实验五　综合组网：校园直播网络（20 分钟）'),
      body('实验目的：综合运用设备选择、连接方式与网络参数设置知识，搭建具有直播功能的小型网络并用 ping 验收（课本第 10 课）。'),
      h2('任务需求'),
      body('校园读书节要在两个房间同时直播：A 房间有主播用的推流机 PC0 和直播服务器 Server1；B 房间有两台观看用的 PC（其中一台命名 PC2）。两个房间是独立网段，通过一台路由器互联。'),
      tableTitle('参考拓扑与连接关系'),
      makeTable(
        [th('设备', 22), th('角色', 28), th('连接到', 50)],
        [
          [td('PC0 / PC1', 22), td('A 房 推流机 / 观看机', 28), td('Switch1（A 房交换机）', 50)],
          [td('Server1', 22), td('直播服务器（静态 IP）', 28), td('Switch1', 50)],
          [td('Router1', 22), td('两网段间的路由器', 28), td('ge0/0 口接 Switch1，ge0/1 口接 Switch2', 50)],
          [td('PC2', 22), td('B 房 观看机', 28), td('Switch2（B 房交换机）', 50)],
        ],
      ),
      h2('实验步骤'),
      step(1, '点击工具栏【实验】，加载\u201c课时 2·实验五\u201d（空画布，从零搭建）。地址规划：A 网段 192.168.10.0/24，B 网段 192.168.20.0/24，自拟每台设备的具体地址。'),
      step(2, '放置设备并按下表连线；为所有设备配置 IP 和子网掩码；路由器两个接口分别作为两边的网关；为 PC 配置默认网关；服务器使用静态地址。'),
      step(3, '验收一：PC2 执行 **ping 服务器IP**，应能 ping 通。'),
      step(4, '验收二：PC2 执行 **tracert 服务器IP**，记录经过的跳数。'),
      step(5, '验收三：Server1 终端执行 **netstat -an**，确认 80 端口处于 LISTENING（直播服务待命）。'),
      step(6, '验收四：PC0 执行 **http 服务器IP**，模拟访问直播页面，应看到 HTTP/1.1 200 OK。完成后点击实验面板\u201c验证\u201d。'),
      step(7, '拓展（两人一组）：同伴暗中制造一处故障（断开某链路，或改错某台设备的掩码/网关），你用 ping、ipconfig、tracert 定位并修复，然后交换角色。'),
      h2('实验记录'),
      tableTitle('记录单 2-2　地址规划表'),
      makeTable(
        [th('设备', 22), th('IP 地址', 26), th('默认网关', 22), th('静态/动态及理由', 30)],
        [
          [td('PC0（推流机）', 22), td('', 26), td('', 22), td('', 30)],
          [td('Server1（服务器）', 22), td('', 26), td('', 22), td('', 30)],
          [td('PC1（A 房观看）', 22), td('', 26), td('', 22), td('', 30)],
          [td('PC2（B 房观看）', 22), td('', 26), td('', 22), td('', 30)],
          [td('Router1 接口 A / B', 22), td('______ / ______', 26), td('—', 22, { center: true }), td('', 30)],
        ],
      ),
      blank('验收：PC2 ping 服务器　□通　□不通；tracert 经过跳数', 14),
      blank('PC0 收到的 HTTP 响应状态码'),
      blank('故障排查：现象 / 使用的命令 / 原因'),

      /* ── 附录 ── */
      h1('附录　本课时命令速查卡'),
      makeTable(
        [th('命令', 30), th('作用', 70)],
        [
          [td('netstat -an', 30, { mono: true }), td('查看本机 TCP 连接与状态（ESTABLISHED / TIME_WAIT / LISTENING）', 70)],
          [td('telnet IP', 30, { mono: true }), td('建立 TCP 会话；会话中输入的内容发给服务器；quit 退出', 70)],
          [td('http IP', 30, { mono: true }), td('模拟浏览器访问：握手 → GET → 200 OK → 关闭', 70)],
          [td('show ip route', 30, { mono: true }), td('路由器上查看路由表（交换机上用 show mac 看 MAC 地址表）', 70)],
          [td('Ctrl+C', 30, { mono: true }), td('中断正在运行的命令（如 ping -t、tracert）', 70)],
        ],
      ),
      body('完成后请把手册交给老师检查记录单；两课时全部完成的同学，可以尝试模拟器\u201c基础练习\u201d分组里的\u201c网络故障排查\u201d实验。', { after: 0 }),
    ],
  }],
});

/* ── 输出 ── */
const OUT = '/Users/suis/Documents/Zcode/Network Simulator/docs';
Promise.all([
  Packer.toBuffer(p1).then(b => fs.writeFileSync(`${OUT}/实验手册-课时1-连入网络.docx`, b)),
  Packer.toBuffer(p2).then(b => fs.writeFileSync(`${OUT}/实验手册-课时2-看见协议.docx`, b)),
]).then(() => console.log('OK: 两份手册已生成'));
