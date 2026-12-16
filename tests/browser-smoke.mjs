#!/usr/bin/env node
/**
 * 真实浏览器交互测试（Playwright Core + 本机已安装的 Chrome / Edge）。
 *
 * 覆盖：
 * - 正常模式：点击/键盘推进、真实随机骰点、刷新不重投、历史回看、重开
 * - 测试模式：面板指定骰点、URL 预置骰点、独立存档、正确抵达指定路线
 * - 手机视口：触摸完成一局、横向无溢出、本局记录与回看
 *
 * 运行前：npm install
 * 运行：npm run test:browser
 * 如浏览器不在默认位置：设置环境变量 CHROME_PATH。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = resolve(ROOT, 'docs/screenshots');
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
      // 服务器尚未就绪，继续等。
    }
    await delay(120);
  }
  throw new Error(`静态服务器在 15 秒内没有就绪：${url}`);
}

async function phaseName(page) {
  return page.locator('#story-sheet').getAttribute('data-phase');
}

async function readDice(page) {
  return page.locator('.dice-cell__value').allInnerTexts();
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

async function openPage(browser, {
  path = '/',
  viewport = { width: 1440, height: 1000 },
  mobile = false,
} = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: mobile,
    hasTouch: mobile,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(`PAGEERROR ${error.message}`));
  await page.goto(baseUrl + path, { waitUntil: 'networkidle' });
  await page.waitForSelector('#story-sheet');
  return { context, page, errors };
}

function assertNoPageErrors(errors, label) {
  assert.deepEqual(errors, [], `${label} 出现浏览器错误`);
}

/**
 * 从当前画面一路走到暂停页。
 * 每次遇到骰表都必须点击一次“掷骰”；投完会断言同一颗骰不能再次投掷。
 */
async function playToPause(page, {
  optionIndex = 0,
  tap = false,
  reloadOnRoll = [],
  hooks = {},
  checkOverflow = false,
} = {}) {
  const rolls = [];
  const choices = [];
  let advances = 0;

  async function activate(locator) {
    if (tap) await locator.tap();
    else await locator.click();
  }

  for (let guard = 0; guard < 300; guard += 1) {
    const phase = await phaseName(page);
    if (phase === 'paused') return { rolls, choices, advances };
    if (checkOverflow) await assertNoOverflow(page);

    const rollButton = page.locator('[data-action="roll"]');
    if (await rollButton.count()) {
      const rollNumber = rolls.length + 1;
      if (hooks.beforeRoll) await hooks.beforeRoll({ page, rollNumber, phase });
      await activate(rollButton);
      const readout = (await page.locator('.roll-readout').innerText()).replace(/\s+/g, ' ').trim();
      const match = readout.match(/^1D(\d+)\s*→\s*(\d+)$/);
      assert.ok(match, `掷骰读数格式异常：${readout}`);
      const roll = { die: Number(match[1]), value: Number(match[2]) };
      rolls.push(roll);
      assert.equal(
        await page.locator('[data-action="roll"]').count(),
        0,
        '骰点确定后不应还留着“掷骰”按钮',
      );
      const shownDice = await readDice(page);
      assert.equal(shownDice[rollNumber - 1], String(roll.value), '侧栏骰点应与主画面一致');

      if (hooks.afterRoll) await hooks.afterRoll({ page, rollNumber, phase, roll });

      if (reloadOnRoll.includes(rollNumber)) {
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForSelector('#story-sheet');
        assert.equal(await phaseName(page), phase, '刷新后阶段不应变化');
        assert.equal(
          (await page.locator('.roll-readout').innerText()).replace(/\s+/g, ' ').trim(),
          readout,
          '刷新后已投出的骰点不应变化',
        );
        assert.equal(
          await page.locator('[data-action="roll"]').count(),
          0,
          '刷新后不能重投同一颗骰',
        );
      }
      continue;
    }

    const choiceButtons = page.locator('.choice');
    if (await choiceButtons.count()) {
      assert.equal(await choiceButtons.count(), 2, '每个事件应只给出两个追踪方向');
      if (hooks.beforeChoice) await hooks.beforeChoice({ page, phase });
      const label = (await choiceButtons.nth(optionIndex).innerText()).replace(/\s+/g, ' ').trim();
      choices.push(label);
      await activate(choiceButtons.nth(optionIndex));
      continue;
    }

    const advanceButton = page.locator('[data-action="advance"]');
    if (await advanceButton.count()) {
      await activate(advanceButton);
      advances += 1;
      if (hooks.afterAdvance) await hooks.afterAdvance({ page, phase });
      continue;
    }

    throw new Error(`流程卡在未知阶段：${phase}`);
  }
  throw new Error('超过 300 步仍未抵达暂停页');
}

async function closeDialog(page) {
  await page.locator('.dialog-close').click();
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });
}

async function openHistoryFromHeader(page, { tap = false } = {}) {
  const button = page.locator('.header-actions [data-action="history"]');
  if (tap) await button.tap();
  else await button.click();
  await page.waitForSelector('.history-dialog');
}

async function readPauseFacts(page) {
  return {
    code: (await page.locator('.pause__code').innerText()).trim(),
    title: (await page.locator('.pause__subtitle').innerText()).trim(),
  };
}

let baseUrl = '';
let browser;
let server;
let serverErrors = [];

async function testNormalDesktop() {
  const { context, page, errors } = await openPage(browser, { path: '/' });

  assert.equal(await page.locator('.mode-badge').count(), 0, '正常模式不应显示测试标记');
  assert.equal(await page.locator('#test-panel').count(), 0, '正常模式不应出现测试面板');
  assert.equal((await page.locator('.title').innerText()).trim(), '本台今晚不播世界末日');
  assert.equal(await phaseName(page), 'prologue');
  assert.equal(await page.locator('.beats .beat').count(), 1);
  assert.equal(await page.locator('[data-action="records"]').isVisible(), false, '桌面端应使用右侧记录栏而非按钮');
  await assertNoOverflow(page);
  await page.screenshot({ path: resolve(SHOTS, 'desktop-start.png') });

  // 点击正文与键盘都可以逐条继续。
  await page.locator('#story-sheet .beat').first().click();
  assert.equal(await page.locator('.beats .beat').count(), 2, '点击正文应推进一条');
  await page.evaluate(() => { document.activeElement?.blur(); });
  await page.keyboard.press('Space');
  assert.equal(await page.locator('.beats .beat').count(), 3, '空格应推进一条');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.beats .beat').count(), 4, '右方向键应推进一条');

  // 确认弹窗：取消不应清空，确认才重新开始。
  const restartInRail = page.locator('.rundown [data-action="restart"]');
  await restartInRail.click();
  await page.waitForSelector('.confirm-dialog');
  await page.locator('.confirm-dialog .btn--outline').click();
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });
  assert.equal(await page.locator('.beats .beat').count(), 4, '取消重新开始不应改变进度');
  await restartInRail.click();
  await page.waitForSelector('.confirm-dialog');
  await page.locator('.confirm-dialog .btn--danger').click();
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });
  assert.equal(await phaseName(page), 'prologue');
  assert.equal(await page.locator('.beats .beat').count(), 1, '确认重新开始后应回到第一格');
  assert.deepEqual(await readDice(page), ['—', '—', '—']);

  let shotBefore = false;
  let shotAfter = false;
  let shotChoice = false;
  const result = await playToPause(page, {
    optionIndex: 0,
    reloadOnRoll: [1, 2, 3],
    hooks: {
      beforeRoll: async ({ page: current, rollNumber }) => {
        if (rollNumber === 1) {
          shotBefore = true;
          await current.screenshot({ path: resolve(SHOTS, 'desktop-roll-before.png') });
        }
      },
      afterRoll: async ({ page: current, rollNumber }) => {
        if (rollNumber === 1) {
          shotAfter = true;
          await current.screenshot({ path: resolve(SHOTS, 'desktop-roll-after.png') });
        }
      },
      beforeChoice: async ({ page: current }) => {
        if (!shotChoice) {
          shotChoice = true;
          await current.screenshot({ path: resolve(SHOTS, 'desktop-choice.png') });
        }
      },
    },
  });

  assert.equal(shotBefore && shotAfter && shotChoice, true);
  assert.deepEqual(result.rolls.map((roll) => roll.die), [100, 6, 6], '正常模式应依次投 1D100、1D6、1D6');
  assert.equal(result.rolls[0].value >= 1 && result.rolls[0].value <= 100, true, '1D100 结果应在 1–100');
  assert.equal(result.rolls[1].value >= 1 && result.rolls[1].value <= 6, true, '第二个骰点应在 1–6');
  assert.equal(result.rolls[2].value >= 1 && result.rolls[2].value <= 6, true, '第三个骰点应在 1–6');
  assert.equal(await page.locator('.pause__title').innerText(), '本集暂停');
  assert.equal(await page.locator('.pause .journey__item').count(), 4);
  assert.equal((await page.locator('.pause__code').innerText()).startsWith('分镜编号：'), true);
  await page.screenshot({ path: resolve(SHOTS, 'desktop-pause.png'), fullPage: true });

  // 历史回看：3 次骰点、1 次选择，且每个骰点有对应命中行。
  await openHistoryFromHeader(page);
  assert.equal(await page.locator('.history-entry--roll').count(), 3);
  assert.equal(await page.locator('.history-entry--choice').count(), 1);
  assert.ok(await page.locator('.history-entry--beat').count() > 20);
  const historyText = await page.locator('.history-list').innerText();
  assert.match(historyText, /玩家选择/);
  assert.equal(historyText.includes('掷骰'), false, '历史中不应出现可操作按钮');
  await page.screenshot({ path: resolve(SHOTS, 'history.png') });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });
  assert.equal(await page.locator('.rundown').isVisible(), false, '暂停页右侧记录栏应隐藏，避免重复');

  // 暂停页的新开一局。
  await page.locator('.pause__actions [data-action="restart-now"]').click();
  assert.equal(await phaseName(page), 'prologue');
  assert.equal(await page.locator('.beats .beat').count(), 1);
  assert.deepEqual(await readDice(page), ['—', '—', '—']);
  assert.equal(await page.locator('.rundown').isVisible(), true);
  assert.equal(await page.locator('#test-panel').count(), 0);

  assertNoPageErrors(errors, '桌面正常模式');
  await context.close();
  return result;
}

async function testDeterministicBranches() {
  const cases = [
    {
      seeds: 'd100=1&d6a=1&d6b=1',
      optionIndex: 0,
      code: '分镜编号：A / A1 / A1-P / A1-P1',
      title: '《打个商量》',
      label: 'A1-P1《打个商量》',
    },
    {
      seeds: 'd100=55&d6a=6&d6b=4',
      optionIndex: 1,
      code: '分镜编号：B / B2 / B2-Q / B2-Q2',
      title: '《台长的台长》',
      label: 'B2-Q2《台长的台长》',
    },
    {
      seeds: 'd100=56&d6a=6&d6b=4',
      optionIndex: 0,
      code: '分镜编号：C / C2 / C2-P / C2-P2',
      title: '《请勿换台》',
      label: 'C2-P2《请勿换台》',
    },
    {
      seeds: 'd100=100&d6a=4&d6b=1',
      optionIndex: 1,
      code: '分镜编号：D / D2 / D2-Q / D2-Q1',
      title: '《你来面试啊》',
      label: 'D2-Q1《你来面试啊》',
    },
  ];

  for (const item of cases) {
    const { context, page, errors } = await openPage(browser, {
      path: `/?test=1&${item.seeds}`,
    });
    assert.equal(await page.locator('.mode-badge').innerText(), '开发测试');
    assert.deepEqual(
      await page.locator('.dev-select').evaluateAll((elements) => elements.map((element) => element.value)),
      item.seeds.split('&').map((part) => part.split('=')[1]),
      'URL 预置骰点应显示在测试面板',
    );
    const result = await playToPause(page, { optionIndex: item.optionIndex });
    assert.deepEqual(result.rolls.map((roll) => roll.die), [100, 6, 6]);
    const facts = await readPauseFacts(page);
    assert.equal(facts.code, item.code, `${item.label} 路线编号不匹配`);
    assert.equal(facts.title, item.title, `${item.label} 片段标题不匹配`);
    assert.equal(await page.locator('.pause .journey__item').count(), 4);
    assert.equal(await page.locator('.test-preset').count(), 0, '投骰结束后不应残留可操作的测试预置提示');
    assertNoPageErrors(errors, item.label);
    await context.close();
  }
  return cases.length;
}

async function testTestModePanel() {
  const { context, page, errors } = await openPage(browser, { path: '/?test=1' });
  assert.equal(await page.locator('#test-panel').count(), 1);
  assert.equal(await page.locator('.mode-badge').innerText(), '开发测试');
  assert.deepEqual(await page.locator('.dev-select').evaluateAll((els) => els.map((el) => el.value)), ['', '', '']);

  await page.locator('#test-die-0').selectOption('96');
  await page.locator('#test-die-1').selectOption('4');
  await page.locator('#test-die-2').selectOption('6');
  assert.deepEqual(
    await page.locator('.dev-field__status').allInnerTexts(),
    ['已指定：96', '已指定：4', '已指定：6'],
  );
  await page.screenshot({ path: resolve(SHOTS, 'desktop-test-mode.png') });

  let sawPreset = false;
  const result = await playToPause(page, {
    optionIndex: 1,
    hooks: {
      beforeRoll: async ({ page: current, rollNumber }) => {
        if (rollNumber === 1) {
          sawPreset = true;
          assert.match(await current.locator('.test-preset').innerText(), /测试预置：96/);
        }
      },
    },
  });
  assert.equal(sawPreset, true);
  assert.deepEqual(result.rolls.map((roll) => roll.value), [96, 4, 6]);
  const facts = await readPauseFacts(page);
  assert.equal(facts.code, '分镜编号：D / D2 / D2-Q / D2-Q2');
  assert.equal(facts.title, '《最后一班岗》');
  assert.deepEqual(
    await page.locator('.dev-select').evaluateAll((els) => els.map((el) => ({ value: el.value, disabled: el.disabled }))),
    [
      { value: '96', disabled: true },
      { value: '4', disabled: true },
      { value: '6', disabled: true },
    ],
  );

  await page.locator('.pause__actions [data-action="restart-now"]').click();
  assert.equal(await phaseName(page), 'prologue');
  assert.deepEqual(
    await page.locator('.dev-select').evaluateAll((els) => els.map((el) => ({ value: el.value, disabled: el.disabled }))),
    [
      { value: '96', disabled: false },
      { value: '4', disabled: false },
      { value: '6', disabled: false },
    ],
    '新开一局后测试指定值保留，且可以重新指定',
  );

  // 退出测试应回到正常模式，且看不到测试存档的进度。
  await Promise.all([
    page.waitForURL((url) => url.pathname === '/' && url.search === ''),
    page.locator('.dev-exit').click(),
  ]);
  await page.waitForSelector('#story-sheet');
  assert.equal(await page.locator('#test-panel').count(), 0);
  assert.equal(await page.locator('.mode-badge').count(), 0);
  assert.equal(await phaseName(page), 'prologue');
  assert.deepEqual(await readDice(page), ['—', '—', '—']);

  assertNoPageErrors(errors, '测试面板');
  await context.close();
  return result;
}

async function testMobile() {
  const { context, page, errors } = await openPage(browser, {
    path: '/',
    viewport: { width: 390, height: 844 },
    mobile: true,
  });
  assert.equal(await page.locator('#test-panel').count(), 0);
  assert.equal(await page.locator('.mode-badge').count(), 0);
  assert.equal(await page.locator('[data-action="records"]').isVisible(), true);
  assert.equal(await page.locator('.rundown').isVisible(), false, '手机端应隐藏右侧记录栏');
  await assertNoOverflow(page);
  await page.screenshot({ path: resolve(SHOTS, 'mobile-start.png') });

  const before = await page.locator('.beats .beat').count();
  await page.locator('#story-sheet .beat').first().tap();
  assert.equal(await page.locator('.beats .beat').count(), before + 1, '触摸正文应推进一条');

  let tappedChoice = false;
  const result = await playToPause(page, {
    optionIndex: 0,
    tap: true,
    checkOverflow: true,
    hooks: {
      beforeChoice: async ({ page: current }) => {
        tappedChoice = true;
        await current.screenshot({ path: resolve(SHOTS, 'mobile-choice.png') });
      },
    },
  });
  assert.equal(tappedChoice, true);
  assert.deepEqual(result.rolls.map((roll) => roll.die), [100, 6, 6]);
  assert.equal(await page.locator('.pause__title').innerText(), '本集暂停');
  assert.equal(await page.locator('.pause .journey__item').count(), 4);
  await page.screenshot({ path: resolve(SHOTS, 'mobile-pause.png'), fullPage: true });

  const pause = await readPauseFacts(page);
  await page.locator('[data-action="records"]').tap();
  await page.waitForSelector('.records-dialog');
  assert.equal(await page.locator('.records-dialog .dice-cell__value').count(), 3);
  const values = await page.locator('.records-dialog .dice-cell__value').allInnerTexts();
  assert.deepEqual(values, result.rolls.map((roll) => String(roll.value)));
  assert.ok(await page.locator('.records-dialog .rundown-facts li').count() >= 1);
  await page.screenshot({ path: resolve(SHOTS, 'mobile-record.png') });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });

  await openHistoryFromHeader(page, { tap: true });
  assert.equal(await page.locator('.history-entry--roll').count(), 3);
  assert.equal(await page.locator('.history-entry--choice').count(), 1);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.sheet-dialog', { state: 'detached' });

  assert.equal((await readPauseFacts(page)).code, pause.code);
  assertNoPageErrors(errors, '手机端');
  await context.close();
  return result;
}

async function main() {
  const port = await getFreePort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['tools/serve.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  server.stderr.on('data', (chunk) => serverErrors.push(String(chunk)));
  await waitForServer(`${baseUrl}/`, server, serverErrors);

  browser = await chromium.launch({
    headless: true,
    executablePath: findBrowser(),
  });

  const started = Date.now();
  console.log(`静态服务器：${baseUrl}`);
  console.log('1/5 桌面正常模式（真实随机、点击/键盘推进、刷新、历史、重开）…');
  const normal = await testNormalDesktop();
  console.log(`   通过；骰点 ${normal.rolls.map((roll) => roll.value).join(' / ')}，共 ${normal.advances} 次继续`);

  console.log('2/5 测试模式 URL 预置骰点的四条跨新闻分支…');
  const branchCount = await testDeterministicBranches();
  console.log(`   通过；${branchCount} 条路线均抵达正确的独立暂停片段`);

  console.log('3/5 测试模式面板指定骰点、独立存档、新开一局与退出测试…');
  await testTestModePanel();
  console.log('   通过');

  console.log('4/5 手机视口 390×844 触摸完整游玩…');
  const mobile = await testMobile();
  console.log(`   通过；骰点 ${mobile.rolls.map((roll) => roll.value).join(' / ')}`);

  console.log(`5/5 完成。真实浏览器交互检查用时 ${((Date.now() - started) / 1000).toFixed(1)} 秒。`);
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
