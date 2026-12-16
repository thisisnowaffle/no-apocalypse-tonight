import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createGame,
  initialState,
  isValidState,
  normalizeTestDice,
  TEST_DICE_SPECS,
  applyRoll,
} from '../src/core/v03-world.js';
import { createMemoryStorage, saveKeyFor, SAVE_FORMAT } from '../src/core/save.js';
import { createCryptoRng } from '../src/core/dice.js';
import { buildTranscript } from '../src/ui/v03-export.js';
import { PROJECT_ROOT } from '../tools/import-v03.mjs';
import { story, routeSpec } from './v03-helpers.mjs';

const FIXED_NOW = 1_700_000_000_000;

function makeGame({
  mode = 'test',
  testDice = { D1: 1, D2: 1, D2E: 1, D3: 1, D4: 1, D5: 1 },
  storage = createMemoryStorage(),
  fresh = true,
  rng = () => {
    throw new Error('测试模式指定了骰点，不应该调用随机源');
  },
  now = () => FIXED_NOW,
} = {}) {
  return createGame({ story, mode, testDice, storage, fresh, rng, now });
}

function reloadTestGame(storage) {
  return createGame({
    story,
    mode: 'test',
    storage,
    fresh: false,
    rng: () => {
      throw new Error('刷新恢复时不应该调用随机源');
    },
    now: () => FIXED_NOW,
  });
}

test('新开局直接展示 O00 全文并停在 D1 骰表；没有逐句推进接口', () => {
  const game = makeGame({ mode: 'normal', testDice: null, rng: () => 1 });
  assert.equal(game.state.step, 'D1');
  assert.equal(game.pending().kind, 'roll');
  assert.equal(game.pending().rollKey, 'D1');
  assert.equal(game.state.feed.length, 1);
  assert.equal(game.state.feed[0].step, 'O00');
  assert.equal(game.state.feed[0].segments[0].id, 'O00');
  assert.equal(game.state.feed[0].segments[0].text.includes('右下角缺个公章。'), true);
  assert.equal(game.state.rolls.D1, null);
  assert.equal(game.state.mood, null);
  assert.equal('advance' in game, false);
  assert.equal('reveal' in game.state, false);
});

test('一次投骰后自动追加整段节点，直到下一次必须决定', () => {
  const game = makeGame({ testDice: { D1: 1, D2: 1, D3: 1, D4: 1, D5: 6 } });
  const first = game.roll();
  assert.equal(first.value, 1);
  assert.equal(game.state.mood, 'Mild');
  assert.equal(game.state.step, 'D2');
  assert.deepEqual(
    game.state.feed.map((entry) => entry.step ?? entry.rollKey),
    ['O00', 'D1', 'O1', 'O01'],
  );
  assert.equal(game.pending().kind, 'roll');
  assert.equal(game.pending().rollKey, 'D2');

  const second = game.roll();
  assert.equal(second.value, 1);
  assert.equal(game.state.boss, 'Sponsor');
  assert.equal(game.state.step, 'C1');
  assert.equal(game.state.feed.at(-1).step, 'H1');
  assert.equal(game.pending().kind, 'choice');
  assert.equal(game.pending().choiceId, 'C1');
});

test('D1 的 1/30/31/80/81/100 边界分别进入三种情绪与对应开场', () => {
  for (const [value, mood, node] of [
    [1, 'Mild', 'O1'],
    [30, 'Mild', 'O1'],
    [31, 'Angry', 'O2'],
    [80, 'Angry', 'O2'],
    [81, 'Desperate', 'O3'],
    [100, 'Desperate', 'O3'],
  ]) {
    const game = makeGame({ testDice: { D1: value, D2: 1, D3: 1, D4: 1, D5: 1 } });
    assert.equal(game.roll().value, value);
    assert.equal(game.state.mood, mood);
    assert.equal(game.state.feed.some((entry) => entry.step === node), true);
    assert.equal(game.state.step, 'D2');
  }
});

test('D2=10 只显示并等待 D2E；D2E=1 才插入楼主发言，D2E=2 没有该发言', () => {
  const h3Game = makeGame({
    testDice: { D1: 1, D2: 10, D2E: 1, D3: 1, D4: 1, D5: 1 },
  });
  h3Game.roll();
  h3Game.roll();
  assert.equal(h3Game.state.step, 'D2E');
  assert.equal(h3Game.state.boss, null);
  assert.equal(h3Game.pending().kind, 'roll');
  assert.equal(h3Game.pending().rollKey, 'D2E');
  assert.equal(h3Game.state.feed.some((entry) => entry.kind === 'scene' && entry.step === 'H3'), false);
  h3Game.roll();
  assert.equal(h3Game.state.boss, 'Chair');
  assert.equal(h3Game.state.step, 'C1');
  assert.equal(h3Game.state.feed.at(-1).step, 'H3');
  assert.deepEqual(
    h3Game.state.feed.at(-1).segments.slice(0, 2).map((segment) => segment.id),
    ['H3-preface', 'H3'],
  );
  assert.equal(h3Game.state.feed.at(-1).segments[0].text, '【楼主】台长，你办公室那把椅子到底值多少钱啊。');

  const h4Game = makeGame({
    testDice: { D1: 1, D2: 10, D2E: 2, D3: 1, D4: 1, D5: 1 },
  });
  h4Game.roll();
  h4Game.roll();
  h4Game.roll();
  assert.equal(h4Game.state.boss, 'Viewer');
  assert.equal(h4Game.state.feed.at(-1).step, 'H4');
  assert.equal(
    h4Game.state.feed.at(-1).segments.some((segment) => segment.id === 'H3-preface'),
    false,
  );
  assert.equal(
    h4Game.state.feed.some((entry) =>
      entry.kind === 'scene' && entry.segments.some((segment) => segment.text.includes('【楼主】')),
    ),
    false,
  );
});

test('刷新恢复：骰点、选择、正文与事实完全一致，不重投、不重复追加', () => {
  const storage = createMemoryStorage();
  let game = makeGame({
    testDice: { D1: 1, D2: 1, D3: 1, D4: 1, D5: 6 },
    storage,
  });
  const refresh = () => {
    const reloaded = reloadTestGame(storage);
    assert.deepEqual(reloaded.state, game.state);
    assert.equal(reloaded.loadIssue, null);
    game = reloaded;
  };

  refresh();
  game.roll();
  refresh();
  assert.equal(game.state.rolls.D1.value, 1);
  game.roll();
  refresh();
  assert.equal(game.state.rolls.D2.value, 1);
  assert.equal(game.choose('C1', 'P'), true);
  refresh();
  assert.equal(game.state.path, 'P');
  game.roll();
  refresh();
  assert.equal(game.state.rolls.D3.value, 1);
  game.roll();
  refresh();
  assert.equal(game.state.material, 'M01');
  assert.deepEqual(game.state.facts, ['前台长取得兼职试工费']);
  assert.equal(game.choose('C2', 'F-A'), true);
  refresh();
  game.roll();
  refresh();
  assert.equal(game.state.ending, 'FA2');
  assert.equal(game.state.proof, 'Issued');
  assert.equal(game.state.step, 'END');
  assert.equal(game.pending().kind, 'end');
  assert.deepEqual(
    game.state.facts,
    ['前台长取得兼职试工费', '前台长兼职商演增加', '新增来电者成为下一集线索。'],
  );
  const feedLength = game.state.feed.length;
  refresh();
  assert.equal(game.state.feed.length, feedLength);
  assert.equal(game.roll(), null, '结束页不能再次投骰');
  assert.equal(game.choose('C1', 'P'), false);
});

test('正常模式与测试模式各自存档，坏档会被安全丢弃', () => {
  const storage = createMemoryStorage();
  const testGame = makeGame({
    testDice: { D1: 1, D2: 1, D3: 1, D4: 1, D5: 6 },
    storage,
  });
  testGame.roll();
  const testState = structuredClone(testGame.state);

  const normalGame = createGame({
    story,
    mode: 'normal',
    storage,
    fresh: false,
    rng: () => 3,
    now: () => FIXED_NOW,
  });
  assert.equal(normalGame.state.mode, 'normal');
  assert.equal(normalGame.state.step, 'D1');
  assert.equal(normalGame.state.feed.length, 1);
  assert.notEqual(testGame.saveKey, normalGame.saveKey);
  assert.equal(testGame.saveKey, saveKeyFor('v0.3', 'test'));
  assert.equal(normalGame.saveKey, saveKeyFor('v0.3', 'normal'));
  assert.deepEqual(reloadTestGame(storage).state, testState);

  const invalidKey = saveKeyFor('v0.3', 'normal');
  const badState = structuredClone(normalGame.state);
  badState.feed.push(structuredClone(badState.feed[0]));
  const badStorage = createMemoryStorage({
    [invalidKey]: JSON.stringify({ format: SAVE_FORMAT, savedAt: 'x', state: badState }),
  });
  const recovered = createGame({
    story,
    mode: 'normal',
    storage: badStorage,
    fresh: false,
    rng: () => 1,
    now: () => FIXED_NOW,
  });
  assert.equal(recovered.loadIssue, 'invalid-state');
  assert.equal(recovered.state.feed.length, 1);
  assert.equal(recovered.state.step, 'D1');

  const corruptStorage = createMemoryStorage({ [invalidKey]: '{not json' });
  const corrupt = createGame({
    story,
    mode: 'normal',
    storage: corruptStorage,
    fresh: false,
    rng: () => 1,
    now: () => FIXED_NOW,
  });
  assert.equal(corrupt.loadIssue, 'corrupt');
  assert.equal(corrupt.state.step, 'D1');
});

test('状态校验拒绝被手改的骰点、追加的重复正文和模式错配', () => {
  const game = makeGame({
    testDice: { D1: 1, D2: 1, D3: 1, D4: 1, D5: 6 },
  });
  game.roll();
  game.roll();
  game.choose('C1', 'P');
  game.roll();
  game.roll();
  game.choose('C2', 'F-A');
  assert.equal(isValidState(story, game.state, 'test'), true);

  const tamperedRoll = structuredClone(game.state);
  tamperedRoll.rolls.D1.value = 90;
  assert.equal(isValidState(story, tamperedRoll, 'test'), false);

  const tamperedFeed = structuredClone(game.state);
  tamperedFeed.feed.push(structuredClone(tamperedFeed.feed[0]));
  assert.equal(isValidState(story, tamperedFeed, 'test'), false);

  const wrongMode = structuredClone(game.state);
  wrongMode.mode = 'normal';
  assert.equal(isValidState(story, wrongMode, 'test'), false);

  const wrongStep = structuredClone(game.state);
  wrongStep.step = 'C1';
  assert.equal(isValidState(story, wrongStep, 'test'), false);
});

test('测试骰点：只允许未投位置、在合法范围内、正常模式不可使用', () => {
  assert.deepEqual(
    TEST_DICE_SPECS.map((spec) => [spec.key, spec.sides]),
    [['D1', 100], ['D2', 10], ['D2E', 2], ['D3', 6], ['D4', 6], ['D5', 100]],
  );
  const game = makeGame({ testDice: { D1: 2, D2: 1, D3: 1, D4: 1, D5: 1 } });
  assert.equal(game.setTestDie('D1', 0), false);
  assert.equal(game.setTestDie('D1', 101), false);
  assert.equal(game.setTestDie('D1', 1.5), false);
  assert.equal(game.setTestDie('D2', 11), false);
  assert.equal(game.setTestDie('D2E', 3), false);
  assert.equal(game.setTestDie('D3', 7), false);
  assert.equal(game.setTestDie('NOPE', 1), false);
  assert.equal(game.setTestDie('D1', 50), true);
  assert.equal(game.state.testDice.D1, 50);
  assert.equal(game.setTestDie('D1', null), true);
  assert.equal(game.state.testDice.D1, null);
  game.setTestDie('D1', 30);
  game.roll();
  assert.equal(game.state.rolls.D1.value, 30);
  assert.equal(game.setTestDie('D1', 31), false, '已投出的骰点不能再改');
  assert.equal(game.setTestDie('D2', 2), true);
  assert.equal(normalizeTestDice([1, 11, 0, 4, 5, 99]).D2, null);
  assert.equal(normalizeTestDice([1, 11, 0, 4, 5, 99]).D3, 4);

  const normal = createGame({
    story,
    mode: 'normal',
    storage: createMemoryStorage(),
    fresh: true,
    rng: () => 1,
    now: () => FIXED_NOW,
  });
  assert.equal(normal.setTestDie('D1', 50), false);
  assert.equal(normal.state.testDice.D1, null);
  assert.equal(normal.roll().value, 1);
});

test('重新开始清空本局，并保留测试模式里预置的骰点', () => {
  const spec = routeSpec({
    moodRef: 'O2',
    bossRef: 'H2',
    path: 'Q',
    eventRef: 'Q1',
    outcomeRef: 'Q1-b',
    broadcast: 'F-B',
    endingRef: 'FB1',
  });
  const presets = { ...spec.dice };
  const game = makeGame({ testDice: presets });
  for (let guard = 0; guard < 40; guard += 1) {
    const pending = game.pending();
    if (pending.kind === 'end') break;
    if (pending.kind === 'roll') assert.ok(game.roll());
    if (pending.kind === 'choice') {
      const optionId = pending.choiceId === 'C1' ? spec.choices.C1 : spec.choices.C2;
      assert.equal(game.choose(pending.choiceId, optionId), true);
    }
  }
  assert.equal(game.state.step, 'END');
  assert.equal(game.state.feed.length > 1, true);
  game.restart();
  assert.equal(game.state.step, 'D1');
  assert.equal(game.state.feed.length, 1);
  assert.deepEqual(game.state.rolls, { D1: null, D2: null, D2E: null, D3: null, D4: null, D5: null });
  assert.deepEqual(game.state.choices, { C1: null, C2: null });
  assert.deepEqual(game.state.facts, []);
  assert.equal(game.state.mood, null);
  assert.equal(game.state.proof, 'Pending');
  assert.deepEqual(game.state.testDice, normalizeTestDice(presets));
});

test('导出记录包含完整剧情、骰点、选择、证明状态与事实', () => {
  const spec = routeSpec({
    moodRef: 'O3',
    bossRef: 'H4',
    path: 'Q',
    eventRef: 'Q2',
    outcomeRef: 'Q2-a',
    broadcast: 'F-B',
    endingRef: 'FB2',
  });
  const game = makeGame({ testDice: spec.dice });
  for (let guard = 0; guard < 40; guard += 1) {
    const pending = game.pending();
    if (pending.kind === 'end') break;
    if (pending.kind === 'roll') game.roll();
    if (pending.kind === 'choice') {
      game.choose(pending.choiceId, pending.choiceId === 'C1' ? spec.choices.C1 : spec.choices.C2);
    }
  }
  const transcript = buildTranscript(story, game.state, { mode: 'test' });
  assert.match(transcript, /右下角缺个公章。/u);
  assert.match(transcript, /\[骰点\] 临时工此时的心情 · D1 · 1D100 → \d+/u);
  assert.match(transcript, /\[选择\] 今晚播什么？ → F-B：/u);
  assert.match(transcript, /素材：一盒过期降雨、投诉人采访。/u);
  assert.match(transcript, /实习证明：Unusual（已生效但发生身份异常）/u);
  assert.match(transcript, /属于候任台长培训的真实证明生成/u);
  assert.match(transcript, /并不满足原本普通实习的材料要求。/u);
  assert.match(transcript, /模式：开发测试/u);
  assert.equal(transcript.includes('material ='), false);
});

test('引擎只通过 Web Crypto 产生未预置的骰点，源码中没有 Math.random 兜底', () => {
  const rng = createCryptoRng();
  for (let index = 0; index < 200; index += 1) {
    const value = rng(100);
    assert.ok(Number.isInteger(value) && value >= 1 && value <= 100);
  }
  const source = readFileSync(resolve(PROJECT_ROOT, 'src/core/v03-world.js'), 'utf8');
  assert.equal(source.includes('Math.random'), false);
  const diceSource = readFileSync(resolve(PROJECT_ROOT, 'src/core/dice.js'), 'utf8');
  assert.equal(diceSource.includes('Math.random'), false);
});

test('非法骰点被纯函数直接拒绝，不会写入状态', () => {
  const state = initialState(story, 'normal', { now: FIXED_NOW });
  assert.throws(() => applyRoll(story, state, 0), /不在/);
  assert.throws(() => applyRoll(story, state, 101), /不在/);
  assert.equal(state.rolls.D1, null);
});
