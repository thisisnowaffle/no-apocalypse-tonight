# HANDOFF — V0.2 交接与 V0.3 开工说明

> 交接时间：2026-12-16（Asia/Shanghai）  
> 当前基线：V0.2 安科演出测试版，测试篇《来都来了》  
> 本地目录：`D:\code\no-apocalypse-tonight`  
> 线上试玩：<https://thisisnowaffle.github.io/no-apocalypse-tonight/>  
> 线上测试模式：<https://thisisnowaffle.github.io/no-apocalypse-tonight/?test=1>  
> GitHub 仓库：<https://github.com/thisisnowaffle/no-apocalypse-tonight>

**本次交接只新增了本文件 `HANDOFF.md`，没有改动代码、剧情、数据、测试、截图或部署配置。**  
写入本文件时，本地项目比远程 `main` 和 `D:\code\no-apocalypse-tonight-v0.2.zip` 多出的唯一文件就是 `HANDOFF.md`；本文件尚未提交到 GitHub，也尚未包含进源码备份 zip。

---

## 0. 一分钟摘要

| 项目 | 状态 |
|---|---|
| 游戏形态 | 纯静态 HTML/CSS/ES Modules，无框架、无运行时 npm 依赖、无后端 |
| 剧本 | V0.2 原稿，测试篇《来都来了》；4 新闻 / 8 次级事件 / 16 张第三骰表 / 32 个暂停片段 |
| 强制流程 | 每局固定 3 次不可绕过的投骰：1D100（新闻）→ 1D6（次级事件）→ 1D6（后续片段） |
| 随机 | 正常模式使用 `crypto.getRandomValues` + 拒绝采样，没有 `Math.random` 兜底 |
| 存档 | `localStorage`；正常模式与测试模式分 key；每次行动后立即保存；刷新只恢复、不重掷 |
| 测试模式 | `?test=1`；三颗骰可指定；手投前的下拉修改有效；手投后不可改 |
| 自动测试 | `npm test`：24/24 通过（原稿一致性、区间、32 路线、存档、解析） |
| 真实浏览器检查 | `npm run test:browser`：通过（桌面、手机 390×844、刷新、回看、测试模式） |
| 本地 Git | **没有 `.git`，也没有 remote** |
| 远端 HEAD | `0a00877ca0f73a5bb5774057b8daf44b766a8a02`，39 个文件，Pages 已开启并构建完成 |
| V0.2 源码备份 | `D:\code\no-apocalypse-tonight-v0.2.zip`（2,331,090 字节，SHA-256 `F2D6B041…F47C66`，39 个文件） |

---

## 1. 当前项目结构与技术架构

### 1.1 目录结构

```text
no-apocalypse-tonight/
├─ index.html                入口；只挂载 #app，加载 src/main.js 与样式
├─ package.json              npm 脚本与 devDependency（playwright-core）
├─ package-lock.json
├─ .gitignore                忽略 node_modules/、tests/_*、日志等
├─ README.md                 运行/测试/扩展说明
├─ HANDOFF.md                本文件（V0.2 交接时新增，尚未进远端）
├─ src/
│  ├─ main.js                仅调用 startApp()
│  ├─ story/
│  │  ├─ index.js            剧本注册表（当前只注册 v0.2）
│  │  └─ v0.2.data.js        从原稿生成的纯数据（约 42 KB）
│  ├─ core/
│  │  ├─ dice.js             Web Crypto 投骰、区间查表、区间校验
│  │  ├─ scheduler.js        阶段描述、推进目标、已发生轨迹（纯函数）
│  │  ├─ world.js            状态、纯状态转移、状态校验、Game 引擎
│  │  └─ save.js             localStorage 存档信封与读写
│  └─ ui/
│     ├─ parser.js           正文行 → 场景/叙述/对白/记录/表单/字幕
│     ├─ render.js           全部 DOM 结构生成
│     ├─ app.js              启动、事件、弹窗、测试面板、滚动、提示
│     └─ style.css           原创电视直播/论坛安科/分镜视觉，响应式
├─ docs/
│  ├─ V0.2-source.md         唯一剧本原稿（1137 行）
│  ├─ AUTHORING.md           新事件/分支/剧本的结构与写法
│  ├─ SCRIPT_ISSUES.md       原稿检查与待确认文案问题
│  ├─ TEST_REPORT.md         测试结果与 32 条路线矩阵
│  └─ screenshots/           浏览器测试生成的 PNG（11 张）
├─ tests/
│  ├─ story.test.mjs         原稿一致性与结构（7 项）
│  ├─ routes.test.mjs        32 线路、边界骰点、强制投骰（6 项）
│  ├─ engine.test.mjs        随机、刷新、存档、回滚（8 项）
│  ├─ parser.test.mjs        正文分类与原样保留（3 项）
│  ├─ helpers.mjs            测试用游戏驱动与内存存档
│  └─ browser-smoke.mjs      Playwright Core + 本机 Chrome/Edge 交互测试
└─ tools/
   ├─ import-v02.mjs         V0.2 原稿 → v0.2.data.js + 生成自检
   └─ serve.mjs              零依赖本地 HTTP 服务器
```

`node_modules/` 只存在于本机（Playwright Core 测试用），不进备份 zip，也不在 GitHub 仓库里。

### 1.2 架构分层与数据流

这是一个没有构建步骤的静态站点。运行时只有浏览器：

```text
index.html
  └─ src/main.js
       └─ src/ui/app.js: startApp()
            ├─ src/story/index.js: defaultStory (v0.2)
            ├─ src/core/world.js: createGame()
            │    ├─ src/core/save.js: localStorage
            │    ├─ src/core/dice.js: crypto.getRandomValues
            │    ├─ src/core/scheduler.js: describePhase / getAdvanceTarget / getJourney
            │    └─ src/ui/parser.js: parseProse()
            ├─ src/ui/render.js: 纯 DOM 渲染函数
            └─ src/ui/style.css
```

- **剧本数据**：静态 JS 对象，见 `src/story/v0.2.data.js`。
- **事件调度**：`src/core/scheduler.js`，只读状态，不算随机数、不改存档。它把“阶段 + 已确定路线”映射成当前正文 / 骰表 / 选项 / 暂停页描述。
- **世界状态**：`src/core/world.js`，保存骰点、路线 ID、历史节拍、事实记录；`createGame()` 把纯状态函数、随机源和存档接到一起。
- **随机与存档**：分别在 `dice.js` 和 `save.js`；UI 不直接调用 `localStorage` 或 `crypto`。
- **界面渲染**：`render.js` 不做业务判断；`app.js` 处理事件与弹窗。正文用 `textContent`/文本节点生成，不用字符串拼 HTML。
- **剧本数据隔离**：剧情节点不写进 `app.js` 或 `world.js`；`v0.2.data.js` 只含数据。后续新增事件应改数据，不改引擎。

本地访问必须经由 HTTP 服务（原生 ES Modules 不能用 `file://` 直接加载）。生产环境是 GitHub Pages 静态托管，不需要运行 `tools/serve.mjs`。

### 1.3 外部依赖与浏览器要求

- **运行时依赖**：无。
- **开发依赖**：`playwright-core ^1.66.0`，仅 `npm run test:browser` 使用。
- **浏览器能力**：ES Modules、`crypto.getRandomValues`、`structuredClone`、原生 `<dialog>`、CSS `:has()`。定位为现代浏览器，不提供旧浏览器降级。
- **测试环境**：本机验证过 Node v26.13.1、Chrome 158.0.8127.108；`package.json` 声明 Node `>=20`。

---

## 2. 剧本数据和事件引擎

### 2.1 原稿与数据生成

- 唯一剧本依据：`docs/V0.2-source.md`（由提供的 V0.2 文档完整取回，1137 行）。
- 生成器：`tools/import-v02.mjs`。它按固定 Markdown 结构解析原稿：
  - `## A　新闻标题`
  - `### A-D2　……（1D6）`
  - `### A1　事件标题`
  - `#### A1-P　方向文字`
  - `【掷 1D6：……】`
  - `| 1～3 | A1-P1：行标签 |`
  - `**A1-P1《片段标题》**`
  - `记录：[…]。`
- 输出：`src/story/v0.2.data.js`。正文以多行字符串保存在 `prose` / `lead` / `body` 字段里；表格行保存 `{min, max, ref, label}`。
- 数据里的 `meta.sourceHash` 是原稿**按 LF 归一化后**的 SHA-256：`d431d80c316b8292fc1f1bd6c8acf73a2deb84733533b19f679704d996d2b600`。
  - 当前 `docs/V0.2-source.md` 是 CRLF 文件，原始字节哈希是 `22F74E68279A5A2B41DA1EAC1858DBA9546A96F0238C4D701E128E9580917888`。
  - 两个值不是错误；但 `docs/SCRIPT_ISSUES.md` 只标了“SHA-256”而没有注明“归一化”，后续修改文档时可顺手澄清。
- 修改原稿后运行 `npm run story:build` 重新生成数据；`npm run story:check` 和 `npm test` 会防止数据与原稿脱节。**不要只手改生成后的正文。**
- V0.2 校验出的结构：4 个新闻、8 个次级事件、16 个选项/第三骰表、32 个片段；首骰 1–100 四段完整覆盖；所有 D6 表 1–6 完整覆盖；32 个片段末尾各有一条记录。

### 2.2 数据模型（V0.2）

顶层对象（`src/story/v0.2.data.js`）：

```text
{
  id, meta,
  prologue: { id: 'O00', title, prose },
  firstRoll: { id: 'D01', title, die: 100, table: [...] },
  news: [
    {
      id: 'A', title, lead,
      secondRoll: { id: 'A-D2', title, die: 6, table: [...] },
      events: [
        {
          id: 'A1', title, lead,
          choicePrompt: '玩家选择：',
          options: [
            {
              id: 'A1-P', label, lead,
              thirdRoll: { cue, die: 6, table: [...] },
              outcomes: [
                { id: 'A1-P1', title, body }   // body 以「记录：[…]。」收尾
              ]
            }
          ]
        }
      ]
    }
  ]
}
```

硬约束：

- `firstRoll.table[].ref` → 新闻 ID（A–D）。
- `news[].secondRoll.table[].ref` → 该新闻的事件 ID（如 A1/A2）。
- `event.options[].thirdRoll.table[].ref` → **本选项**的片段 ID；不能跳到另一个方向的片段。
- 选项的两个方向各自是独立正文与独立骰表；32 个片段不是“数值不同的通用段落”。
- 标题、称号、对白、动作、记录、选项文字和骰表标签都按原稿保留；原稿中的 C/D 名称差异也原样保留（见 `SCRIPT_ISSUES.md`）。
- 没有好感、成功率、善恶、稳定度、评分等数值。状态只累计实际骰点、路线、已读节拍与事实。

### 2.3 正文解析（`src/ui/parser.js`）

`parseProse(text)` 把每个非空行解析成一个节拍，所有节拍都保留原始 `raw`：

| 行形态 | `type` | 处理 |
|---|---|---|
| 整行 `【…】` | `scene` | 场景/动作/骰表提示，原样显示 |
| `记录：[…]。` | `record` | 同时写入本局 `facts` |
| 以 `字幕：` 开头 | `caption` | 电视字幕样式 |
| `失物名称：`、`失主：`、`失物：`、`遗失地点：`、`登记类型：`、`标签：`、`工作经验：`、`期望职位：` | `form` | 表单/单据行 |
| 整行 `“…”` | `dialogue` | 无说话人的对白 |
| `称号：“…”`、`称号（动作）：“…”`、`称号＋动作：“…”` | `dialogue` | 拆分显示称号与动作小字 |
| 其他 | `narration` | 普通叙述 |

- `ROLE_NAMES` 集中在 `parser.js`；新称号必须加入这里，否则会按“动作 + 无主对白”显示。
- 未知的 `某某：“…”` 不会擅自获得角色名；例如原稿中的“门外有个人拿着一份报纸进来：…”会被处理为动作 + 无主对白。
- `FORM_PREFIX` 若增加新的表单标签，需要同步加进这里。
- `raw` 用于原样展示与一致性测试；界面排版再根据称号、动作等字段拆分。不要为了排版改写 `raw`。

### 2.4 阶段与调度（`src/core/scheduler.js`）

`PHASE` 定义并固定顺序：

```text
prologue → firstRoll → newsLead → secondRoll → eventLead
→ choice → optionLead → thirdRoll → fragment → paused
```

对应：

| 阶段 | 展示 | 说明 |
|---|---|---|
| `prologue` | O00 正文 | 逐条点击；读完进入首骰表 |
| `firstRoll` | D01 骰表（1D100） | 投骰后高亮行；点继续进入所选新闻 |
| `newsLead` | 所选新闻的 `lead` | 逐条点击；读完进入第二骰表 |
| `secondRoll` | 该新闻的 D2 骰表（1D6） | 投骰后高亮行；点继续进入所选事件 |
| `eventLead` | 所选事件的 `lead` | 逐条点击；读完进入 `choice` |
| `choice` | 两个方向按钮 | 不能用“继续”跳过，必须选一个 |
| `optionLead` | 所选方向的 `lead` | 逐条点击；读完进入第三骰表 |
| `thirdRoll` | 该选项的 D6 骰表 | 投骰后进入片段 |
| `fragment` | 所选结果 `body` | 最后一条 `记录：[…]。` 揭示后写入事实 |
| `paused` | 暂停页 | 只展示已发生轨迹、末尾事实、回看/新开一局 |

关键 API：

- `describePhase(story, state)`：当前阶段、正文节拍、骰表、选项、暂停描述。
- `getAdvanceTarget(story, state)`：下一次“继续”是 `reveal` 还是 `enter` 下一阶段；未投骰 / 选择阶段返回 `null`。
- `getJourney(story, state)`：已确定的四段轨迹（新闻 → 次级事件 → 选择 → 后续事件）。
- `resolveRoute(story, route)`：按路线 ID 取数据节点。
- `ROLL_INDEX` / `PHASE` 等常量在文件顶部。

### 2.5 世界状态与引擎（`src/core/world.js`）

状态字段（`STATE_SCHEMA = 1`）：

```text
schema, storyId, mode ('normal' | 'test'),
phase, reveal,
route: { newsId, eventId, optionId, outcomeId },
rolls: [d100 | null, d6 | null, d6 | null],
facts: [string],              // 已揭示的「记录：[…]。」原文
history: [                    // 已显示节拍、已投骰、选择
  { kind: 'beat', beat }, { kind: 'roll', … }, { kind: 'choice', … }
],
testDice: [number|null, number|null, number|null],
createdAt, updatedAt
```

主要纯函数（都有测试）：

- `initialState(story, mode)`：进入 `prologue`，默认翻开第一条正文。
- `applyAdvance(story, state)`：同一阶段翻出下一条；读完自动进入下一阶段，但投骰前/选择前的闸门由 `getAdvanceTarget` 阻断。
- `applyRoll(story, state, value)`：只接受合法值；已投位置不可覆盖；写入路线与历史。
- `applyChoice(story, state, optionId)`：只允许当前事件数据里的选项（V0.2 为两个方向）；写入历史并进入 `optionLead`。
- `applyRestart(story, state)`：新一局；测试模式保留 `testDice` 预设，正常模式清空。
- `applySetTestDie(state, index, value)`：仅测试模式、仅未投位置、仅合法范围。
- `isValidState(story, state, expectedMode)`：加载存档时检查字段、阶段、路线引用、骰点/区间一致性、事实与历史一致等；失败会安全地开始新局。
- `createGame({ story, mode, storage, rng, now, fresh, testDice })`：封装上面的操作和存档。项目里真正传给浏览器的选项是 `mode`、`storage`、`testDice` 和 `rng`；`fresh` 主要给测试代码使用。

另：`createGame()` 启动时会调用 `validateStoryTables(story)` 校验全部骰表的区间覆盖；手改数据后如果区间不完整会直接初始化失败，而不是带病进入游戏。

UI 只通过 `createGame` 的 `advance / roll / choose / restart / setTestDie` 改变状态。**没有**通过 UI 直接跳阶段或重掷的路径。

### 2.6 内容扩展要点

- 新事件/分支：先在 `docs/V0.2-source.md` 按导入器格式写，再 `npm run story:build`。若不想用该格式，可直接按 2.2 的结构写 JS 数据。
- 新剧本：新建数据模块，在 `src/story/index.js` 注册并指定默认；见 `docs/AUTHORING.md`。
- **当前只有一集**；应用没有选集页或多集串联机制。V0.3 若要做“下一集”，状态机、路由和页面入口需要新增设计，不能只加一个数据文件。
- V0.2 测试中的 4/8/16/32 数量断言、新闻/事件/选项标签都针对这一版；增加内容时要新增对应断言，而不是放松已有断言。

---

## 3. 骰子系统、存档系统与界面实现

### 3.1 骰子系统（`src/core/dice.js`）

- `createCryptoRng()` 使用 `crypto.getRandomValues(Uint32Array(1))`，通过拒绝采样避免取模偏差。
- 找不到 `crypto.getRandomValues` 时直接抛错，不回退到非加密随机。
- `rollDie(sides, rng)` 可注入测试随机源；`findRange(table, value)` 查找命中行；`validateTable(table, sides)` 检查无重叠、无遗漏、无越界。
- 正常模式每次 `roll()` 才产生一颗新骰；`state.rolls[index]` 已存在时拒绝重投。
- 测试模式：若 `state.testDice[index]` 有合法指定值就使用该值，否则走同一 Web Crypto 随机源。指定值只影响尚未投出的那颗骰；已投位置不可修改。
- 没有预设骰点、没有“戏剧效果骰点”、没有重试同一骰的 UI 或状态入口。

### 3.2 存档系统（`src/core/save.js`）

- Key：
  - 正常：`no-apocalypse-tonight:v0.2:normal:v1`
  - 测试：`no-apocalypse-tonight:v0.2:test:v1`
- 信封：`{ format: 1, savedAt: ISOString, state }`；`SAVE_FORMAT = 1`。
- 每次成功行动（继续、投骰、选择、重开、测试骰点修改）立即 `save()`。
- 启动时：按模式读 key → 解析信封 → `isValidState` 校验；失败/坏档会开始新局并显示提示，不会带着半截状态继续。
- 存储异常不会让界面崩溃：存储不可用会显示“刷新后无法保留进度”的提示；写入失败会体现在 `game.persistence`。
- 刷新只读取已确定值，不会重新执行 `roll`，所以骰点不会改变，正常模式也不能通过刷新再投。
- 测试模式是独立 key；正常模式不会读取测试存档，测试模式也不会污染正常模式。
- 已知边界：两个标签页共享同一个 key，最后写入者生效；没有跨标签锁。

### 3.3 界面实现（`src/ui/app.js`、`render.js`、`parser.js`、`style.css`）

- 入口：`index.html` 只有一个 `#app` 和 module 脚本；`app.js: startApp()` 构建页眉、提示区、测试面板挂载点、主舞台、右侧记录栏和隐藏的 `aria-live` 状态区；弹窗在需要时挂到 `document.body`。
- URL 参数：
  - `?test=1` 进入独立测试模式。
  - 测试模式首次加载且没有测试存档时，可用 `?test=1&d100=96&d6a=4&d6b=6` 预置三颗骰；`d6a` 是次骰、`d6b` 是末骰。
  - **没有** `fresh=1` 清档参数；若测试存档已存在，URL 预置值不覆盖它。要换条件，使用侧栏/记录抽屉的“重新开始”或暂停页“新开一局”，再设置骰点。
  - 正常模式忽略所有测试参数。
- 渲染：
  - `render.js` 用 `el()` 创建 DOM，节拍用文本节点，不拼 HTML 字符串。`renderStory` 生成阶段卡片、骰表、选择按钮和暂停卡片。
  - 场景提示、旁白、角色对白、动作、记录、表单和字幕分别有独立样式与 `data-beat-type`。
  - 投骰前高亮隐藏，投骰后命中行 `is-hit`；投骰按钮消失，换成“继续”。
  - 选项文字原样使用；按钮点击后直接进入对应方向的正文。
  - 暂停页显示完整四段轨迹、末尾事实和分镜编号；不显示评分、结局评级、好感。
- 交互：
  - 正文区域点击任意非交互位置可推进一条；底部有“继续”按钮；键盘支持空格、回车、右方向键。
  - 弹窗使用原生 `<dialog>`，Esc 可关闭；历史弹窗只读，“本局记录”弹窗除“重新开始”外只读。
  - 右侧“本局记录”在桌面显示骰点条、已发生轨迹、事实和“重新开始”；手机隐藏右侧栏，改用页眉按钮打开同样内容的弹窗。
  - “重新开始”侧栏按钮出现确认弹窗；暂停页“新开一局”直接重开。
- 界面风格：电视直播控制室色条与 ON AIR、纸张阅读卡片、漫画/论坛式角色气泡；无外部字体、图片或第三方资源。
- 响应式：宽屏双栏（正文 + 记录栏），1080px 以下单栏并使用记录弹窗；手机按 390×844 触摸视口验证。
- 自动滚动：阶段切换滚到新卡片顶部，同阶段新节拍滚到最新一条；用户动效偏好下缩短动画。
- 页面顶部的“回看”在任何阶段可用；暂停页也有“回看本集”。
- 每次浏览器测试都会重写 `docs/screenshots/` 下 11 张 PNG；不想改截图时不要随意运行浏览器测试。

### 3.4 测试模式的操作语义

- 进入：`/?test=1` 或线上 `.../?test=1`。
- 三个下拉框：首骰 1D100（新闻）、次骰 1D6（次级事件）、末骰 1D6（后续事件）；留空为随机。
- 只有尚未投出的骰子可修改；投出后下拉禁用，状态显示“已投：N”。
- 暂停页“新开一局”会保留三颗骰的预设值，正常模式没有这些值。
- 正常模式不能设置测试骰点：引擎的 `setTestDie()` 在 `mode !== 'test'` 时直接返回 `false`。
- 测试模式与正常模式各自使用独立 localStorage key；退出测试链接返回当前路径，不带 query。

---

## 4. 本地运行、测试、构建与部署命令

### 4.1 本地运行

要求 Node.js 20+（本机为 v26.13.1）。在项目根目录：

```powershell
cd D:\code\no-apocalypse-tonight
npm start
# 打开 http://127.0.0.1:8080/
# 测试模式：http://127.0.0.1:8080/?test=1
```

- `tools/serve.mjs` 默认监听 `127.0.0.1:8080`；可用环境变量 `PORT` / `HOST` 改变。
- 运行游戏不需要 `npm install`。
- 备选：`python -m http.server 8080`。
- 不要直接双击 `index.html`（ES Modules 不能可靠地走 `file://`）。

### 4.2 自动测试

```powershell
npm test
```

- Node 内置测试运行器；不需要安装依赖。
- 当前：24 项全部通过；`tests/` 下 4 个 `.test.mjs` 文件。
- 包含 32 条路线全量、骰表覆盖、刷新不重投、正常/测试存档隔离、原稿逐字段一致等。

```powershell
npm run story:check   # 检查 v0.2.data.js 是否与 docs/V0.2-source.md 一致
npm run story:build   # 从原稿重新生成 v0.2.data.js
```

### 4.3 真实浏览器测试

```powershell
npm install            # 仅安装 playwright-core；不下载浏览器
npm run test:browser
```

- 需要本机 Chrome 或 Edge。自动按常见路径寻找；找不到时：

```powershell
$env:CHROME_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
npm run test:browser
```

- 脚本会自己起一个临时静态服务器，不占用 8080 端口。
- 覆盖：桌面正常模式（点击、空格、右方向键、刷新、历史、确认重开）、测试模式 URL 预置的 4 条分支（A1-P1、B2-Q2、C2-P2、D2-Q1）、测试面板指定 D/D2/D2-Q/D2-Q2、手机 390×844 触摸整局。
- **它会重写 `docs/screenshots/` 中的测试截图。**
- 它在测试模式 URL 中使用的 `d6a` / `d6b` 是次骰/末骰；正常模式不读取这些参数。

### 4.4 构建与部署

- **没有打包步骤**：源代码本身就是可部署的静态站点；`src/story/v0.2.data.js` 已签入。
- 当前线上：`https://thisisnowaffle.github.io/no-apocalypse-tonight/`
  - 仓库：`thisisnowaffle/no-apocalypse-tonight`（public）
  - 默认分支：`main`
  - GitHub Pages：branch build，source `main` / `/`，`build_type: legacy`
  - 页面地址：`https://thisisnowaffle.github.io/no-apocalypse-tonight/`
  - 测试模式：在页面地址后加 `?test=1`
- **仓库里没有部署脚本，也没有 GitHub Actions / workflow。** V0.2 是一次性通过临时 GitHub CLI 设备登录 + GitHub Git Data API 完成上传并开启 Pages 的；临时 CLI、授权 token 和部署脚本在完成后已移除/退出。
- 本地目前不是 git clone，也没有 `origin`。V0.3 若要在本地提交并推送，需要先初始化/挂接 Git 并重新授权；不要把本地工作区的修改直接当作已进入远端历史。
- 本机当前可以访问用于部署的代理（系统“梯子”已在；若未来 GitHub 直连失败，先检查系统代理再操作）。
- 更新 Pages 时保持 `main` 为部署分支、source path 为 `/`；如果新增的文件/目录以下划线开头，考虑添加 `.nojekyll`（当前没有）或切换到 Pages artifact workflow。

### 4.5 当前版本的已知验证记录

- `npm test`：24 项通过。
- `npm run test:browser`：通过；桌面与手机均完成整局，控制台无错误。
- 部署完成后，另用 Chrome 打开线上 `?test=1&d100=1&d6a=1&d6b=1` 并选择第一方向，走完到 `A / A1 / A1-P / A1-P1`《打个商量》，无控制台错误。
- 完整结果见 `docs/TEST_REPORT.md`。

---

## 5. 当前版本已经实现的功能

- [x] 共同开场 O00 与 4 种初始新闻（1D100）。
- [x] 每新闻 2 种次级事件（1D6），共 8 种。
- [x] 8 事件 × 2 个玩家方向 = 16 个方向；每个方向有自己的第三骰表和 2 个结果，共 16 张表、32 个独立片段。
- [x] 每局三次强制投骰，全部不可绕过、不可重投；刷新不重掷。
- [x] 正常模式真实随机（Web Crypto）；测试模式可指定骰点且使用独立存档。
- [x] 玩家选择方向；选择前不可用“继续”跳过；错误/无效选项不改变状态。
- [x] 骰表在投骰前显示，投骰后高亮命中行并显示实际点数。
- [x] 逐条短对白/场景推进（点击、空格、回车、右方向键）。
- [x] 场景、旁白、对白、动作、记录、字幕和表单的清晰视觉区分。
- [x] 本局历史回看（全部已读正文、3 次骰点、1 次选择），可在正常阶段与暂停页打开。
- [x] 世界状态只记已发生事实：已确定的骰点、四段路线、已揭示的 `记录：[…]。`、历史节拍。
- [x] 暂停页（本局轨迹、末尾事实、分镜编号、回看本集、新开一局）。
- [x] 侧栏/移动端记录抽屉、重新开始确认、恢复上次进度。
- [x] 正常/测试模式存档隔离；坏档安全回退。
- [x] 响应式界面：桌面双栏，手机 390×844 触摸可用，无横向溢出。
- [x] 静态部署到 GitHub Pages，线上可直接游玩。

按任务范围**没有做**：AI 实时生成剧情、角色养成、复杂数值属性、好感/CP 线、固定真结局、商城、账号系统、多人游戏、大规模美术资产、跨集串联。

---

## 6. 已知问题及技术债务

### 6.1 剧本问题（不阻断，原样保留）

见 `docs/SCRIPT_ISSUES.md` 的完整记录：

- D01 骰表的 C、D 名称与对应篇名不同；B/C/D 的骰表、篇名和口播还存在多种措辞写法。
- 人物称号有多种时态/写法变体（如“临时工”“现在的临时工”“现在临时工”“未来临时工”“未来的临时工”等），是否合并为唯一身份标识尚未确认。
- 少量对白格式不统一：无主引语、没有引号的“台长（举纸）：给它转正。”、用“电话”作说话人标签等。解析器按原稿保留，没有补写称号或说话人。
- 目前没有发现不可达节点、缺失片段、错误选项跳转或骰表区间错误；**不要**在未确认前“修顺”这些文本。

### 6.2 工程与流程债务

- **没有本地 Git 仓库**：本地目录不跟踪历史，没有 `origin`；远端已有发布历史，两者需要人工同步。V0.3 开工前应先确认远端 HEAD、保存当前备份，再决定 clone/初始化与提交策略。
- **`HANDOFF.md` 未提交**：写入本文件时，远端 `main` 仍是 39 个文件的 V0.2 发布树；本文件是本地第 40 个文件。
- V0.2 源码 zip 也未包含 `HANDOFF.md`；它是发布快照（见第 7 节）。
- **没有可重复的部署流水线**：无 `.github/workflows`、无仓库内 deploy 脚本。之前的上传由一次性脚本 + 一次性 GitHub CLI 登录完成；授权已撤销。后续更新需要通过 Git 推送、手动 web 上传或重新写一个发布脚本。
- `tools/import-v02.mjs` 针对 V0.2 的 Markdown 结构硬编码解析；新剧本若格式不同，需要新导入器或手工数据模块。
- 应用当前只支持一个注册的默认剧本（`src/story/index.js` 的 `defaultStory`），没有选集/多集入口；跨集钩子未实现。
- 特定测试断言写死 V0.2 的数量与标签：`tests/story.test.mjs` 的 4/8/16/32、C/D 名称差异、各 id 断言等；新增内容要新增测试/调整断言，不要把旧断言删松。
- `npm run test:browser` 覆盖的是 UI 交互与代表性分支，不是把 32 条全部在浏览器里逐条点完；32 条路线由 `tests/routes.test.mjs` 全量覆盖。
- `npm run test:browser` 会覆盖 `docs/screenshots/` 的 11 张图，并依赖本机已安装的 Chrome/Edge；它不在 `npm test` 中。
- 浏览器仅验证了 Chromium/Chrome；没有 Firefox/Safari 实测，也没有旧浏览器降级路径。
- 手机端只在 Chromium 移动仿真（390×844、DPR2、touch）完整打过一局，**没有在真机上验证**。
- 没有单独的自动化无障碍审计；键盘推进、Esc 关闭原生 dialog 在测试中覆盖，但没有做完整读屏/对比度验收。
- 同一浏览器打开多个标签页会共享同一 localStorage key，后写覆盖先写；未实现多标签互斥/合并。
- GitHub Pages 当前使用 legacy/Jekyll 构建且没有 `.nojekyll`；如果 V0.3 新增以下划线开头的资源路径，可能被 Jekyll 忽略。当前项目路径没有这个问题。
- `docs/SCRIPT_ISSUES.md` 的“SHA-256”是原稿 LF 归一化后的哈希，而 `Get-FileHash docs/V0.2-source.md` 得到的是 CRLF 原始字节哈希；文档含义需在下次编辑时澄清。
- `README.md` 和文档中的本地路径写的是 `D:\code\no-apocalypse-tonight`，换机器后需要替换。
- 浏览器测试会重写 `docs/screenshots/` 下的截图；其中桌面和手机的随机路线截图每次运行都可能不同，这是真实随机的一部分。

### 6.3 验证缺口

- 原稿“策划验证”里要求的 **3 位目标读者自由试玩**尚未完成；趣味性、笑点、猜后续、重复游玩意愿仍需真人反馈。
- 没有做跨设备存档同步/导出；存档只在当前浏览器 origin 的 localStorage 中。

---

## 7. V0.2 源码备份以及 Git 提交状态

### 7.1 本地与远端状态

| 项目 | 状态 |
|---|---|
| 本地工作目录 | `D:\code\no-apocalypse-tonight` |
| 本地 `.git` | **不存在**；无本地分支、无 remote、无本地 commit |
| 线上仓库 | `https://github.com/thisisnowaffle/no-apocalypse-tonight`（public） |
| 默认分支 | `main` |
| 远端 HEAD | `0a00877ca0f73a5bb5774057b8daf44b766a8a02` — `Upload complete V0.2 source, tests, original script and docs`（2026-12-16T10:06:48Z） |
| 远端父提交 | `84dd2a6c75bfaab104cfc7dd2bafee6e30a90ac5` — `Bootstrap repository with project README`（2026-12-16T10:05:40Z） |
| 远端文件数 | 39（不含 `HANDOFF.md`） |
| GitHub Pages | source `main` / `/`，`build_type: legacy`，状态已构建，线上返回 200 |
| 线上地址 | <https://thisisnowaffle.github.io/no-apocalypse-tonight/> |

写入 `HANDOFF.md` 前已逐文件比对：远端 `main`、本地 39 个 V0.2 文件、`D:\code\no-apocalypse-tonight-v0.2.zip` 三者的内容一致。写入后，本地比它们多 `HANDOFF.md` 这一个文件。

### 7.2 V0.2 源码备份

- 路径：`D:\code\no-apocalypse-tonight-v0.2.zip`
- 大小：2,331,090 字节
- SHA-256：`F2D6B041C087169CB4509E4DB1505AA61543F74C2279E888B62F3B1B48F47C66`
- 内容：39 个文件的 V0.2 发布快照；与远端 V0.2 树内容一致；不包含 `node_modules/`，也不包含本文件 `HANDOFF.md`。
- 剧本原稿：`docs/V0.2-source.md`（1137 行；CRLF 原始字节哈希 `22F74E68…917888`；生成数据 `meta.sourceHash` 使用 LF 归一化哈希 `d431d80c…d2b600`）。
- 旧项目目录（`D:\code\library-game`、`D:\code\library-game-v1-original`）与本项目无关，未在本项目中改动。

### 7.3 Git 与授权说明

- V0.2 是直接通过 GitHub API 上传的，没有经由本地 git 提交；因此本地不存在可用的 `git log`/`git status`，也不能直接 `git pull`。
- 上传用的临时 GitHub CLI 设备授权在完成后已退出，临时 CLI 已删除。未来更新远端前需要重新授权，或直接在 GitHub 网页上传。
- 仓库里**没有** release tag，也没有 CI/自动发布工作流。当前 V0.2 的“发布点”就是远端 `main` 的上述两个提交和已构建的 Pages。

---

## 8. 新对话继续开发时需要优先阅读的文件

按这个顺序读，足够开始 V0.3：

1. **`HANDOFF.md`（本文件）** — 项目边界、当前状态、命令和坑。
2. **`docs/V0.2-source.md`** — 唯一剧本依据；先确认新版本是否提供 V0.3 原稿，在拿到原稿前不要改剧情。
3. **`docs/AUTHORING.md`** — 数据结构、解析器约定、导入器格式、扩展/注册新剧本的方法。
4. **`src/story/v0.2.data.js` 与 `src/story/index.js`** — 实际剧本数据和注册入口；看懂 `news → events → options → outcomes` 与骰表的引用关系。
5. **`src/core/scheduler.js`、`src/core/world.js`** — 状态机、推进/投骰/选择、校验、刷新恢复、测试模式的全部规则；改玩法优先从这里入手。
6. **`src/core/dice.js`、`src/core/save.js`** — 随机与存档的边界；不要绕过它们直接操作 `crypto`/`localStorage`。
7. **`src/ui/app.js`、`src/ui/render.js`、`src/ui/parser.js`** — 界面入口、URL 参数、事件委托、原生 dialog、测试面板，以及正文行的解析/称号名单。
8. **`docs/TEST_REPORT.md`、`docs/SCRIPT_ISSUES.md`** — 已覆盖的验收项、32 路线矩阵、原稿待确认问题；改玩法/数据前先看。
9. **`tests/story.test.mjs`、`tests/routes.test.mjs`、`tests/engine.test.mjs`、`tests/parser.test.mjs`、`tests/browser-smoke.mjs`** — 测试约定和测试驱动方式；V0.2 的计数断言不要静默放宽。
10. **`README.md`、`package.json`、`tools/import-v02.mjs`、`tools/serve.mjs`** — 运行/脚本入口与本地服务；`tools/import-v02.mjs` 可参考来写 V0.3 导入器。

### V0.3 开始时的操作提醒

- 先确认拿到的新剧本是权威版本；不要在未确认前润色、补写或合并分支。
- 先备份当前目录，再决定是否初始化本地 Git / 挂接远端；确认远端 HEAD 与本地内容一致后再开始改动。
- 保留 V0.2 数据和页面可用性；新增版本优先新建数据模块、测试文件与入口，不要覆盖 V0.2 原稿。
- 任何内容修改后至少运行 `npm test`、`npm run story:check`；涉及界面/交互时再运行 `npm run test:browser`（它会更新截图）。
- 更新完成后同步更新 `README.md`、`docs/TEST_REPORT.md`、`docs/SCRIPT_ISSUES.md` 和本交接文件。

---

*本文件的唯一写入操作：在项目根目录新增 `HANDOFF.md`。未修改现有功能、剧情、数据、测试、截图或线上部署。*
