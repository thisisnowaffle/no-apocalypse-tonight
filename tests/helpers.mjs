import assert from 'node:assert/strict';
import story from '../src/story/index.js';
import {
  createGame,
  initialState,
  applyAdvance,
  applyRoll,
  applyChoice,
  applyRestart,
  applySetTestDie,
} from '../src/core/world.js';
import { createMemoryStorage } from '../src/core/save.js';
import { PHASE } from '../src/core/scheduler.js';

export { story };

export function makeTestGame({ testDice = null, fresh = true, storage = createMemoryStorage(), rng = () => { throw new Error('测试模式指定了骰点，不应该调用随机源'); }, now = () => 1_700_000_000_000 } = {}) {
  return createGame({
    story,
    mode: 'test',
    storage,
    fresh,
    testDice,
    rng,
    now,
  });
}

export function makeNormalGame({ rng, storage = createMemoryStorage(), fresh = true, now = () => 1_700_000_000_000 } = {}) {
  return createGame({
    story,
    mode: 'normal',
    storage,
    fresh,
    rng,
    now,
  });
}

export function advanceUntil(game, predicate, label = '目标阶段') {
  let guard = 0;
  while (!predicate(game)) {
    if (guard += 1, guard > 2000) {
      throw new Error(`推进超过 2000 步仍未到达${label}，当前阶段：${game.state.phase}`);
    }
    assert.equal(game.advance(), true, `在${game.state.phase}阶段无法继续推进（${label}）`);
  }
  return game;
}

/**
 * 用指定骰点和选项走完一条完整路线。
 * 每个强制骰子都实际调用一次 roll；随后验证重投会被拒绝。
 */
export function simulateRoute({
  d100,
  second,
  third,
  optionIndex = 0,
  storage = createMemoryStorage(),
  now = () => 1_700_000_000_000,
}) {
  const game = makeTestGame({ testDice: [d100, second, third], storage, now });
  const rolls = [];

  advanceUntil(game, (g) => g.state.phase === PHASE.FIRST_ROLL, '首骰');
  for (let i = 0; i < 3; i += 1) assert.equal(game.advance(), false, '未投首骰时不应允许继续');
  const first = game.roll();
  assert.ok(first, '首骰应可投');
  rolls.push({ ...first, rollIndex: 0 });
  assert.equal(game.roll(), null, '首骰已确定后不应允许重投');
  assert.equal(game.state.rolls[0], d100, '测试模式首骰应使用指定值');

  advanceUntil(game, (g) => g.state.phase === PHASE.SECOND_ROLL, '二骰');
  for (let i = 0; i < 3; i += 1) assert.equal(game.advance(), false, '未投二骰时不应允许继续');
  const secondRoll = game.roll();
  assert.ok(secondRoll, '二骰应可投');
  rolls.push({ ...secondRoll, rollIndex: 1 });
  assert.equal(game.roll(), null, '二骰已确定后不应允许重投');
  assert.equal(game.state.rolls[1], second, '测试模式二骰应使用指定值');

  advanceUntil(game, (g) => g.state.phase === PHASE.CHOICE, '玩家选择');
  for (let i = 0; i < 3; i += 1) assert.equal(game.advance(), false, '选择阶段不能靠继续跳过');
  const options = game.describe().options;
  const option = options[optionIndex];
  assert.ok(option, '所选方向应存在');
  assert.equal(game.choose('不存在的选项'), false, '无效选项不应改变状态');
  assert.equal(game.choose(option.id), true, '应能选择追踪方向');

  advanceUntil(game, (g) => g.state.phase === PHASE.THIRD_ROLL, '第三骰');
  for (let i = 0; i < 3; i += 1) assert.equal(game.advance(), false, '未投第三骰时不应允许继续');
  const thirdRoll = game.roll();
  assert.ok(thirdRoll, '第三骰应可投');
  rolls.push({ ...thirdRoll, rollIndex: 2 });
  assert.equal(game.roll(), null, '第三骰已确定后不应允许重投');
  assert.equal(game.state.rolls[2], third, '测试模式第三骰应使用指定值');
  assert.equal(game.state.route.outcomeId, thirdRoll.row.ref, '第三骰命中片段应与路线一致');

  advanceUntil(game, (g) => g.state.phase === PHASE.PAUSED, '暂停页');
  assert.equal(game.advance(), false, '暂停页不应继续推进');
  assert.deepEqual(game.state.rolls, [d100, second, third]);

  return { game, option, rolls, storage };
}

export function advanceAllProse(storyObject, state) {
  let current = state;
  let guard = 0;
  while (guard += 1, guard < 2000) {
    const next = applyAdvance(storyObject, current);
    if (next === current) return current;
    current = next;
  }
  throw new Error('advanceAllProse 超过步数上限');
}

export {
  createGame,
  createMemoryStorage,
  initialState,
  applyAdvance,
  applyRoll,
  applyChoice,
  applyRestart,
  applySetTestDie,
};
