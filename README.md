# 本台今晚不播世界末日 · 测试版项目

> 纯静态 HTML / CSS / ES Modules；没有后端、没有运行时 npm 依赖、没有构建步骤。
>
> 当前目录同时保留两个独立入口：
>
> - **V0.3《盖个章》**：论坛连续阅读测试篇（新增，独立入口）
> - **V0.2《来都来了》**：安科演出测试篇（原入口，保留）

## 两个入口

| 版本 | 本地地址 | 说明 |
|---|---|---|
| **V0.3《盖个章》** | <http://127.0.0.1:8080/v03.html> | 连续阅读，5 次必投骰（D2=10 时追加 D2E），2 次玩家选择，12 种素材，8 种末场结局 |
| V0.3 内部测试模式 | <http://127.0.0.1:8080/v03.html?test=1> | 可指定六个骰点，使用独立存档 |
| V0.2《来都来了》 | <http://127.0.0.1:8080/> | 原入口，保留原有玩法、数据与测试 |
| V0.2 测试模式 | <http://127.0.0.1:8080/?test=1> | 可指定三颗骰点 |

**线上试玩（GitHub Pages）**

- V0.3：<https://thisisnowaffle.github.io/no-apocalypse-tonight/v03.html>
- V0.3 内部测试：<https://thisisnowaffle.github.io/no-apocalypse-tonight/v03.html?test=1>
- V0.2：<https://thisisnowaffle.github.io/no-apocalypse-tonight/>

V0.2 根入口保留；V0.3 作为独立页面追加，没有用 V0.3 覆盖 `index.html`。

---

## V0.3《盖个章》

测试意图：临时工只差一份实习证明就能离开电视台，却撞上台长把自己的职务抵押出去的交接日。

![V0.3 桌面端开场](docs/screenshots-v03/desktop-start.png)

### 这一版有什么

- 取消逐句点击：开局自动展示 O00 全文，直到 D1 骰表；之后每次投骰/选择都会自动追加完整节点，直到下一个必须决策的位置。
- 一局固定 5 次骰：`D1 1D100` 情绪 → `D2 1D10` 负责人 → `D3 1D6` 路线事件 → `D4 1D6` 素材 → `D5 1D100` 最终变化；`D2=10` 时中场追加 `D2E 1D2`。
- 两次实际玩家选择：C1 跟随前台长（P）或留台找素材（Q）；C2 播出素材（F-A）或直接播实习证明新闻（F-B）。
- 3 种情绪（Mild / Angry / Desperate）、4 种负责人（甲方 / 临时工 / 椅子 / 观众）、2 条路线、12 种素材、8 种末场结局。
- 条件插入严格按稿件：D2=10 只进入 D2E；H3 的楼主发言只在 D2E=1 出现；F 末场按 boss 和 material 插入；F-A 只有 FA2/FA4 插入素材来电、FA3 插入素材残留；F-B 保留素材并显示未播出的后续。
- 本局记录区展示状态标签（mood / boss / material / proof 等），不把这些标签混进剧情旁白。
- 骰表投前公开，投后命中行高亮；刷新、重开和历史回看不会改变已投结果。
- 本局完整剧情、骰点、选择和事实可复制或导出为文本。
- 可选的自动投骰模式：默认关闭，只自动投骰，不自动替玩家选择行动。
- 手机 390×844 触摸阅读；没有需要横向拖动的长内容。

### 内置测试模式

打开 `v03.html?test=1`。顶部出现“开发测试”标记和六个下拉框：

| 字段 | 骰子 | 作用 |
|---|---|---|
| D1 | 1D100 | 临时工的情绪 |
| D2 | 1D10 | 新负责人 |
| D2E | 1D2 | 仅 D2=10 时使用 |
| D3 | 1D6 | 路线事件 |
| D4 | 1D6 | 事件余波 / 素材 |
| D5 | 1D100 | 最终现实变化 |

也可以直接通过 URL 预置骰点（仅首次进入、且该浏览器还没有测试存档时生效）：

```text
/v03.html?test=1&d1=1&d2=1&d3=1&d4=1&d5=6
```

例子：`d1=1&d2=1&d3=1&d4=1&d5=6`，C1 选择 P，C2 选择 F-A，会到达 P1-a / FA2《关于今晚的电话》，proof 为 `Issued`。

测试模式语义：

- 六个骰点都可预置；只影响尚未投出的骰子，投出后下拉框锁定。
- 测试存档与正常存档完全隔离；测试模式也不会污染正常模式。
- “新开一局”会清空本局，但保留当前测试预置骰点。
- 退出测试链接回到 `/v03.html` 正常阅读。
- 自动投骰开关保存在本地；刷新后不会自动投出恢复出的待投骰，避免刷新页面时悄悄消耗一次判定。

### 运行与测试

```powershell
cd D:\code\no-apocalypse-tonight
npm start
```

```powershell
npm test                  # V0.2 + V0.3 的全部 Node 测试
npm run v03:story:check   # V0.3 数据与 docs/V0.3-source.md 一致性
npm run v03:story:build   # 从 V0.3 原稿重新生成 src/story/v0.3.data.js
npm run v03:test:browser  # V0.3 真实浏览器检查
```

要修改 V0.3 正文时，先改 [docs/V0.3-source.md](docs/V0.3-source.md)，再运行 `npm run v03:story:build`；不要只手改生成后的 `src/story/v0.3.data.js`。

### V0.3 文档

- [docs/V0.3-source.md](docs/V0.3-source.md) — 唯一权威剧本与规则文档
- [docs/V0.3-REPORT.md](docs/V0.3-REPORT.md) — 分支检查、架构、测试结果与未验证项
- [docs/V0.3-SCRIPT-ISSUES.md](docs/V0.3-SCRIPT-ISSUES.md) — 发现但未擅自修改的剧本问题 / 实现解释
- [HANDOFF-V0.3.md](HANDOFF-V0.3.md) — 本轮交接说明

---

## V0.2《来都来了》

V0.2 是原有的安科演出测试版：4 新闻 / 8 次级事件 / 16 张第三骰表 / 32 个暂停片段；每局固定 3 次不可绕过的投骰（1D100 → 1D6 → 1D6）；逐条点击阅读；暂停页展示本局轨迹与末尾事实。

![V0.2 桌面端开场](docs/screenshots/desktop-start.png)

### 运行

```text
http://127.0.0.1:8080/
http://127.0.0.1:8080/?test=1
```

V0.2 测试模式地址可预置三颗骰：

```text
/?test=1&d100=96&d6a=4&d6b=6
```

其中 `d6a` 是次骰、`d6b` 是末骰。V0.2 的玩法、存档、数据和测试保持原样；V0.3 复用并保留了其中的 `dice.js`、`save.js`、解析器角色表与基础 DOM 工具，但没有改动 V0.2 的世界状态与调度逻辑。文档只补充了 V0.3 的入口与说明。

V0.2 文档：

- [docs/V0.2-source.md](docs/V0.2-source.md)
- [docs/TEST_REPORT.md](docs/TEST_REPORT.md)
- [docs/SCRIPT_ISSUES.md](docs/SCRIPT_ISSUES.md)
- [docs/AUTHORING.md](docs/AUTHORING.md)

---

## 本地运行

需要 Node.js 20 或更高版本。游戏本身没有任何运行时 npm 依赖。

```powershell
cd D:\code\no-apocalypse-tonight
npm start
```

默认监听 `127.0.0.1:8080`，可用环境变量 `PORT` / `HOST` 改变。也可以使用任意静态服务器：

```powershell
python -m http.server 8080
```

**不要直接双击 `index.html` 或 `v03.html`**。它们使用原生 ES Modules，浏览器通常不允许 `file://` 页面加载模块；通过本地 HTTP 服务打开即可。

## 自动测试

```powershell
npm test
```

当前共 54 项通过：

- V0.2：24 项（原稿一致、32 条路线、存档、解析等）
- V0.3：30 项（源文逐行覆盖、13 张骰表 34 行区间、12 素材 × 8 结局、1152 条全组合路线、连续追加、刷新重投、存档校验等）

```powershell
npm run story:check
npm run v03:story:check
```

## 真实浏览器测试

需要先安装 `playwright-core`（不会下载浏览器，使用本机 Chrome / Edge）：

```powershell
npm install
npm run test:browser
npm run v03:test:browser
```

- `npm run test:browser`：V0.2 桌面、手机、测试模式、刷新、键盘；会重写 `docs/screenshots/`。
- `npm run v03:test:browser`：V0.3 正常模式、刷新、历史、记录、复制/下载、新开确认、八条代表性路线（覆盖全部结局与证明状态）、测试模式面板、自动投骰、手机 390×844；会重写 `docs/screenshots-v03/`。

找不到浏览器时：

```powershell
$env:CHROME_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
npm run v03:test:browser
```

## 项目结构

```text
no-apocalypse-tonight/
├─ index.html                 V0.2 入口（保留）
├─ v03.html                   V0.3 独立入口
├─ package.json
├─ src/
│  ├─ main.js                 V0.2 入口脚本
│  ├─ main-v03.js             V0.3 入口脚本
│  ├─ story/
│  │  ├─ index.js             剧本注册表；默认仍为 V0.2，可 getStory('v0.3')
│  │  ├─ v0.2.data.js
│  │  └─ v0.3.data.js         由 V0.3 原稿生成的纯数据
│  ├─ core/
│  │  ├─ dice.js              共用：Web Crypto 投骰与区间校验
│  │  ├─ save.js              共用：localStorage 信封与版本
│  │  ├─ scheduler.js         V0.2 调度
│  │  ├─ world.js             V0.2 世界状态与引擎
│  │  ├─ v03-validate.js      V0.3 剧本结构 / 可达性 / 骰表自检
│  │  └─ v03-world.js         V0.3 连续阅读引擎、状态校验、测试骰点
│  └─ ui/
│     ├─ parser.js            V0.2 解析器；V0.3 复用称号表
│     ├─ v03-parser.js        V0.3 连读解析器（对白/混合行/楼主/素材记录）
│     ├─ render.js            V0.2 渲染 + 共用 DOM 工具
│     ├─ v03-render.js        V0.3 帖子流、骰表、选择、结束页、记录区
│     ├─ v03-labels.js        V0.3 状态标签文案
│     ├─ v03-export.js        V0.3 本局文本导出
│     ├─ v03-app.js           V0.3 页面入口、事件、弹窗、滚动、自动投骰
│     ├─ style.css            V0.2 样式
│     └─ style-v03.css        V0.3 样式
├─ docs/
│  ├─ V0.2-source.md / V0.3-source.md
│  ├─ V0.2 的 TEST_REPORT / SCRIPT_ISSUES / AUTHORING
│  ├─ V0.3-REPORT.md / V0.3-SCRIPT-ISSUES.md
│  ├─ screenshots/            V0.2 浏览器测试截图
│  └─ screenshots-v03/        V0.3 浏览器测试截图
├─ tests/
│  ├─ browser-smoke.mjs       V0.2 浏览器检查
│  ├─ v03-browser-smoke.mjs   V0.3 浏览器检查
│  ├─ v03-helpers.mjs         V0.3 路线测试驱动
│  └─ *.test.mjs              Node 自动测试
└─ tools/
   ├─ import-v02.mjs          V0.2 原稿 → 数据
   ├─ import-v03.mjs          V0.3 原稿 → 数据
   └─ serve.mjs               零依赖本地服务器
```

## 存档与刷新

- V0.3 正常模式 key：`no-apocalypse-tonight:v0.3:normal:v1`
- V0.3 测试模式 key：`no-apocalypse-tonight:v0.3:test:v1`
- V0.2 仍使用原来的 `v0.2` 独立 key。
- 每次投骰/选择/重开后立即写入；刷新只恢复，不会重掷已投出的骰子，也不会重复追加正文。
- 存档加载时会从头重放 feed 中的骰点与选择，再与当前 state 比较；坏档会被丢弃并开始新局。
- 自动投骰开关另有独立 UI key，不属于本局状态。

## 已知边界

- 本轮未进行 3 位目标读者的真人试玩，也未测阅读时长；只做了自动化与真实浏览器验证。
- 浏览器实测使用本机 Chrome；没有 Firefox / Safari 实测，也没有真机验证。
- 手机端只在 Chromium 390×844 触摸仿真视口完整打过一局。
- 没有做完整读屏器、对比度或键盘无障碍审计；V0.3 不提供 Space/Enter/方向键推进，因为已经没有逐句推进。
- V0.3 已发布到 GitHub Pages 的独立入口；V0.2 根入口仍可在原地址游玩。
- 未做跨设备存档同步；存档只在当前浏览器 origin 的 localStorage 中。

完整测试结果、未验证项和剧本问题见：

- [docs/V0.3-REPORT.md](docs/V0.3-REPORT.md)
- [docs/V0.3-SCRIPT-ISSUES.md](docs/V0.3-SCRIPT-ISSUES.md)
