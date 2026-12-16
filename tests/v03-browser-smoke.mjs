#!/usr/bin/env node
/**
 * V0.3 真实浏览器交互测试（Playwright Core + 本机 Chrome / Edge）。
 *
 * 覆盖：
 * - 正常模式：连续追加、没有逐句推进、真实随机、刷新不重投、历史、记录、
 *   复制、下载、新开确认
 * - 测试模式：六颗骰可指定、URL 预置、独立存档、八条代表性路线与全部结局
 * - 自动投骰：默认关闭；只自动投骰，不自动选择；向上阅读时不被强行拉到底部
 * - 手机 390×844 触摸视口、无横向溢出
 *
 * 运行前：npm install
 * 运行：npm run v03:test:browser
 * 如浏览器不在默认位置：设置环境变量 CHROME_PATH。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = resolve(ROOT, 'docs/screenshots-v03');
mkdirSync(SHOTS, { recursive: true });

const delay = (ms) => new Promise((resolveDelay) => setTimeout(resolveDelay, ms));

function findBrowser() {
  if (process.env.CHROME_PATH) {
    assert.ok(existsSync(process.env.CHROME_PATH), `CHROME_PATH 不存在：${process.env.CHROME_PATH}`);
    return process.env.CHROME_PATH;
  }
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  assert.ok(found, '找不到 Chrome/Edge。请安装浏览器，或设置 CHROME_PATH。');
  return found;
}

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolvePort(port));
    });
  });
}

async function waitForServer(url, server, serverErrors) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (server.exitCode != null) {
      throw new Error(`静态服务器提前退出（${server.exitCode}）：${serverErrors.join('')}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // 服务器尚未就绪。
    }
    await delay(120);
  }
  throw new Error(`静态服务器在 15 秒内没有就绪：${url}`);
}

async function assertNoOverflow(page) {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    sizes.scrollWidth <= sizes.innerWidth + 1,
    `页面横向溢出：scrollWidth=${sizes.scrollWidth}, innerWidth=${sizes.innerWidth}`,
  );
}

async function pageText(page, selector = '#story-feed') {
  return (await page.locator(selector).innerText()).replace(/\s+/g, ' ').trim();
}

function squash(text) {
  return String(text).replace(/\s+/gu, '');
}

async function readPending(page) {
  const pending = page.locator('#pending-card');
  if ((await pending.count()) === 0) return null;
  return pending.evaluate((element) => ({
    kind: element.dataset.pendingKind ?? null,
    rollKey: element.dataset.rollKey ?? null,
    choiceId: element.dataset.choiceId ?? null,
    tableId: element.dataset.tableId ?? null,
  }));
}

async function assertNoContinueButtons(page) {
  const labels = await page.locator('button').allInnerTexts();
  for (const label of labels) {
    const text = label.replace(/\s+/g, ' ').trim();
    assert.equal(
      ['继续', '下一句', '下一页'].includes(text),
      false,
      `不应出现只解锁小段文字的推进按钮：${text}`,
    );
  }
  assert.equal(await page.locator('[data-action="advance"]').count(), 0);
}

async function clip(page, name, options = {}) {
  await page.screenshot({ path: resolve(SHOTS, name), ...options });
}

async function openPage(browser, {
  query = '',
  viewport = { width: 1440, height: 1000 },
  mobile = false,
  initScript = null,
} = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: mobile,
    hasTouch: mobile,
  });
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(`PAGEERROR ${error.message}`));
  await page.goto(`${baseUrl}/v03.html${query}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#story-feed');
  return { context, page, errors };
}

function assertNoPageErrors(errors, label) {
  assert.deepEqual(errors, [], `${label} 出现浏览器错误`);
}

async function activate(locator, tap) {
  if (tap) await locator.tap();
  else await locator.click();
}

/**
 * 从当前状态一路操作到“本集结束”。
 * 每次遇到骰表必须点一次投骰；选项必须由调用方明确给出。没有“继续”动作。
 */
async function playRoute(page, {
  choice1,
  choice2,
  tap = false,
  checkOverflow = false,
  reloadOnRoll = [],
  hooks = {},
} = {}) {
  const rolls = [];
  const choices = [];
  let guard = 0;
  for (;;) {
    guard += 1;
    if (guard > 80) throw new Error('浏览器路线推进超过 80 步');
    if (checkOverflow) await assertNoOverflow(page);
    await assertNoContinueButtons(page);

    const end = page.locator('#end-panel');
    if ((await end.count()) > 0) {
      return { rolls, choices, feedText: await pageText(page) };
    }

    const pending = await readPending(page);
    if (!pending) {
      throw new Error('页面既没有待办骰表/选择，也没有结束页');
    }

    if (pending.kind === 'roll') {
      const rollCardsBefore = await page.locator('#story-feed .post--roll').count();
      if (hooks.beforeRoll) await hooks.beforeRoll({ page, pending, rollNumber: rolls.length + 1 });
      await activate(page.locator('#pending-card [data-action="roll"]'), tap);
      await page.waitForFunction(
        (count) => document.querySelectorAll('#story-feed .post--roll').length > count,
        rollCardsBefore,
      );
      const card = page.locator('#story-feed .post--roll').last();
      const rollKey = await card.getAttribute('data-roll-key');
      const dieText = (await card.locator('.roll-card__die').innerText()).trim();
      const value = Number((await card.locator('.roll-card__value strong').innerText()).trim());
      rolls.push({ key: rollKey, die: dieText, value });
      assert.equal(await page.locator('#pending-card [data-action="roll"]').count() <= 1, true);
      const nextPending = await readPending(page);
      if (nextPending?.kind === 'roll') {
        assert.notEqual(
          nextPending.rollKey,
          rollKey,
          `${rollKey} 投出后不应仍停留在同一颗骰`,
        );
      }
      assert.equal(
        (await page.locator('#pending-card .is-hit').count()),
        0,
        '待投骰表在投骰前不应出现命中行',
      );
      if (hooks.afterRoll) await hooks.afterRoll({ page, roll: rolls.at(-1), pending });

      if (reloadOnRoll.includes(rolls.length)) {
        const beforeReload = {
          pending: await readPending(page),
          rollCount: await page.locator('#story-feed .post--roll').count(),
          postCount: await page.locator('#story-feed .post').count(),
          value,
          text: await pageText(page),
        };
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForSelector('#story-feed');
        assert.equal(await page.locator('#story-feed .post--roll').count(), beforeReload.rollCount);
        assert.equal(await page.locator('#story-feed .post').count(), beforeReload.postCount);
        assert.deepEqual(await readPending(page), beforeReload.pending);
        assert.equal(
          await pageText(page),
          beforeReload.text,
          '刷新后已追加正文不应重复或被改写',
        );
        assert.equal(
          (await page.locator('#story-feed .post--roll').last().locator('.roll-card__value strong').innerText()).trim(),
          String(beforeReload.value),
          '刷新后已投出的骰点不应变化',
        );
      }
      continue;
    }

    if (pending.kind === 'choice') {
      const optionId = pending.choiceId === 'C1' ? choice1 : choice2;
      assert.ok(optionId, `缺少 ${pending.choiceId} 的选择`);
      const choiceCardsBefore = await page.locator('#story-feed .post--choice').count();
      if (hooks.beforeChoice) await hooks.beforeChoice({ page, pending });
      const button = page.locator(
        `#pending-card [data-action="choice"][data-option-id="${optionId}"]`,
      );
      assert.equal(await button.count(), 1, `${pending.choiceId} 的选项 ${optionId} 应存在`);
      await activate(button, tap);
      await page.waitForFunction(
        (count) => document.querySelectorAll('#story-feed .post--choice').length > count,
        choiceCardsBefore,
      );
      choices.push({ choiceId: pending.choiceId, optionId });
      if (hooks.afterChoice) await hooks.afterChoice({ page, pending, optionId });
      continue;
    }

    throw new Error(`未知待办类型：${pending.kind}`);
  }
}

const REPRESENTATIVE_ROUTES = [
  {
    name: 'P1-a→FA2',
    seeds: { d1: 1, d2: 1, d3: 1, d4: 1, d5: 6 },
    choice1: 'P',
    choice2: 'F-A',
    proof: 'Issued（已生效）',
    ending: '关于今晚的电话',
    includes: [
      '前台长穿鲨鱼服招揽顾客的录像及门店宣传纸',
      '鲨鱼服的脑袋还夹在门缝外面',
      '本台前台长今日完成跨行业就业试岗',
      '门店老板急着问鲨鱼明天还去不去上班',
      '签字完成，节目正式生效，实习证明有效。',
      '甲方拿起当晚节目单',
      '临时工把两只纸杯收走',
      '有请第一位前台长',
    ],
    excludes: [
      '鲨鱼服的胸口多了一块写着“前台长”的工牌',
      '前台长把鲨鱼脑袋搁到桌侧',
      '本台今日应当签发的实习证明，现已全部完成签发',
    ],
  },
  {
    name: 'P2-b→FA3',
    seeds: { d1: 31, d2: 5, d3: 3, d4: 4, d5: 51 },
    choice1: 'P',
    choice2: 'F-A',
    proof: 'Issued（已生效）',
    ending: '章落下了',
    includes: [
      '两只鱼缸和职务附属物登记单',
      '两只鱼缸并排放在演播桌下面',
      '台长职务附属物已准备完成首次交接',
      '办公桌下多了一套重复的台长用品',
      '主播把桌牌拍了一下',
      '临时工打开手机日历，划掉最后那个红圈',
    ],
    excludes: [
      '一家旧物店询问能否收购直属台长的那只茶杯',
      '台长，你办公室那把椅子到底值多少钱啊',
    ],
  },
  {
    name: 'P3-a→FA4',
    seeds: { d1: 81, d2: 10, d2e: 1, d3: 5, d4: 1, d5: 96 },
    choice1: 'P',
    choice2: 'F-A',
    proof: 'Issued（已生效）',
    ending: '久违的满座',
    includes: [
      '台长，你办公室那把椅子到底值多少钱啊',
      '食堂账本与旧员工合照',
      '食堂账本摊在桌上',
      '本台职工食堂公布历年赊账情况',
      '食堂大姐报出两笔刚收到的旧饭款',
      '椅子在地上转了半圈',
      '他在手机上拍下刚盖的证明发给新单位',
    ],
    excludes: ['账本里夹的旧合照变成一张活动邀请函'],
  },
  {
    name: 'Q1-b→FB1',
    seeds: { d1: 100, d2: 10, d2e: 2, d3: 1, d4: 4, d5: 1 },
    choice1: 'Q',
    choice2: 'F-B',
    proof: 'Overissued（有效但重复签发）',
    ending: '请不要排错队',
    retention: '批准按钮没接电，主播把机器往远处推了推',
    includes: [
      '批准按钮及连续批准录像',
      '批准按钮重新摆上桌',
      '批准按钮没接电，主播把机器往远处推了推',
      '本台今日应当签发的实习证明，现已全部完成签发',
      '不是所有单位都在这里领——',
      '观众突然一拍大腿',
      '他在手机上拍下刚盖的证明发给新单位',
    ],
    excludes: [
      '一名自称老板的来电者',
      '本台测试了一台可批准部分书面请求的设备',
      '台长，你办公室那把椅子到底值多少钱啊',
      '他在人事聊天窗口打了长长一段字',
    ],
  },
  {
    name: 'Q2-a→FB3',
    seeds: { d1: 30, d2: 4, d3: 3, d4: 1, d5: 51 },
    choice1: 'Q',
    choice2: 'F-B',
    proof: 'Issued（已生效）',
    ending: '有效',
    retention: '装雨的盒子被临时工放到地上，叮嘱外勤千万别开盖',
    includes: [
      '一盒过期降雨、投诉人采访',
      '装雨的盒子被临时工放到地上',
      '临时工把两只纸杯收走',
      '甲方拿起当晚节目单',
    ],
    excludes: [
      '演播桌下方多了一个小小的云图',
      '大爷问太阳什么时候来收',
    ],
  },
  {
    name: 'Q3-b→FA1',
    seeds: { d1: 31, d2: 9, d3: 5, d4: 4, d5: 1 },
    choice1: 'Q',
    choice2: 'F-A',
    proof: 'Rejected（仍无效）',
    ending: '台下的人',
    includes: [
      '从培训录像中走出的教员，及结课讲义',
      '教员从演播桌后绕出来，发了一张签到表',
      '一位来自旧职工培训录像的教员，今日重新回到电视台',
      '主播把桌牌拍了一下',
      '临时工在日历上画了第二十一个圈',
      '交接未完成',
      '电视台成为新闻现场，无法按原计划结束节目。',
    ],
    excludes: [
      '一家职业培训机构询问那名离职多年的教员',
      '教员在库房门上钉了一张课程表',
    ],
  },
  {
    name: 'Q3-b→FB2',
    seeds: { d1: 81, d2: 10, d2e: 2, d3: 5, d4: 4, d5: 6 },
    choice1: 'Q',
    choice2: 'F-B',
    proof: 'Unusual（已生效但发生身份异常）',
    ending: '盖错章了',
    retention: '教员到旁边坐下，把讲义夹在胳膊下，准备等节目之后讲课',
    includes: [
      '教员到旁边坐下',
      '观众突然一拍大腿',
      '他在人事聊天窗口打了长长一段字',
      '属于候任台长培训的真实证明生成',
      '并不满足原本普通实习的材料要求。',
    ],
    excludes: [
      '一家职业培训机构询问那名离职多年的教员',
      '教员在库房门上钉了一张课程表',
    ],
  },
  {
    name: 'Q2-b→FB4',
    seeds: { d1: 100, d2: 10, d2e: 1, d3: 3, d4: 4, d5: 96 },
    choice1: 'Q',
    choice2: 'F-B',
    proof: 'Issued（已生效）',
    ending: '补办窗口',
    retention: '购物袋被系在桌腿上，风还在里面轻轻响',
    includes: [
      '袋装过期大风、路边现场录像',
      '购物袋被系在桌腿上',
      '椅子在地上转了半圈',
      '他在手机上拍下刚盖的证明发给新单位',
      '十年前的未签文件得到补办',
    ],
    excludes: [
      '一个风筝店老板提出想租这袋风',
      '购物袋吹动摄像机尾部的风向标',
    ],
  },
];

function seedQuery(seeds) {
  return `?test=1&${Object.entries(seeds)
    .map(([key, value]) => `${key}=${value}`)
    .join('&')}`;
}

function expectedRollKeys(seeds) {
  return ['D1', 'D2', ...(seeds.d2 === 10 ? ['D2E'] : []), 'D3', 'D4', 'D5'];
}

async function testNormalDesktop() {
  const clipboardScript = () => {
    window.__copiedText = '';
    Object.defineProperty(Navigator.prototype, 'clipboard', {
      configurable: true,
      get: () => ({
        writeText: async (text) => {
          window.__copiedText = text;
        },
      }),
    });
  };
  const { context, page, errors } = await openPage(browser, { initScript: clipboardScript });

  assert.equal(await page.locator('.mode-badge').count(), 0);
  assert.equal(await page.locator('#test-panel').count(), 0);
  assert.equal(await page.locator('.title').innerText(), '本台今晚不播世界末日');
  assert.equal(await page.locator('.subtitle').innerText().then((text) => text.includes('V0.3')), true);
  assert.deepEqual(await readPending(page), {
    kind: 'roll',
    rollKey: 'D1',
    choiceId: null,
    tableId: 'D1',
  });
  assert.equal((await pageText(page)).includes('右下角缺个公章。'), true, 'O00 应完整自动展示');
  assert.equal((await pageText(page)).includes('今天是实习的最后一天。'), true);
  assert.equal(await page.locator('#story-feed .dice-table tbody tr').count(), 3, 'D1 骰表投前公开');
  assert.equal(await page.locator('#pending-card tr.is-hit').count(), 0);
  await assertNoContinueButtons(page);
  await assertNoOverflow(page);
  await clip(page, 'desktop-start.png', { fullPage: true });

  const rollBefore = await page.locator('#story-feed .post--roll').count();
  await page.locator('#pending-card [data-action="roll"]').click();
  await page.waitForFunction(
    (count) => document.querySelectorAll('#story-feed .post--roll').length > count,
    rollBefore,
  );
  const firstRoll = page.locator('#story-feed .post--roll').last();
  const firstValue = (await firstRoll.locator('.roll-card__value strong').innerText()).trim();
  assert.equal(await firstRoll.locator('tr.is-hit').count(), 1, '投骰后命中行应高亮');
  assert.equal(await readPending(page).then((pending) => pending.rollKey), 'D2');
  assert.equal((await pageText(page)).length > 1000, true);
  await clip(page, 'desktop-d1-rolled.png');

  const beforeReload = {
    posts: await page.locator('#story-feed .post').count(),
    rolls: await page.locator('#story-feed .post--roll').count(),
    pending: await readPending(page),
    text: await pageText(page),
  };
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('#story-feed');
  assert.equal(await page.locator('#story-feed .post').count(), beforeReload.posts);
  assert.equal(await page.locator('#story-feed .post--roll').count(), beforeReload.rolls);
  assert.deepEqual(await readPending(page), beforeReload.pending);
  assert.equal(await pageText(page), beforeReload.text, '刷新不应重复或改写正文');
  assert.equal(
    (await page.locator('#story-feed .post--roll').last().locator('.roll-card__value strong').innerText()).trim(),
    firstValue,
    '刷新后 D1 骰点不变',
  );

  const result = await playRoute(page, { choice1: 'P', choice2: 'F-A' });
  const allRollKeys = ['D1', ...result.rolls.map((roll) => roll.key)];
  assert.equal(
    JSON.stringify(allRollKeys),
    JSON.stringify(['D1', 'D2', ...(allRollKeys.includes('D2E') ? ['D2E'] : []), 'D3', 'D4', 'D5']),
    '正常模式每局应为 5 次骰，D2=10 时追加 D2E',
  );
  assert.equal(await page.locator('#end-panel').count(), 1);
  const proofText = (await page.locator('.end-panel__proof-value').innerText()).trim();
  assert.match(proofText, /(Issued|Rejected|Overissued|Unusual)（/u);
  assert.equal(proofText.startsWith('Pending'), false);
  await assertNoContinueButtons(page);
  await clip(page, 'desktop-end.png');

  const rollCards = await page.locator('#story-feed .post--roll').count();
  await page.locator('.header-actions [data-action="history"]').click();
  await page.waitForSelector('.history-dialog');
  assert.equal(await page.locator('.history-dialog .post--roll').count(), rollCards);
  assert.equal(await page.locator('.history-dialog .post--choice').count(), 2);
  assert.equal(await page.locator('.history-dialog [data-action="roll"]').count(), 0);
  assert.equal(await page.locator('.history-dialog .dice-table tr.is-hit').count() >= rollCards, true);
  await clip(page, 'desktop-history.png');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });

  await page.locator('.header-actions [data-action="records"]').click();
  await page.waitForSelector('.records-dialog');
  assert.equal(await page.locator('.records-dialog .fact-list li').count() > 0, true);
  assert.equal(
    await page.locator('.records-dialog .record-list__row').count(),
    rollCards + 2,
  );
  await page.locator('.records-dialog [data-action="copy"]').click();
  await page.waitForFunction(() => window.__copiedText.length > 0);
  const copied = await page.evaluate(() => window.__copiedText);
  assert.match(copied, /《本台今晚不播世界末日》V0\.3/u);
  assert.match(copied, /本局事实：/u);
  assert.match(copied, /\[骰点\]/u);
  assert.match(copied, /\[选择\]/u);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.records-dialog [data-action="download"]').click(),
  ]);
  assert.match(download.suggestedFilename(), /V0\.3|v0\.3/u);
  const downloadPath = await download.path();
  const downloaded = readFileSync(downloadPath, 'utf8');
  assert.match(downloaded, /本局事实：/u);
  assert.match(downloaded, /实习证明：/u);
  await clip(page, 'desktop-records.png');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });

  await page.locator('#end-panel [data-action="restart"]').click();
  await page.waitForSelector('.confirm-dialog');
  await page.locator('.confirm-dialog .btn--outline').click();
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });
  assert.equal(await page.locator('#end-panel').count(), 1, '取消新开不应清空本局');
  await page.locator('#end-panel [data-action="restart"]').click();
  await page.waitForSelector('.confirm-dialog');
  await page.locator('.confirm-dialog .btn--danger').click();
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });
  assert.equal(await page.locator('#end-panel').count(), 0);
  assert.equal((await readPending(page)).rollKey, 'D1');
  assert.equal(await page.locator('#story-feed .post--roll').count(), 0);
  assert.equal(await page.locator('#story-feed .post--choice').count(), 0);

  assertNoPageErrors(errors, '桌面正常模式');
  await context.close();
}

async function testRepresentativeRoutes() {
  for (const route of REPRESENTATIVE_ROUTES) {
    const { context, page, errors } = await openPage(browser, {
      query: seedQuery(route.seeds),
    });
    assert.equal(await page.locator('.mode-badge').innerText(), '开发测试');
    assert.equal(await page.locator('#test-panel').count(), 1);
    const expectedKeys = expectedRollKeys(route.seeds);
    const result = await playRoute(page, {
      choice1: route.choice1,
      choice2: route.choice2,
    });
    assert.equal(result.rolls.length, expectedKeys.length, `${route.name} 骰数不匹配`);
    assert.deepEqual(
      result.rolls.map((roll) => roll.key),
      expectedKeys,
      `${route.name} 骰子顺序不匹配`,
    );
    for (const roll of result.rolls) {
      assert.equal(roll.value, route.seeds[roll.key.toLowerCase()], `${route.name} ${roll.key} 预置值不匹配`);
    }
    const proof = (await page.locator('.end-panel__proof-value').innerText()).trim();
    assert.equal(proof, route.proof, `${route.name} 证明状态不匹配`);
    const endingText = (await page.locator('.end-panel__ending').innerText()).trim();
    assert.ok(endingText.includes(route.ending), `${route.name} 末场事件不匹配：${endingText}`);
    if (route.choice2 === 'F-B') {
      const retentionText = squash(await page.locator('.end-panel__retention').innerText());
      assert.ok(retentionText.includes('原始获得'), `${route.name} 结束页缺少原始获得事实`);
      assert.ok(retentionText.includes('未播出的后续'), `${route.name} 结束页缺少未播出的后续`);
      assert.ok(
        retentionText.includes(squash(route.retention)),
        `${route.name} 结束页的素材保留行不匹配`,
      );
    } else {
      assert.equal(await page.locator('.end-panel__retention').count(), 0);
    }
    const feedText = squash(await pageText(page));
    for (const snippet of route.includes) {
      assert.ok(feedText.includes(squash(snippet)), `${route.name} 缺少条件正文：${snippet}`);
    }
    for (const snippet of route.excludes) {
      assert.equal(
        feedText.includes(squash(snippet)),
        false,
        `${route.name} 出现了不该出现的分支：${snippet}`,
      );
    }
    for (const key of expectedKeys) {
      const select = page.locator(`#test-die-${key}`);
      assert.equal(await select.isDisabled(), true, `${route.name} ${key} 投出后应锁定`);
    }
    assert.equal(await page.locator('#end-panel').count(), 1);
    assert.equal(await page.locator('#story-feed .pending').count(), 0);
    await assertNoContinueButtons(page);
    await page.locator('#end-panel').screenshot({ path: resolve(SHOTS, `route-${route.name.replace(/[^A-Za-z0-9]+/g, '-')}.png`) });
    assertNoPageErrors(errors, route.name);
    await context.close();
  }
}

async function testTestModePanel() {
  const { context, page, errors } = await openPage(browser, { query: '?test=1' });
  assert.equal(await page.locator('#test-panel').count(), 1);
  assert.equal(await page.locator('.mode-badge').innerText(), '开发测试');
  assert.deepEqual(
    await page.locator('.dev-select').evaluateAll((elements) => elements.map((element) => element.value)),
    ['', '', '', '', '', ''],
  );
  const values = { d1: 96, d2: 4, d3: 4, d4: 6, d5: 100 };
  for (const [key, value] of Object.entries(values)) {
    await page.locator(`#test-die-${key.toUpperCase()}`).selectOption(String(value));
  }
  assert.deepEqual(
    await page.locator('.dev-field__status').allInnerTexts(),
    ['已指定：96', '已指定：4', '随机', '已指定：4', '已指定：6', '已指定：100'],
  );
  await clip(page, 'desktop-test-panel.png');

  const result = await playRoute(page, { choice1: 'Q', choice2: 'F-B' });
  assert.deepEqual(
    result.rolls.map((roll) => roll.key),
    ['D1', 'D2', 'D3', 'D4', 'D5'],
  );
  assert.equal((await page.locator('.end-panel__ending').innerText()).includes('补办窗口'), true);
  assert.equal(await page.locator('#end-panel').count(), 1);
  assert.equal(await page.locator('#test-die-D2E').isDisabled(), false, '未使用的 D2E 不应被锁');

  await page.locator('#end-panel [data-action="restart"]').click();
  await page.waitForSelector('.confirm-dialog');
  await page.locator('.confirm-dialog .btn--danger').click();
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });
  assert.equal((await readPending(page)).rollKey, 'D1');
  assert.deepEqual(
    await page.locator('.dev-select').evaluateAll((elements) =>
      elements.map((element) => ({ value: element.value, disabled: element.disabled })),
    ),
    [
      { value: '96', disabled: false },
      { value: '4', disabled: false },
      { value: '', disabled: false },
      { value: '4', disabled: false },
      { value: '6', disabled: false },
      { value: '100', disabled: false },
    ],
  );
  await Promise.all([
    page.waitForURL((url) => url.pathname === '/v03.html' && url.search === ''),
    page.locator('.dev-exit').click(),
  ]);
  await page.waitForSelector('#story-feed');
  assert.equal(await page.locator('#test-panel').count(), 0);
  assert.equal(await page.locator('.mode-badge').count(), 0);
  assert.equal((await readPending(page)).rollKey, 'D1');
  assertNoPageErrors(errors, '测试面板');
  await context.close();
}

async function testAutoRoll() {
  const { context, page, errors } = await openPage(browser, {
    query: '?test=1&d1=1&d2=1&d3=1&d4=1&d5=6',
  });
  assert.equal(await page.locator('#auto-roll').isChecked(), false, '自动投骰默认关闭');
  await page.locator('#auto-roll').check();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForSelector('#pending-card[data-pending-kind="choice"][data-choice-id="C1"]', {
    timeout: 5_000,
  });
  assert.equal(await page.locator('#story-feed .post--roll').count(), 2, '自动投骰应完成 D1、D2');
  assert.equal(await page.locator('#story-feed .post--choice').count(), 0, '自动投骰不应自动选择');
  const scrollAfterAuto = await page.evaluate(() => window.scrollY);
  assert.ok(scrollAfterAuto < 300, `向上阅读时不应被强行拉到底部：scrollY=${scrollAfterAuto}`);
  assert.equal(await page.locator('#back-latest').isVisible(), true, '有内容在下方时应出现回到最新');
  await clip(page, 'auto-roll-choice.png');

  await page.locator('#back-latest').click();
  await page.waitForFunction(() => {
    const pending = document.querySelector('#pending-card');
    if (!pending) return false;
    const rect = pending.getBoundingClientRect();
    return rect.top < window.innerHeight && rect.bottom > 0;
  });
  assert.equal(await page.locator('#pending-card').getAttribute('data-choice-id'), 'C1');
  assert.equal(
    await page.waitForFunction(() => document.querySelector('#back-latest').hidden).then(() => true),
    true,
  );

  await page.locator('#pending-card [data-action="choice"][data-option-id="P"]').click();
  await page.waitForSelector('#pending-card[data-pending-kind="choice"][data-choice-id="C2"]', {
    timeout: 5_000,
  });
  assert.equal(await page.locator('#story-feed .post--roll').count(), 4, '选择后应自动投 D3、D4');
  assert.equal(await page.locator('#story-feed .post--choice').count(), 1, 'C2 不应被自动选择');
  await page.locator('#pending-card [data-action="choice"][data-option-id="F-A"]').click();
  await page.waitForSelector('#end-panel', { timeout: 5_000 });
  assert.equal(await page.locator('#story-feed .post--roll').count(), 5);
  assert.equal((await page.locator('.end-panel__proof-value').innerText()).trim(), 'Issued（已生效）');
  assert.equal((await page.locator('.end-panel__ending').innerText()).includes('关于今晚的电话'), true);
  assertNoPageErrors(errors, '自动投骰');
  await context.close();
}

async function testMobileNormal() {
  const { context, page, errors } = await openPage(browser, {
    query: '',
    viewport: { width: 390, height: 844 },
    mobile: true,
  });
  assert.equal(await page.locator('#test-panel').count(), 0);
  assert.equal(await page.locator('.mode-badge').count(), 0);
  assert.equal(await page.locator('.side').isVisible(), false, '手机端正常模式也应隐藏右侧栏');
  assert.equal(await page.locator('.header-actions [data-action="records"]').isVisible(), true);
  await assertNoOverflow(page);
  assert.equal((await pageText(page)).includes('右下角缺个公章。'), true);
  assert.equal(await page.locator('#pending-card .dice-table tbody tr').count(), 3);
  await clip(page, 'mobile-normal-start.png');
  await page.locator('#pending-card [data-action="roll"]').tap();
  await page.waitForFunction(() => document.querySelectorAll('#story-feed .post--roll').length === 1);
  await assertNoOverflow(page);
  assert.equal((await readPending(page)).rollKey, 'D2');
  assert.equal(await page.locator('.post--scene .speech').count() > 0, true);
  await clip(page, 'mobile-normal-rolled.png');
  assertNoPageErrors(errors, '手机端正常模式');
  await context.close();
}

async function testMobile() {
  await testMobileNormal();
  const { context, page, errors } = await openPage(browser, {
    query: '?test=1&d1=30&d2=4&d3=3&d4=1&d5=51',
    viewport: { width: 390, height: 844 },
    mobile: true,
  });
  assert.equal(await page.locator('#test-panel').count(), 1);
  assert.equal(await page.locator('.side').isVisible(), false, '手机端应隐藏右侧记录栏');
  assert.equal(await page.locator('.header-actions [data-action="records"]').isVisible(), true);
  await assertNoOverflow(page);
  await clip(page, 'mobile-start.png');

  const result = await playRoute(page, {
    choice1: 'Q',
    choice2: 'F-B',
    tap: true,
    checkOverflow: true,
  });
  assert.deepEqual(result.rolls.map((roll) => roll.key), ['D1', 'D2', 'D3', 'D4', 'D5']);
  assert.equal((await page.locator('.end-panel__proof-value').innerText()).trim(), 'Issued（已生效）');
  assert.equal((await page.locator('.end-panel__ending').innerText()).includes('有效'), true);
  const fontSize = await page
    .locator('.post--scene .speech')
    .first()
    .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
  assert.ok(fontSize >= 15.5, `手机端对白字号过小：${fontSize}`);
  await assertNoOverflow(page);
  await clip(page, 'mobile-end.png');

  await page.locator('.header-actions [data-action="records"]').tap();
  await page.waitForSelector('.records-dialog');
  assert.equal(await page.locator('.records-dialog .fact-list li').count() > 0, true);
  await clip(page, 'mobile-records.png');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });

  await page.locator('.header-actions [data-action="history"]').tap();
  await page.waitForSelector('.history-dialog');
  assert.equal(await page.locator('.history-dialog .post--choice').count(), 2);
  await clip(page, 'mobile-history.png');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });
  await assertNoOverflow(page);
  assertNoPageErrors(errors, '手机端');
  await context.close();
}

let baseUrl = '';
let browser;
let server;
let serverErrors = [];

async function main() {
  const port = await getFreePort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['tools/serve.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  server.stderr.on('data', (chunk) => serverErrors.push(String(chunk)));
  await waitForServer(`${baseUrl}/v03.html`, server, serverErrors);

  browser = await chromium.launch({
    headless: true,
    executablePath: findBrowser(),
  });

  const started = Date.now();
  console.log(`静态服务器：${baseUrl}`);
  console.log('1/6 桌面正常模式（连续追加、刷新、历史、记录、复制、下载、新开确认）…');
  await testNormalDesktop();
  console.log('   通过');
  console.log('2/6 八条代表性路线与全部结局（含两种特殊负责人、所有证明状态）…');
  await testRepresentativeRoutes();
  console.log(`   通过；${REPRESENTATIVE_ROUTES.length} 条`);
  console.log('3/6 测试模式面板、新开一局保留预置、退出测试…');
  await testTestModePanel();
  console.log('   通过');
  console.log('4/6 自动投骰与向上阅读不被强制滚动…');
  await testAutoRoll();
  console.log('   通过');
  console.log('5/6 手机 390×844 正常模式与测试模式触摸完整游玩…');
  await testMobile();
  console.log('   通过');
  console.log(`6/6 完成。真实浏览器交互检查用时 ${((Date.now() - started) / 1000).toFixed(1)} 秒。`);
}

try {
  await main();
} catch (error) {
  console.error('浏览器检查失败：');
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  if (server && server.exitCode == null) {
    server.kill();
    await delay(150);
  }
}
