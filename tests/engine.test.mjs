import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { story, makeTestGame, simulateRoute, advanceUntil, createGame, createMemoryStorage } from './helpers.mjs';
import {
  isValidState,
  applyAdvance,
  applyRoll,
  applySetTestDie,
  initialState,
  TEST_DICE_SIDES,
} from '../src/core/world.js';
import { createCryptoRng, rollDie } from '../src/core/dice.js';
import { saveKeyFor } from '../src/core/save.js';
import { PHASE } from '../src/core/scheduler.js';
import { PROJECT_ROOT } from '../tools/import-v02.mjs';

function reloadTestGame(storage, now = () => 1_700_000_000_000) {
  return createGame({
    story,
    mode: 'test',
    storage,
    fresh: false,
    rng: () => { throw new Error('刷新恢复时不应该调用随机源'); },
    now,
  });
}

test('随机投骰使用 Web Crypto，范围正确，且没有 Math.random 假随机分支', () => {
  const rng = createCryptoRng();
  const seen = new Set();
  for (let i = 0; i < 3000; i += 1) {
    const value = rng(100);
    assert.equal(Number.isInteger(value), true);
    assert.ok(value >= 1 && value <= 100);
    seen.add(value);
  }
  assert.ok(seen.size > 60, '真实随机应能覆盖大量不同骰点');
  for (let sides = 2; sides <= 6; sides += 1) {
    for (let i = 0; i < 200; i += 1) {
      const value = rng(sides);
      assert.ok(value >= 1 && value <= sides);
    }
  }
  assert.throws(() => createCryptoRng(null), /crypto/);
  assert.throws(() => rollDie(6, () => 7), /无效骰点/);
  assert.equal(rollDie(6, () => 4), 4);

  const diceSource = readFileSync(resolve(PROJECT_ROOT, 'src/core/dice.js'), 'utf8');
  assert.equal(diceSource.includes('Math.random'), false, '骰子模块不应出现 Math.random');
});

test('刷新恢复不会改变任何已确定的剧情、骰点与翻页位置', () => {
  const storage = createMemoryStorage();
  let game = makeTestGame({ testDice: [6, 1, 4], storage });

  function refresh() {
    const reloaded = reloadTestGame(storage);
    assert.deepEqual(reloaded.state, game.state, '恢复后的状态应与刷新前完全一致');
    assert.deepEqual(reloaded.state.rolls, game.state.rolls);
    assert.equal(reloaded.state.phase, game.state.phase);
    assert.equal(reloaded.state.reveal, game.state.reveal);
    assert.equal(reloaded.loadIssue, null);
    game = reloaded;
  }

  refresh();
  assert.equal(game.advance(), true, '恢复后应能继续推进');
  advanceUntil(game, (g) => g.state.phase === PHASE.FIRST_ROLL);
  refresh();
  assert.equal(game.advance(), false, '恢复后未投首骰仍不能继续');
  assert.equal(game.roll().value, 6);
  refresh();
  assert.equal(game.roll(), null, '刷新后首骰仍不可重投');
  assert.equal(game.state.rolls[0], 6);

  advanceUntil(game, (g) => g.state.phase === PHASE.SECOND_ROLL);
  refresh();
  assert.equal(game.advance(), false, '恢复后未投二骰仍不能继续');
  assert.equal(game.roll().value, 1);
  refresh();
  assert.equal(game.roll(), null, '刷新后二骰仍不可重投');
  assert.equal(game.state.rolls[1], 1);

  advanceUntil(game, (g) => g.state.phase === PHASE.CHOICE);
  refresh();
  const optionId = game.describe().options[1].id;
  assert.equal(game.choose(optionId), true);
  refresh();
  assert.equal(game.state.route.optionId, optionId);
  assert.equal(game.advance(), true, '恢复后选项前置正文应能继续逐条翻开');

  advanceUntil(game, (g) => g.state.phase === PHASE.THIRD_ROLL);
  refresh();
  assert.equal(game.advance(), false, '恢复后未投第三骰仍不能继续');
  assert.equal(game.roll().value, 4);
  refresh();
  assert.equal(game.roll(), null, '刷新后第三骰仍不可重投');
  assert.equal(game.state.rolls[2], 4);

  advanceUntil(game, (g) => g.state.phase === PHASE.PAUSED);
  refresh();
  assert.equal(game.describe().kind, 'pause');
  assert.deepEqual(game.state.rolls, [6, 1, 4]);
  assert.equal(game.state.route.outcomeId, 'B1-Q2');
  assert.equal(game.advance(), false, '刷新后的暂停页仍应保持暂停');
});

test('片段正文翻到最后一条记录时才写入世界事实，刷新后事实不变', () => {
  const storage = createMemoryStorage();
  const { game } = simulateRoute({ d100: 1, second: 1, third: 1, storage });
  assert.equal(game.state.facts.length, 1);
  const reloaded = reloadTestGame(storage);
  assert.deepEqual(reloaded.state.facts, game.state.facts);
  assert.equal(reloaded.state.facts[0], game.state.facts[0]);
  assert.match(reloaded.state.facts[0], /^记录：\[.+\]。$/);
  assert.equal(reloaded.state.history.filter((entry) => entry.kind === 'beat').at(-1).beat.type, 'record');
});

test('正常模式与测试模式存档完全隔离', () => {
  const storage = createMemoryStorage();
  const testGame = makeTestGame({ testDice: [96, 4, 6], storage });
  advanceUntil(testGame, (g) => g.state.phase === PHASE.FIRST_ROLL);
  testGame.roll();
  const testState = structuredClone(testGame.state);

  const normalGame = createGame({
    story,
    mode: 'normal',
    storage,
    fresh: false,
    rng: () => 3,
    now: () => 1_700_000_000_000,
  });
  assert.equal(normalGame.state.mode, 'normal');
  assert.equal(normalGame.state.phase, PHASE.PROLOGUE);
  assert.deepEqual(normalGame.state.rolls, [null, null, null]);
  assert.equal(normalGame.state.history.length, 1);
  assert.notEqual(testGame.saveKey, normalGame.saveKey);
  assert.notEqual(saveKeyFor('v0.2', 'test'), saveKeyFor('v0.2', 'normal'));

  const testAgain = reloadTestGame(storage);
  assert.deepEqual(testAgain.state, testState, '正常模式开局不应覆盖测试模式存档');
  assert.equal(testAgain.state.mode, 'test');
});

test('坏档或无效档不会让游戏崩溃，也不会被当成有效进度', () => {
  const mode = 'normal';
  const key = saveKeyFor('v0.2', mode);
  const corruptStorage = createMemoryStorage({ [key]: '{not json' });
  const corruptGame = createGame({
    story,
    mode,
    storage: corruptStorage,
    fresh: false,
    rng: () => 1,
    now: () => 1,
  });
  assert.equal(corruptGame.loadIssue, 'corrupt');
  assert.equal(corruptGame.state.phase, PHASE.PROLOGUE);
  assert.equal(corruptGame.state.rolls.every((value) => value === null), true);

  const badEnvelopeStorage = createMemoryStorage({ [key]: JSON.stringify({ format: 99, state: {} }) });
  const badEnvelopeGame = createGame({
    story,
    mode,
    storage: badEnvelopeStorage,
    fresh: false,
    rng: () => 1,
    now: () => 1,
  });
  assert.equal(badEnvelopeGame.loadIssue, 'invalid-envelope');
  assert.equal(badEnvelopeGame.state.phase, PHASE.PROLOGUE);

  const { game } = simulateRoute({ d100: 96, second: 4, third: 6 });
  const tampered = structuredClone(game.state);
  tampered.rolls[2] = 1;
  assert.equal(isValidState(story, tampered, 'test'), false, '骰点与命中片段不一致的存档应被拒绝');
  const wrongPhase = structuredClone(game.state);
  wrongPhase.phase = PHASE.PROLOGUE;
  assert.equal(isValidState(story, wrongPhase, 'test'), false);
  const wrongMode = structuredClone(game.state);
  wrongMode.mode = 'normal';
  assert.equal(isValidState(story, wrongMode, 'test'), false);
  assert.equal(isValidState(story, game.state, 'test'), true);
});

test('重新开始清空本局，并保留测试模式中为下一局预设的骰点', () => {
  const storage = createMemoryStorage();
  const { game } = simulateRoute({ d100: 96, second: 4, third: 6, optionIndex: 1, storage });
  assert.equal(game.state.phase, PHASE.PAUSED);
  assert.deepEqual(game.state.rolls, [96, 4, 6]);

  game.restart();
  assert.equal(game.state.phase, PHASE.PROLOGUE);
  assert.deepEqual(game.state.rolls, [null, null, null]);
  assert.deepEqual(game.state.route, { newsId: null, eventId: null, optionId: null, outcomeId: null });
  assert.deepEqual(game.state.facts, []);
  assert.equal(game.state.history.length, 1);
  assert.deepEqual(game.state.testDice, [96, 4, 6]);
  assert.equal(reloadTestGame(storage).state.phase, PHASE.PROLOGUE);

  advanceUntil(game, (g) => g.state.phase === PHASE.FIRST_ROLL);
  assert.equal(game.roll().value, 96, '新一局仍可使用测试模式保留的预设骰点');
});

test('测试骰点只能落在合法范围，空值保留随机，非法值不改变状态', () => {
  const game = makeTestGame({ testDice: [null, null, null] });
  advanceUntil(game, (g) => g.state.phase === PHASE.FIRST_ROLL);
  assert.equal(game.setTestDie(0, 0), false);
  assert.equal(game.setTestDie(0, 101), false);
  assert.equal(game.setTestDie(0, 1.5), false);
  assert.equal(game.setTestDie(3, 1), false);
  assert.equal(game.setTestDie(0, 37), true);
  assert.equal(game.state.testDice[0], 37);
  assert.equal(game.state.rolls[0], null);
  assert.equal(game.setTestDie(0, null), true, '清空指定值后应恢复为随机');
  assert.equal(game.state.testDice[0], null);
  assert.deepEqual(TEST_DICE_SIDES, [100, 6, 6]);
});

test('没有骰表重叠或遗漏，非法骰点直接拒绝', () => {
  const stateAtRoll = (() => {
    let state = initialState(story, 'test', { now: 1 });
    let guard = 0;
    while (state.phase !== PHASE.FIRST_ROLL) {
      state = applyAdvance(story, state, { now: 1 });
      guard += 1;
      assert.ok(guard < 100);
    }
    return state;
  })();
  assert.throws(() => applyRoll(story, stateAtRoll, 0), /不在/);
  assert.throws(() => applyRoll(story, stateAtRoll, 101), /不在/);
  assert.equal(applySetTestDie(stateAtRoll, 0, 100).testDice[0], 100);
});
