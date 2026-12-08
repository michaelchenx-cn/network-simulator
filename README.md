# 网络模拟器 · Network Simulator

一个面向计算机网络课堂教学的网页版网络模拟器。普通练习可直接打开 `index.html`。需登录并集中归档的上机测试通过 AI Center 应用服务运行。

## 功能特性

### 拓扑搭建
- 设备：**PC、服务器、路由器（最多 4 接口）、交换机（端口自动扩展）**
- 拖放放置、连线、缩放平移、删除；设备开关机；链路断开/恢复、传播时延与**丢包率**设置（故障注入）

### 真实协议仿真（可观察）
| 层 | 仿真内容 |
|---|---|
| 以太网 | 帧封装、MAC 寻址、广播 |
| ARP | 缓存查询 → 广播请求（交换机泛洪）→ 单播应答 → 缓存学习，`arp -a` 可查 |
| IPv4 | 最长前缀匹配（直连 + 静态路由）、本机 IP 与 127/8 回环通信、TTL 逐跳递减、跨网段转发时 MAC 重封装 / IP 端到端不变 |
| ICMP | Echo 请求/应答、超时（tracert 原理）、目标不可达（net/host unreachable） |
| TCP | 三次握手、四次挥手、TIME_WAIT(2MSL)、未确认报文重传、按序交付与重复数据去重、重传耗尽后关闭、RST（端口未监听） |

### 命令行终端（双击设备打开，仿 Windows 输出，中/英可切换）
```
ipconfig [/all]      查看 IP / 掩码 / 网关 / MAC（空接口显示未配置）
ping [-n N | -t | -i TTL] <IP>     连通性测试（先 ARP 后 ICMP，可观察）
tracert <IP>         逐跳跟踪，显示实测往返时间（* 超时，— 未发送）
arp -a | arp -d      按 IPv4 地址数值查看 / 清空 ARP 缓存
netstat [-an]        TCP 连接与状态（SYN_SENT / ESTABLISHED / TIME_WAIT …）
route print              查看路由表（PC、服务器、路由器）
route add <目标> [mask <掩码>] <下一跳>   添加静态路由，省略掩码时使用 /32
route delete <目标>      删除静态路由
telnet <IP> [端口]   建立 TCP 会话（观察握手 / 挥手 / 回显交互）
http <IP>            模拟浏览器：握手 → GET → 200 OK → 服务器挥手
show ip route / show arp / show mac     路由器 / 交换机视图
cls / help / Ctrl+C（中断正在运行的命令）
```

每个设备终端一次运行一个命令。运行中可按 Ctrl+C 中断，随后可输入新命令。Telnet 连接建立后输入的内容会发送给服务器。设备关机时会中断该终端上的命令。

Telnet 和 HTTP 会立即显示本机路由错误，或在收到路由器的 ICMP 错误时显示原因和重试状态。

### 可视化观察
- **数据包飞行动画**：按协议配色（黄=ARP、青=ICMP、绿=SYN、蓝=数据、橙=FIN、红=ICMP 错误/RST），广播可见泛洪
- **抓包面板**（类 Wireshark）：按链路捕获 + ARP/ICMP/TCP 过滤，点击报文**逐层解码**（以太网帧 → IP → TCP/ICMP/ARP 字段级展开，展示封装概念）
- **暂停 + 单步 + 0.1×~10× 倍速**：打开页面后自动运行。点击 ⏸ 暂停，再用 ⏭ 逐帧演示三次握手等过程
- **实时表**：交换机 MAC 地址表、设备 ARP 缓存、TCP 连接表。MAC 与 ARP 表项按仿真时间过期
- **事件日志**：内核级转发/丢包/重传记录

### 预置实验（工具栏【实验】）

**第二单元 · 两课时实验**（配套下文的《实验手册》）：
1. 课时 1 · 实验一 查看与配置 IP 地址
2. 课时 1 · 实验二 ping 连通测试与 ARP
3. 课时 1 · 实验三 默认网关与 tracert 路径追踪
4. 课时 2 · 实验四 netstat 与 TCP 三次握手
5. 课时 2 · 实验五 综合组网：校园直播网络（空画布，学生自己搭）

**基础练习**：
1. **IP 配置与直连通** —— 配 IP 互 ping，观察 ARP 先行
2. **跨网段通信与静态路由** —— 补齐双端路由，tracert 看两跳
3. **ARP 解析与交换机 MAC 学习** —— 广播泛洪 → 学习 → 定向转发
4. **TCP 三次握手与四次挥手** —— telnet/http + netstat + 单步慢放 + TIME_WAIT
5. **网络故障排查** —— 预埋错误掩码 + 断链，命令行定位修复（参考答案仅教师模式可见）

每个实验带双语任务书与**自动验收**按钮。一轮验证完成后才可再次点击，切换实验会取消正在运行的验证。

### 其他
- 中 / EN 一键切换，覆盖界面、实验指导、终端和事件日志
- 拓扑导出 / 导入 JSON，校验失败时保留当前画布和仿真状态，兼容已有版本 1 导出文件
- 导入、加载实验或清空前会确认是否替换当前拓扑。确认后终端关闭，仿真时间、抓包和日志清空。通过工具栏的 **恢复上一拓扑** 可以找回上一份拓扑配置，含设备、链路、IP 和路由
- 已有备份时，替换尚未修改的实验初始拓扑会保留原备份，方便连续切换实验后找回自建拓扑
- 拓扑及 IP、静态路由、服务开关、电源、链路参数修改后约 0.8 秒自动保存到当前浏览器
- 接口和静态路由的掩码可在属性面板选择 `/0` 至 `/32`，静态路由的 `/0` 标为默认路由
- 静态路由的下一跳可通过其他静态路由解析到直连出口。下一跳无法解析时，路由表会标明原因
- 同一二层网络中的重复 IP 或 MAC 会给出提示。导入含冲突的拓扑时可以取消，也可以确认继续以开展排障实验

## 上机测试

在工具栏点击 **上机测试**，或打开 `index.html?exam=1`。点击 **开始测试** 后按实际时间倒计时 30 分钟。测试页显示任务目标，由学生自行选择命令。

1. 查明 PC1 的 IPv4 地址。
2. 为 PC2 分配一个有效、未被占用的 IPv4 主机地址。
3. 让两台 PC 位于同一 /24 网段并验证连通性。
4. 判断从 PC1 或 PC2 到 PC3 的跳数。点击 **验证** 检查是否有成功到达 PC3 的追踪记录。通过后填写跳数，再点击 **下一题**。跳数正确才可得分，答题中只提示已记录。
5. 比较同一台 PC 到同一服务新增 TCP 连接前后的连接表，填写原有连接和新增连接的本地端口，以及新增连接的状态。评分核对两次实际观测与三个答案。

每步 1 分。手动提交或到时交卷后，点击 **评分** 显示总分，并可下载包含时间、命令、配置和结果的 JSON 记录。刷新原标签页可继续当前测试，测试拓扑和普通练习存档分开保存。

使用应用服务时，学生先用本校云谷账号登录。交卷后，后台以云谷账号 ID 归档成绩和操作记录。页面显示「操作记录已归档」后，老师可按姓名或账号 ID 查阅。提交失败时可在原标签页重试。匿名本地测试的记录保存在浏览器内，可下载 JSON 留存。

### AI Center 登录与教师查阅

- 使用 Node 22 安装锁定依赖（`npm ci`），以 `npm run build` 检查生产入口。
- 开通当前应用数据库，让平台提供 `DATABASE_URL` 和专属 `DATABASE_SCHEMA`。用同一套数据库配置执行一次 `npm run db:migrate` 创建记录表，再启动应用。部署构建阶段无需连接数据库。
- 复制 `.env.example` 为本地私有的 `.env.exam.local`。将 `YUNGU_HOST_SCHOOL_ID` 和唯一的 `EXAM_TEACHER_USER_ID` 配置为经 AI Center 核实的学校 ID 和授权教师账号 ID。正式运行时通过平台运行配置设置这两个值，并将 `APP_ORIGIN` 配置成当前应用的 HTTPS 地址。
- 本地用 `npm run dev` 启动。实测云谷登录时，使用 `aicenter app dev --https --target-port 8080` 的受信 HTTPS 域名，并使后端的 `APP_ORIGIN` 与浏览器访问地址一致。正式服务使用 `npm start`。
- 教师端入口为 `/teacher.html`。授权教师也可以在考试页面点击 **查看学生提交**。上线验收时分别用一名学生与授权教师的账号核对提交、成绩和逐条操作，并确认其他账号无法查询教师接口。

归档保留由模拟器生成的评分和操作记录，供教师核实。同一次测试的重复提交不会覆盖已归档记录。

## 实验手册（学生用）

依据教材第二单元《直播网络我来建》编写，共两份，每份 A4 四页（一张纸双面）。内容以 HTML 为准，可以直接在浏览器里看，也可以打印。

| 手册 | 网页版 | PDF |
|---|---|---|
| 课时一 · 连入网络：IP 地址与通信路径 | `docs/实验手册-课时1-连入网络.html` | `docs/实验手册-课时1-连入网络.pdf` |
| 课时二 · 看见协议：连接、握手与组网 | `docs/实验手册-课时2-看见协议.html` | `docs/实验手册-课时2-看见协议.pdf` |

打印或导出 PDF：打开网页版，点右上角“打印 / 存为 PDF”。改完 HTML 后，运行 `bash docs/build-pdf.sh` 重新导出 PDF（需要本机装有 Chrome / Edge / Chromium）。两份手册共用 `docs/manual.css`。

与课本实验的对应关系：

| 课本实验 | 手册安排 | 说明 |
|---|---|---|
| 第 4 课 存储转发 / 分包游戏 | 课堂游戏，报文飞行动画可作对照 | 游戏按课本进行 |
| 第 5 课 `netstat -an` | 课时二 · 实验四 | 完整支持 |
| 第 5 课 编码解码游戏 | 不在模拟器范围 | 按课本在课堂进行 |
| 第 6 课 `ipconfig` 查 IP、改 IP | 课时一 · 实验一 | 非法地址、重复地址都能看到；“访问 IP 查询网站看公网 IP”需要真实联网的计算机 |
| 第 7 课 域名解析（DNS） | 未安排 | **模拟器没有域名和 DNS**，`ping` 只接受 IP；建议在真实联网的计算机上演示 |
| 第 8 课 `ipconfig` 看网关、`tracert` 数跳数 | 课时一 · 实验三 | 完整支持，目标用 IP 代替域名 |
| 第 9 课 抓包观察三次握手 | 课时二 · 实验四 | 完整支持，可暂停后单步逐帧观看 |
| 第 10 课 综合组网 | 课时二 · 实验五 | 虚拟组网、配置参数、ping 验收；实物接线和无线部分用真实设备 |

模拟器目前只支持 IPv4。课本第 6 课“查看本机 IPv6 地址”需要在真实计算机上完成。

## 教师模式（参考答案）

实验里的参考答案默认**不显示**：学生界面上没有入口，页面里也不渲染答案内容。

1. 在网址后面加上 `#teacher`（例如 `index.html#teacher`），回车。
2. 输入教师口令。通过后这台浏览器进入教师模式，实验面板里会出现默认折叠的“参考答案”。
3. 教师模式会在这台浏览器上保持。在公用电脑上用完，点工具栏的“教师模式”退出。

修改口令：改 `js/labs.js` 顶部的 `TEACHER_PASSCODE`，然后重新部署。

说明：这是纯静态网页，口令写在前端代码里。它挡的是正常使用时的学生，挡不住刻意去翻源码的人。

## 快速开始

**在线访问**：
👉 **https://fff10295.app.yungu.org/**

（代码更新后需要重新部署，见文末「云端部署」）

**方式一（免安装）**：直接双击 `index.html`。

**方式二（本地服务器）**：
```bash
cd "Network Simulator"
python3 -m http.server 8000
# 浏览器打开 http://localhost:8000
```

**方式三（云端部署）**：整个目录上传任意静态托管（Nginx / Apache / 对象存储静态网站 / 云开发静态托管等）即可，全部为相对路径引用，支持子目录部署。

> 提示：实验室电脑建议 Chrome / Edge 最新版。同一浏览器自动保留上次拓扑。

## 目录结构

```
index.html          页面骨架
css/style.css       全部样式
js/
  i18n.js           中英词典与切换
  engine.js         离散事件仿真内核（时钟/事件队列/事件总线）
  protocols.js      ARP / IPv4 / ICMP / TCP 协议栈与链路传输
  devices.js        设备模型、世界注册表、拓扑序列化
  commands.js       终端命令（仿 Windows 双语输出）
  terminal.js       终端组件
  canvas.js         SVG 拓扑画布与报文动画
  inspector.js      右侧属性/配置面板
  sniffer.js        抓包面板（列表 + 逐层解码）
  labs.js           预置实验
  app.js            启动装配
tests/run.js        引擎自动化测试（Node，无 DOM）
tests/browser.py    可选浏览器回归检查（Python Playwright）
docs/
  实验手册-课时1-连入网络.html / .pdf   课时一实验手册
  实验手册-课时2-看见协议.html / .pdf   课时二实验手册
  manual.css        手册共用样式
  build-pdf.sh      由 HTML 导出 PDF（需 Chrome / Edge / Chromium）
```

## 自动化测试

```bash
node tests/run.js
```
覆盖：同网段 ping（ARP 先行）、关机超时、跨路由器（缺路由不可达 / 单边路由回程丢 / 双向通 + TTL 递减）、TTL=1 超时（tracert 原理）、TCP 握手三次序 / 挥手 / TIME_WAIT / RST 拒绝、错误掩码、断链恢复、交换机泛洪与学习。

回归检查还覆盖本机与回环通信、主机静态路由的保存恢复、最长前缀匹配、各跳抓包 TTL、导入失败保护、TCP 握手 ACK / 数据 / HTTP 响应 / 关闭 ACK 丢失、重复报文及同时关闭。丢包用确定性故障注入复现。

终端回归覆盖 `route add` 缺参数、TCP 的 ICMP 错误匹配与重试恢复，以及中断探测和 HTTP 请求。

浏览器检查使用独立临时浏览器会话，验证抓包显示与过滤、逐层解码、自动保存、导入文本安全、设备删除和实际终端操作。测试环境需安装 Python Playwright 和 Chromium。

```bash
python3 -m pip install playwright
python3 -m playwright install chromium
python3 tests/browser.py
```

也可通过 `--browser-executable` 指定已安装的 Chrome/Chromium。macOS 示例命令如下。

```bash
python3 tests/browser.py --browser-executable "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
```

账号考试回归使用隔离的 PostgreSQL 测试库和虚构的云谷身份。设置 `EXAM_TEST_DATABASE_URL` 后运行 `node --test tests/managed-exam.mjs`。同时设置 `EXAM_TEST_CHROME` 为本机 Chrome 可执行文件路径，可一并验证浏览器交卷和教师查阅。

## 教学建议

- 演示三次握手：⏸ 暂停 → 输入 `telnet …` → 连按 ⏭ 单步，配合抓包面板逐层讲解
- 演示 ARP：把抓包点设在交换机某链路，观察广播泛洪与单播应答路径差异
- 排障教学：复制实验 5 拓扑，自行断链 / 改错掩码 / 删路由后让学生排查
- 丢包实验：链路设 30% 丢包，观察 ping 间歇超时与 TCP 重传（事件日志可见）

## 云端部署

AI Center 上的账号考试与教师查阅使用 Node 应用服务和 PostgreSQL，运行配置见「AI Center 登录与教师查阅」。普通练习可单独部署 `index.html`、`css/`、`js/` 和 `docs/` 到静态托管。实验手册在 `docs/` 下，随站点一起部署。

**代码更新后要重新部署，线上才会是最新版本。**

### 此前用过的腾讯云 CloudBase

之前的线上地址 `network-simulator-shangyin-6gbcyt4s16c1d1ea.webapps.tcloudbase.com` 部署在腾讯云 CloudBase 静态托管（上海地域 `shangyin-6gbcyt4s16c1d1ea`，应用服务名 `network-simulator`，独立子域名）。往那里重新部署的方法（本地目录直传，跳过安装与构建）：

- MCP：`manageApps(action="deployApp", serviceName="network-simulator", framework="static", installCmd="", buildCmd="", buildPath=".", ignore=["**/.git/**", ".zcode/**", "tests/**"])`
- 或使用 `tcb` CLI：`tcb hosting deploy -e shangyin-6gbcyt4s16c1d1ea`

部署后约 1~2 分钟 CDN 生效；验证时可加随机查询串（如 `?v=时间戳`）绕过缓存。
