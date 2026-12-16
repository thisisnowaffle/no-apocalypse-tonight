# HANDOFF — V0.3《盖个章》实现交接

> 交接时间：2026-12-16（Asia/Shanghai）
> 目录：`D:\code\no-apocalypse-tonight`
> 本地 V0.3 入口：`http://127.0.0.1:8080/v03.html`
> 线上 V0.3：<https://thisisnowaffle.github.io/no-apocalypse-tonight/v03.html>
> 线上 V0.3 测试：<https://thisisnowaffle.github.io/no-apocalypse-tonight/v03.html?test=1>
> 线上 V0.2 根入口保留：<https://thisisnowaffle.github.io/no-apocalypse-tonight/>

## 1. 本轮完成了什么

新增一个独立的 V0.3 测试篇，保留 V0.2 原入口与旧模块：

- `v03.html` + `src/main-v03.js`：V0.3 独立入口。
- `src/story/v0.3.data.js`：由 `docs/V0.3-source.md` 生成的纯数据。
- `tools/import-v03.mjs`：V0.3 原稿导入器。
- `src/core/v03-world.js`：连续阅读引擎（没有“继续/下一句”）。
- `src/core/v03-validate.js`：V0.3 骰表、流程引用、素材、结局、可达性自检。
- `src/ui/v03-parser.js`：V0.3 正文行解析（称号、动作、混合行、楼主、素材记录、单据表单）。
- `src/ui/v03-render.js`、`src/ui/v03-app.js`、`src/ui/style-v03.css`：帖子流、骰表、选择、结束页、记录、滚动、自动投骰。
- `src/ui/v03-export.js`：本局文本导出。
- V0.3 测试：`tests/v03-*.test.mjs`、`tests/v03-browser-smoke.mjs`、`tests/v03-helpers.mjs`。
- 文档：`docs/V0.3-REPORT.md`、`docs/V0.3-SCRIPT-ISSUES.md`、`README.md` 已更新。

V0.2 的 `index.html`、V0.2 数据、调度、世界状态与界面逻辑未改。`src/story/index.js` 只新增 V0.3 注册，`defaultStory` 仍是 V0.2。

## 2. 玩法和实现要点

- 开局自动展示 O00 全文，停在 D1 骰表。
- 每次投骰/选择后自动追加完整节点，直到下一个投骰、选择或结束。
- 一局 5 次必投骰（D1 1D100 / D2 1D10 / D3 1D6 / D4 1D6 / D5 1D100）；D2=10 时追加 D2E 1D2。
- 两次玩家选择：C1（P/Q）与 C2（F-A/F-B）。
- 12 种素材、8 种末场结局；3 种情绪、4 种负责人。
- F-A 只有 FA2/FA4 插入素材来电、FA3 插入素材残留；F-B 保留素材，不混入 F-A 结果。
- 骰表投前公开，投后高亮命中行，不能重投。
- 没有 `advance` 接口；`state.feed` 保存全部已追加内容。
- 状态加载时按 feed 中的骰点/选择重放校验，防止重复正文、手改骰点、阶段错位。
- 刷新、历史回看不重掷；正常/测试模式独立存档。
- 自动投骰默认关闭，不自动选择；向上阅读时不会被强行拉到底部。
- 自动投骰开关会保存在 localStorage，但刷新后恢复出的待投骰不会自动投（避免刷新消耗判定）。
- 手机 390×844 触摸可用；记录/历史弹窗可用；无横向溢出。

## 3. 内部测试模式

打开 `/v03.html?test=1`，可指定六个骰点。

URL 预置示例（仅在还没有测试存档时生效）：

```text
/v03.html?test=1&d1=1&d2=1&d3=1&d4=1&d5=6
```

`d1` D1 1D100；`d2` D2 1D10；`d2e` D2E 1D2；`d3` D3 1D6；`d4` D4 1D6；`d5` D5 1D100。

测试模式与正常模式使用独立 localStorage key；新开一局会保留测试预置骰点。

## 4. 命令与测试结果

```powershell
cd D:\code\no-apocalypse-tonight
npm start                  # 本地静态服务器
npm test                   # 54/54 通过（V0.2 24 + V0.3 30）
npm run story:check        # V0.2 数据与原稿一致
npm run v03:story:check    # V0.3 数据与原稿一致
npm run v03:story:build    # 修改 V0.3 原稿后重新生成数据
npm run test:browser       # V0.2 浏览器检查通过
npm run v03:test:browser   # V0.3 浏览器检查通过（8 条代表性路线 + 自动投骰 + 手机）
```

V0.3 分支检查覆盖 3 × 4 × 2 × 3 × 2 × 2 × 4 = 1152 条全组合路线；浏览器跑完了 8 条代表性路线，覆盖全部结局与 Issued / Rejected / Overissued / Unusual 四种终局 proof。

## 5. 备份与部署状态

- 原有 V0.2 发布快照：`D:\code\no-apocalypse-tonight-v0.2.zip`，SHA-256 `F2D6B041C087169CB4509E4DB1505AA61543F74C2279E888B62F3B1B48F47C66`，未改动。
- 本轮开工前本地快照：`D:\code\no-apocalypse-tonight-v0.2-plus-handoff-pre-v0.3.zip`，SHA-256 `F2373359ED1FFEABD07103CB71B0D4C1DFD18BDDEA530E4A3EDFABE24A66487D`。
- V0.3 已作为独立页面追加到 GitHub 仓库的 `main`；V0.2 根入口与 V0.2 源码保留。
- 线上地址见文件顶部；GitHub Pages 源为 `main` / `/`。
- 本地仍不是 git 仓库；仓库里没有部署脚本或 CI workflow。

## 6. 待确认 / 未验证

见 [docs/V0.3-SCRIPT-ISSUES.md](docs/V0.3-SCRIPT-ISSUES.md)，尤其是：

- 执行备注是否确实不作为正文显示；
- F00 是否还需要 mood 专属插入（原稿 F00 实际没有 mood 段）；
- 未标注说话人的引语是否需要补称号；
- F-B 结束页“素材保留”摘要是否允许重复展示获得行与保留行；
- 骰表行标签里的节点编号是否保留。

未做：

- 3 位目标读者自由试玩与阅读时长实测；
- Firefox / Safari 实测；
- 真机手机验证；
- 完整读屏器 / 对比度 / 无障碍审计；
- 跨设备存档同步。

## 7. 下一步建议

1. 策划先按 [docs/V0.3-SCRIPT-ISSUES.md](docs/V0.3-SCRIPT-ISSUES.md) 逐条确认；
2. 用 `v03.html?test=1` 指定骰点，按 [docs/V0.3-REPORT.md](docs/V0.3-REPORT.md) 的八条路线复玩；
3. 找 3 位目标读者只读正文、记录跳读/停留/笑点/重玩意愿；
4. 在线上收集反馈，按剧本问题清单确认文案后再迭代。
