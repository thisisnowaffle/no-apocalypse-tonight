import test from 'node:test';
import assert from 'node:assert/strict';
import { story, simulateRoute, advanceUntil, makeTestGame, createGame, createMemoryStorage } from './helpers.mjs';
import { PHASE, getJourney } from '../src/core/scheduler.js';
import { applyAdvance } from '../src/core/world.js';

const REQUIRED_D100 = [1, 5, 6, 55, 56, 95, 96, 100];
const REQUIRED_D6 = [1, 3, 4, 6];

/**
 * 32 条路线 = 4 新闻 × 2 次级事件 × 2 追踪方向 × 2 后续片段。
 * 每个新闻取自己的首骰区间两端，每个次级事件、每个后续骰表也取其区间两端，
 * 因此这 32 次模拟同时覆盖作者要求检查的边界骰点 1/5/6/55/56/95/96/100
 * 与 D6 的 1/3/4/6。
 */
function buildRouteMatrix() {
  const routes = [];
  for (const news of story.news) {
    const firstRow = story.firstRoll.table.find((row) => row.ref === news.id);
    const d100Ends = [firstRow.min, firstRow.max];
    let localIndex = 0;
    for (const event of news.events) {
      const secondRow = news.secondRoll.table.find((row) => row.ref === event.id);
      const secondEnds = [secondRow.min, secondRow.max];
      for (const option of event.options) {
        for (const outcome of option.outcomes) {
          const thirdRow = option.thirdRoll.table.find((row) => row.ref === outcome.id);
          const thirdEnds = [thirdRow.min, thirdRow.max];
          const optionIndex = event.options.findIndex((item) => item.id === option.id);
          const endpointIndex = (optionIndex + option.outcomes.findIndex((item) => item.id === outcome.id)) % 2;
          routes.push({
            newsId: news.id,
            eventId: event.id,
            optionId: option.id,
            outcomeId: outcome.id,
            optionIndex,
            d100: d100Ends[localIndex % 2],
            second: secondEnds[endpointIndex],
            third: thirdEnds[endpointIndex],
          });
          localIndex += 1;
        }
      }
    }
  }
  return routes;
}

test('32 条剧情路线全部可达，每条都经过恰好三次强制骰并抵达暂停页', () => {
  const routes = buildRouteMatrix();
  assert.equal(routes.length, 32);

  const visitedOutcomes = new Set();
  const usedD100 = new Set();
  const usedSecond = new Set();
  const usedThird = new Set();

  for (const route of routes) {
    const { game, rolls } = simulateRoute(route);
    const state = game.state;

    assert.equal(state.phase, PHASE.PAUSED, `${route.outcomeId} 未抵达暂停页`);
    assert.deepEqual(
      {
        newsId: state.route.newsId,
        eventId: state.route.eventId,
        optionId: state.route.optionId,
        outcomeId: state.route.outcomeId,
      },
      {
        newsId: route.newsId,
        eventId: route.eventId,
        optionId: route.optionId,
        outcomeId: route.outcomeId,
      },
      `${route.outcomeId} 走入了错误的路线`,
    );
    assert.deepEqual(state.rolls, [route.d100, route.second, route.third]);
    assert.deepEqual(rolls.map((roll) => roll.die), [100, 6, 6]);
    assert.deepEqual(rolls.map((roll) => roll.rollIndex), [0, 1, 2]);
    assert.equal(rolls[0].row.ref, route.newsId);
    assert.equal(rolls[1].row.ref, route.eventId);
    assert.equal(rolls[2].row.ref, route.outcomeId);

    const rollHistory = state.history.filter((entry) => entry.kind === 'roll');
    const choiceHistory = state.history.filter((entry) => entry.kind === 'choice');
    assert.equal(rollHistory.length, 3, '历史中应恰好有三次骰点');
    assert.equal(choiceHistory.length, 1, '历史中应恰好有一次玩家选择');
    assert.equal(choiceHistory[0].id, route.optionId);
    assert.equal(state.facts.length, 1, '每个片段应产生一条世界事实');
    assert.match(state.facts[0], /^记录：\[.+\]。$/);

    const journey = getJourney(story, state);
    assert.equal(journey.length, 4);
    assert.equal(journey.at(-1).id, route.outcomeId);
    assert.equal(journey.at(-1).value, route.third);

    // 暂停页之后不能再推进。
    assert.equal(applyAdvance(story, state) === state, true, '暂停页不能再推进');

    visitedOutcomes.add(route.outcomeId);
    usedD100.add(route.d100);
    usedSecond.add(route.second);
    usedThird.add(route.third);
  }

  assert.equal(visitedOutcomes.size, 32, '32 个独立暂停片段并非全部可达');
  assert.deepEqual([...usedD100].sort((a, b) => a - b), REQUIRED_D100, '首骰边界值未全部覆盖');
  assert.deepEqual([...usedSecond].sort((a, b) => a - b), REQUIRED_D6, '次级 D6 边界值未全部覆盖');
  assert.deepEqual([...usedThird].sort((a, b) => a - b), REQUIRED_D6, '第三 D6 边界值未全部覆盖');
});

test('32 条路线的片段编号互不重复，且每条路线都能在暂停页重建完整轨迹', () => {
  const routes = buildRouteMatrix();
  const keys = routes.map((route) => `${route.newsId}/${route.eventId}/${route.optionId}/${route.outcomeId}`);
  assert.equal(new Set(keys).size, 32);

  for (const route of routes) {
    const { game } = simulateRoute(route);
    const journey = getJourney(story, game.state);
    assert.deepEqual(journey.map((step) => step.key), ['news', 'event', 'choice', 'outcome']);
    assert.equal(journey[0].id, route.newsId);
    assert.equal(journey[1].id, route.eventId);
    assert.equal(journey[2].id, route.optionId);
    assert.equal(journey[3].id, route.outcomeId);
    assert.equal(journey[0].hit, story.firstRoll.table.find((row) => row.ref === route.newsId).label);
    assert.equal(journey[3].hit.startsWith(`${route.outcomeId}：`), true);
    assert.equal(game.describe().phase, PHASE.PAUSED);
    assert.equal(game.describe().title, '本集暂停');
  }
});

test('正常模式的随机源不会把测试指定值当作结果', () => {
  const values = [100, 6, 6];
  let calls = 0;
  const rng = (sides) => {
    const value = sides;
    values[calls] = value;
    calls += 1;
    return value;
  };
  const game = createGame({
    story,
    mode: 'normal',
    storage: createMemoryStorage(),
    fresh: true,
    rng,
    now: () => 1,
  });
  advanceUntil(game, (g) => g.state.phase === PHASE.FIRST_ROLL);
  assert.equal(game.roll().value, 100);
  advanceUntil(game, (g) => g.state.phase === PHASE.SECOND_ROLL);
  assert.equal(game.roll().value, 6);
  advanceUntil(game, (g) => g.state.phase === PHASE.CHOICE);
  game.choose(game.describe().options[0].id);
  advanceUntil(game, (g) => g.state.phase === PHASE.THIRD_ROLL);
  assert.equal(game.roll().value, 6);
  advanceUntil(game, (g) => g.state.phase === PHASE.PAUSED);
  assert.equal(calls, 3, '正常模式应只在三次强制骰处调用随机源');
  assert.deepEqual(game.state.rolls, [100, 6, 6]);
  assert.equal(game.setTestDie(0, 1), false, '正常模式不能设置测试骰点');
  assert.equal(game.state.mode, 'normal');
  assert.deepEqual(game.state.testDice, [null, null, null]);
});

test('测试模式的指定骰点在各阶段生效，且已投出的骰点不能事后修改', () => {
  let randomCalls = 0;
  const rng = () => {
    randomCalls += 1;
    throw new Error('这里不应该取随机数');
  };
  const game = makeTestGame({ testDice: [96, 4, 6], rng });
  advanceUntil(game, (g) => g.state.phase === PHASE.FIRST_ROLL);
  assert.equal(game.setTestDie(0, 5), true, '尚未投出的骰点可以修改指定值');
  assert.equal(game.state.testDice[0], 5);
  assert.equal(game.roll().value, 5);
  assert.equal(randomCalls, 0, '指定了骰点时不应调用随机源');
  assert.equal(game.setTestDie(0, 96), false, '已经投出的骰点不能修改');
  assert.equal(game.state.testDice[0], 5);
  assert.equal(game.state.rolls[0], 5);
  assert.equal(game.roll(), null, '同一骰不能重投');
  advanceUntil(game, (g) => g.state.phase === PHASE.SECOND_ROLL);
  assert.equal(game.roll().value, 4);
  advanceUntil(game, (g) => g.state.phase === PHASE.CHOICE);
  game.choose(game.describe().options[1].id);
  advanceUntil(game, (g) => g.state.phase === PHASE.THIRD_ROLL);
  assert.equal(game.roll().value, 6);
  advanceUntil(game, (g) => g.state.phase === PHASE.PAUSED);
  assert.deepEqual(game.state.rolls, [5, 4, 6]);
});

test('每个新闻、每个次级事件、每张第三骰表的每个骰点都只命中一行', () => {
  const tables = [
    [story.firstRoll.id, story.firstRoll.table, story.firstRoll.die],
    ...story.news.flatMap((news) => [
      [news.secondRoll.id, news.secondRoll.table, news.secondRoll.die],
      ...news.events.flatMap((event) => event.options.map((option) => [option.id, option.thirdRoll.table, option.thirdRoll.die])),
    ]),
  ];
  for (const [id, table, die] of tables) {
    for (let value = 1; value <= die; value += 1) {
      const hits = table.filter((row) => value >= row.min && value <= row.max);
      assert.equal(hits.length, 1, `${id} 的骰点 ${value} 应恰好命中一行`);
    }
  }
});

test('第三骰表的每个区间都指向本选项自己的独立片段', () => {
  for (const news of story.news) {
    for (const event of news.events) {
      for (const option of event.options) {
        const outcomeIds = option.outcomes.map((outcome) => outcome.id);
        for (const row of option.thirdRoll.table) {
          assert.equal(outcomeIds.includes(row.ref), true, `${option.id} 的骰表跳到了别的选项的片段`);
          assert.equal(row.label.startsWith(`${row.ref}：`), true);
        }
        assert.deepEqual(option.thirdRoll.table.map((row) => row.ref), outcomeIds);
      }
    }
  }
});
