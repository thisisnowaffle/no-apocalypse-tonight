import test from 'node:test';
import assert from 'node:assert/strict';
import { findRange } from '../src/core/dice.js';
import {
  story,
  expectedFactList,
  feedIndex,
  playRoute,
  proofGroupOf,
  routeSpec,
} from './v03-helpers.mjs';

test('所有骰表的区间边界与 V0.3 剧本一致', () => {
  const expectRefs = (tableId, cases) => {
    const table = story.tables[tableId];
    for (const [value, ref] of cases) {
      assert.equal(findRange(table.rows, value)?.ref, ref, `${tableId} 的 ${value} 应命中 ${ref}`);
    }
  };

  expectRefs('D1', [[1, 'O1'], [30, 'O1'], [31, 'O2'], [80, 'O2'], [81, 'O3'], [100, 'O3']]);
  expectRefs('D2', [[1, 'H1'], [4, 'H1'], [5, 'H2'], [9, 'H2'], [10, 'D2E']]);
  expectRefs('D2E', [[1, 'H3'], [2, 'H4']]);

  for (const path of ['P', 'Q']) {
    expectRefs(`${path}-D3`, [
      [1, `${path}1`],
      [2, `${path}1`],
      [3, `${path}2`],
      [4, `${path}2`],
      [5, `${path}3`],
      [6, `${path}3`],
    ]);
    for (let number = 1; number <= 3; number += 1) {
      const eventId = `${path}${number}`;
      expectRefs(`${eventId}-D4`, [
        [1, `${eventId}-a`],
        [3, `${eventId}-a`],
        [4, `${eventId}-b`],
        [6, `${eventId}-b`],
      ]);
    }
  }

  for (const [tableId, prefix] of [['F-A-D5', 'FA'], ['F-B-D5', 'FB']]) {
    expectRefs(tableId, [
      [1, `${prefix}1`],
      [5, `${prefix}1`],
      [6, `${prefix}2`],
      [50, `${prefix}2`],
      [51, `${prefix}3`],
      [95, `${prefix}3`],
      [96, `${prefix}4`],
      [100, `${prefix}4`],
    ]);
  }
});

test('全组合路线：3 情绪 × 4 负责人 × 2 路线 × 3 事件 × 2 余波 × 2 播法 × 4 结尾 = 1152 条', {
  timeout: 120_000,
}, () => {
  let count = 0;
  for (const moodRef of ['O1', 'O2', 'O3']) {
    for (const bossRef of ['H1', 'H2', 'H3', 'H4']) {
      for (const path of ['P', 'Q']) {
        for (const eventRow of story.tables[`${path}-D3`].rows) {
          const eventRef = eventRow.ref;
          for (const outcomeRow of story.tables[`${eventRef}-D4`].rows) {
            const outcomeRef = outcomeRow.ref;
            for (const broadcast of ['F-A', 'F-B']) {
              const d5Table = broadcast === 'F-A' ? 'F-A-D5' : 'F-B-D5';
              for (const endingRow of story.tables[d5Table].rows) {
                const endingRef = endingRow.ref;
                const spec = routeSpec({
                  moodRef,
                  bossRef,
                  path,
                  eventRef,
                  outcomeRef,
                  broadcast,
                  endingRef,
                });
                const state = playRoute(spec);
                count += 1;

                assert.equal(state.step, 'END');
                assert.equal(
                  state.mood,
                  { O1: 'Mild', O2: 'Angry', O3: 'Desperate' }[moodRef],
                );
                assert.equal(state.path, path);
                assert.equal(state.eventId, eventRef);
                assert.equal(state.outcomeId, outcomeRef);
                assert.equal(state.material, spec.materialId);
                assert.equal(state.broadcast, broadcast);
                assert.equal(state.ending, endingRef);
                assert.equal(state.proof, story.endings[endingRef].proof);
                assert.deepEqual(state.choices, { C1: path, C2: broadcast });

                const index = feedIndex(state);
                const ending = story.endings[endingRef];
                const material = story.materials[spec.materialId];
                const expectedNodes = [
                  'O00',
                  moodRef,
                  'O01',
                  bossRef,
                  `${path}00`,
                  eventRef,
                  outcomeRef,
                  'F00',
                  endingRef,
                ];
                if (bossRef === 'H3') expectedNodes.push('H3-preface');
                if (broadcast === 'F-B') expectedNodes.push('FB-COMMON');
                if (ending.postNode) expectedNodes.push(ending.postNode);
                assert.deepEqual([...index.nodes].sort(), [...expectedNodes].sort());

                const expectedLookups = [
                  `bossEntry:${state.boss}`,
                  `materialEntry:${state.material}`,
                  `${broadcast === 'F-A' ? 'materialBroadcast' : 'materialRetention'}:${state.material}`,
                  `bossClosing:${state.boss}`,
                  `moodClosing:${state.mood}|${proofGroupOf(state)}`,
                ];
                if (broadcast === 'F-A' && ending.insert === 'call') {
                  expectedLookups.push(`materialCall:${state.material}`);
                }
                if (broadcast === 'F-A' && ending.insert === 'residue') {
                  expectedLookups.push(`materialResidue:${state.material}`);
                }
                assert.deepEqual([...index.lookups].sort(), [...expectedLookups].sort());

                const expectedRolls = ['D1', 'D2'];
                if (bossRef === 'H3' || bossRef === 'H4') expectedRolls.push('D2E');
                expectedRolls.push('D3', 'D4', 'D5');
                assert.deepEqual(index.rolls, expectedRolls);

                assert.deepEqual(index.choices, [`C1:${path}`, `C2:${broadcast}`]);
                assert.deepEqual(
                  index.steps,
                  ['O00', moodRef, 'O01', bossRef, `${path}00`, eventRef, outcomeRef, 'F00', broadcast, endingRef],
                );

                assert.deepEqual(state.facts, expectedFactList(spec));
                assert.equal(material.nodeId, outcomeRef);
                if (broadcast === 'F-A' && ending.insert === 'call') {
                  assert.equal(index.lookups.includes(`materialCall:${state.material}`), true);
                  assert.equal(index.lookups.includes(`materialResidue:${state.material}`), false);
                } else if (broadcast === 'F-A' && ending.insert === 'residue') {
                  assert.equal(index.lookups.includes(`materialResidue:${state.material}`), true);
                  assert.equal(index.lookups.includes(`materialCall:${state.material}`), false);
                } else {
                  assert.equal(index.lookups.some((item) => item.startsWith('materialCall:')), false);
                  assert.equal(index.lookups.some((item) => item.startsWith('materialResidue:')), false);
                }
              }
            }
          }
        }
      }
    }
  }
  assert.equal(count, 1152);
});

test('F-A 与 F-B 结尾各自只插入本分支条件素材，不混用', () => {
  const fa = routeSpec({
    moodRef: 'O2',
    bossRef: 'H4',
    path: 'Q',
    eventRef: 'Q2',
    outcomeRef: 'Q2-a',
    broadcast: 'F-B',
    endingRef: 'FB2',
  });
  const state = playRoute(fa);
  const index = feedIndex(state);
  assert.equal(state.proof, 'Unusual');
  assert.equal(index.lookups.some((item) => item.startsWith('materialCall:')), false);
  assert.equal(index.lookups.some((item) => item.startsWith('materialResidue:')), false);
  assert.equal(index.lookups.some((item) => item.startsWith('materialRetention:')), true);
  assert.equal(index.lookups.some((item) => item.startsWith('materialBroadcast:')), false);
  assert.equal(state.facts.includes('本台建立特殊培训班'), false);
  assert.equal(state.facts.includes('未收回的过期太阳成为新异常'), false);
  assert.equal(state.facts.includes('教员收到外部授课邀约'), false);
  assert.equal(state.facts.includes('错误预报的天气可以成为可转移的物品'), true);
  assert.equal(state.facts.includes('属于候任台长培训的真实证明生成'), true);
});

test('极端结尾：FA1 不插入来电/残留，FB1 仍保留原始素材事实', () => {
  const fa1 = routeSpec({
    moodRef: 'O3',
    bossRef: 'H3',
    path: 'Q',
    eventRef: 'Q3',
    outcomeRef: 'Q3-b',
    broadcast: 'F-A',
    endingRef: 'FA1',
  });
  const faState = playRoute(fa1);
  const faIndex = feedIndex(faState);
  assert.equal(faState.proof, 'Rejected');
  assert.equal(faIndex.lookups.some((item) => item.startsWith('materialCall:')), false);
  assert.equal(faIndex.lookups.some((item) => item.startsWith('materialResidue:')), false);
  assert.deepEqual(faState.facts, [
    '旧节目的人物能脱离录像并继续行动',
    '交接未完成',
    '电视台成为新闻现场，无法按原计划结束节目。',
  ]);

  const fb1 = routeSpec({
    moodRef: 'O2',
    bossRef: 'H2',
    path: 'Q',
    eventRef: 'Q1',
    outcomeRef: 'Q1-b',
    broadcast: 'F-B',
    endingRef: 'FB1',
  });
  const fbState = playRoute(fb1);
  const fbIndex = feedIndex(fbState);
  assert.equal(fbState.proof, 'Overissued');
  assert.equal(fbIndex.lookups.some((item) => item.startsWith('materialCall:')), false);
  assert.equal(fbIndex.lookups.some((item) => item.startsWith('materialResidue:')), false);
  assert.equal(fbState.facts.includes('按钮能落实部分书面请求，后果自行承担'), true);
  assert.equal(fbState.facts.includes('临时工证明有效，但电视台被全市实习证明申诉与重复签发包围。'), true);
});
