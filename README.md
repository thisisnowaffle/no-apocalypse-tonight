# 本台今晚不播世界末日 · V0.2 安科演出测试版

> 测试篇：《来都来了》  
> 一个用连续投骰推动分镜的短篇安科演出。

![桌面端开场](docs/screenshots/desktop-start.png)

这是一个纯静态的轻量网页游戏：没有后端、没有运行时依赖、不联网也能玩。  
本版只实现 V0.2 原稿的一集内容，不连接到后续章节，也不设置正式结局。

## 这一版有什么

- 4 种初始新闻（D100）
- 8 种次级展开（D6）
- 16 张第三骰表（D6）
- 32 个独立的暂停片段
- 每局 3 次不可绕过的强制投骰
- 2 个玩家追踪方向选项
- 本局轨迹、事实记录、剧情回看
- 暂停页、新开一局
- 独立开发测试模式（可指定骰点）

唯一剧本依据是 [docs/V0.2-source.md](docs/V0.2-source.md)。游戏数据由原稿直接拆分生成，正文、角色称号、动作、骰表、术语、选项和收束记录都按原样保留；没有补写笑点、心理活动、终局或额外旁白。

## 立即运行

需要 Node.js 20 或更高版本；游戏本身没有任何运行时 npm 依赖。

```powershell
cd D:\code\no-apocalypse-tonight
npm start
```

然后打开终端里打印的地址，默认是：

```text
http://127.0.0.1:8080/
```

也可以直接用 Python：

```powershell
python -m http.server 8080
```

**不要直接双击 `index.html`**。本作使用原生 ES Modules，浏览器通常不允许 `file://` 页面加载模块；通过任意本地 HTTP 服务打开即可。

开发测试模式地址：

```text
http://127.0.0.1:8080/?test=1
```

### 静态部署

整个目录可以直接交给任意静态托管（GitHub Pages、Cloudflare Pages、Netlify 等）。  
上传时排除 `node_modules/` 即可；不需要构建步骤。所有数据和脚本都是已提交的静态文件。

## 怎么玩

1. 点击正文、按空格 / 回车 / 右方向键，逐条推进短对白与场景。
2. 出现骰表后，先看完公开骰表，再点“掷 1D100 / 掷 1D6”。
3. 骰点一经确定就写入存档；按钮会换成“继续”，不能重投。正常模式每局固定 3 次骰子，必须全部经过。
4. 次级事件结束后，从两个追踪方向里选一个。
5. 片段读完会进入“本集暂停”页；那里可以回看本集、查看本局轨迹和末尾事实，或者新开一局。
6. 页眉的“回看”可随时打开本集历史；桌面端右侧、手机端“本局记录”里有当前已发生的轨迹与事实。

正常模式的历史不跨局保留；“新开一局”会清空本局回看与记录。

## 开发测试模式

打开 `/?test=1`。页眉会出现“开发测试”，顶部出现三颗骰的下拉框：

| 位置 | 骰子 | 作用 |
|---|---|---|
| 首骰 | 1D100 | 决定初始新闻 |
| 次骰 | 1D6 | 决定次级展开 |
| 末骰 | 1D6 | 决定所选方向下的具体片段 |

- 留空（“随机”）时仍然调用 Web Crypto 随机投骰。
- 选择具体数字后，下一个对应骰点会直接使用该值。
- 已经投出的骰子会变成禁用状态，事后不能改写结果；要换一组条件，先“新开一局”。
- 测试模式使用独立存档，与正常游玩互不影响；页面底部的“退出测试”会回到正常模式。
- 首次进入测试模式（该浏览器还没有测试存档）时，可以用 URL 预置骰点：

```text
/?test=1&d100=96&d6a=4&d6b=6
```

其中 `d6a` 是次骰，`d6b` 是末骰。若已经存在测试存档，URL 参数不会覆盖它，请在页面上使用下拉框，或先新开一局。

一个例子：`?test=1&d100=1&d6a=1&d6b=1`，随后选择第一个追踪方向，会到达 `A1-P1《打个商量》`。

## 存档与刷新

- 每次点击、投骰、选择后立即写入 `localStorage`。
- 刷新页面只恢复已保存状态，不会重新掷骰，也不会重放随机数。
- 正常模式与测试模式使用不同的存档 key。
- 坏档或结构不完整的旧档会被安全丢弃并开始新一局，不会把半截状态带进游戏。
- 在部分浏览器或隐私模式下本地存储可能不可用；此时页面仍可游玩，但顶部会提示刷新后无法保留进度。

## 文件结构

```text
no-apocalypse-tonight/
├─ index.html
├─ package.json
├─ src/
│  ├─ main.js
│  ├─ story/
│  │  ├─ v0.2.data.js       从原稿生成的纯数据
│  │  └─ index.js           剧本注册表
│  ├─ core/
│  │  ├─ dice.js            Web Crypto 随机投骰与区间校验
│  │  ├─ scheduler.js       阶段、骰表、选项、轨迹的纯函数调度
│  │  ├─ world.js           世界状态、状态机、JSON 校验、引擎封装
│  │  └─ save.js            localStorage 存档与版本信封
│  └─ ui/
│     ├─ parser.js          正文行 → 场景/叙述/对白/动作/记录
│     ├─ render.js          全部 DOM 渲染
│     ├─ app.js             事件、弹窗、测试面板、滚动与焦点
│     └─ style.css          响应式界面
├─ docs/
│  ├─ V0.2-source.md        唯一剧本原稿
│  ├─ TEST_REPORT.md        自动测试与真实浏览器测试报告
│  ├─ SCRIPT_ISSUES.md      原稿问题与处理记录
│  ├─ AUTHORING.md          后续加事件/分支/剧本的写法
│  └─ screenshots/          真实浏览器检查截图
├─ tests/
│  ├─ story.test.mjs        原稿一致性与结构
│  ├─ routes.test.mjs       32 条路线、区间、强制投骰
│  ├─ engine.test.mjs       刷新、存档、随机、重开
│  ├─ parser.test.mjs       正文分类与原样保留
│  └─ browser-smoke.mjs     真实浏览器交互检查
└─ tools/
   ├─ import-v02.mjs        V0.2 原稿 → v0.2.data.js
   └─ serve.mjs             零依赖本地静态服务器
```

## 测试

游戏逻辑测试不需要安装依赖：

```powershell
npm test
```

它会检查：原稿与数据逐字段一致、所有骰表无重叠无遗漏、32 条路线全部可达、每条路线恰好经过 3 次强制骰、所有选项命中正确片段、刷新后状态不变、测试模式与正常模式隔离、正文分类没有改写。

真实浏览器检查需要先安装开发依赖（仅 Playwright Core，不会下载浏览器）：

```powershell
npm install
npm run test:browser
```

脚本会启动临时本地服务器和本机 Chrome / Edge，检查桌面、手机 390×844 触摸视口、刷新、键盘、历史、测试模式。默认自动寻找 Chrome / Edge；找不到时设置：

```powershell
$env:CHROME_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
npm run test:browser
```

完整结果与 32 条路线矩阵见 [docs/TEST_REPORT.md](docs/TEST_REPORT.md)。  
测试检查截图见 [docs/screenshots/](docs/screenshots/)。

如果修改了原稿，可以重新生成数据：

```powershell
npm run story:build
npm run story:check
```

## 后续加剧本

- 只加事件、分支、选项和片段：按 `v0.2.data.js` 的结构增加节点即可；场景、对白、记录等由解析器自动拆分。
- 新角色称号、新的表单字段或新的 Markdown 结构：需要同步修改解析器或导入器；见 [docs/AUTHORING.md](docs/AUTHORING.md)。
- 新的一集：新建数据模块并在 `src/story/index.js` 注册；当前界面一次只展示一个已注册的默认剧本，若要同页切换多集，需要再加一个选集入口。
- 改状态字段时同时提升 `STATE_SCHEMA` / `SAVE_FORMAT`，旧档会被安全丢弃。

## 已知边界

按需求，这次测试版没有做：AI 实时生成剧情、角色养成、属性数值、好感/CP 线、固定真结局、商城、账号、多人、美术资产。  
界面只显示实际骰点、已发生轨迹和剧本里的“记录”，没有评分、排名或隐藏的好感数据。

完整说明：

- [测试报告](docs/TEST_REPORT.md)
- [剧本问题清单](docs/SCRIPT_ISSUES.md)
- [剧本编写与扩展](docs/AUTHORING.md)
- [V0.2 原稿](docs/V0.2-source.md)
