import assert from 'node:assert/strict';
import story from '../src/story/v0.3.data.js';
import {
  applyChoice,
  applyRoll,
  initialState,
} from '../src/core/v03-world.js';
import { createMemoryStorage } from '../src/core/save.js';

export { story };

export function rowFor(tableId, ref) {
  const table = story.tables[tableId];
  assert.ok(table, `找不到骰表：${tableId}`);
  const row = table.rows.find((item) => item.ref === ref);
  assert.ok(row, `骰表 ${tableId} 找不到结果：${ref}`);
  return row;
}

export function valueForRow(tableId, ref, pick = 'min') {
  const row = rowFor(tableId, ref);
  if (pick === 'max') return row.max;
  if (pick === 'mid') return Math.floor((row.min + row.max) / 2);
  return row.min;
}

/**
 * 给出一条路线需要的全部骰点与选择。
 * H1/H2 来自 D2；H3/H4 必须先掷出 D2=10，再进入 D2E。
 */
export function routeSpec({
  moodRef,
  bossRef,
  path,
  eventRef,
  outcomeRef,
  broadcast,
  endingRef,
  pick = 'min',
}) {
  const dice = {};
  dice.D1 = valueForRow('D1', moodRef, pick);
  if (bossRef === 'H1' || bossRef === 'H2') {
    dice.D2 = valueForRow('D2', bossRef, pick);
    dice.D2E = null;
  } else {
    assert.ok(bossRef === 'H3' || bossRef === 'H4');
    dice.D2 = valueForRow('D2', 'D2E', pick);
    dice.D2E = valueForRow('D2E', bossRef, pick);
  }
  dice.D3 = valueForRow(`${path}-D3`, eventRef, pick);
  dice.D4 = valueForRow(`${eventRef}-D4`, outcomeRef, pick);
  const d5Table = broadcast === 'F-A' ? 'F-A-D5' : 'F-B-D5';
  dice.D5 = valueForRow(d5Table, endingRef, pick);
  const materialId = Object.values(story.materials).find((material) => material.nodeId === outcomeRef)?.id;
  assert.ok(materialId, `找不到结果 ${outcomeRef} 对应的素材`);
  return {
    dice,
    choices: { C1: path, C2: broadcast },
    moodRef,
    bossRef,
    path,
    eventRef,
    outcomeRef,
    broadcast,
    endingRef,
    materialId,
  };
}

/**
 * 用纯函数走完一条路线。引擎会在每次投骰/选择后自动追加场景，
 * 所以这里只需要按当前待办步骤依次提供骰点或选项，没有“继续”动作。
 */
export function playRoute(spec, { mode = 'test', now = 1_700_000_000_000 } = {}) {
  let state = initialState(story, mode, { testDice: null, now });
  const { dice, choices } = spec;
  let guard = 0;
  for (;;) {
    const step = story.flow.steps[state.step];
    assert.ok(step, `流程步骤不存在：${state.step}`);
    if (step.kind === 'end') return state;
    if (step.kind === 'scene') {
      throw new Error(`待办步骤停在了场景 ${state.step}，引擎应立即追加剧情的`);
    }
    if (step.kind === 'roll') {
      const value = dice[step.rollKey];
      assert.ok(Number.isInteger(value), `路线缺少 ${step.rollKey} 的骰点`);
      state = applyRoll(story, state, value, { now });
    } else if (step.kind === 'choice') {
      const optionId = choices[step.choiceId];
      assert.ok(optionId, `路线缺少 ${step.choiceId} 的选择`);
      state = applyChoice(story, state, step.choiceId, optionId, { now });
    } else {
      throw new Error(`未知流程步骤：${step.kind}`);
    }
    guard += 1;
    if (guard > 40) throw new Error('路线推进超过上限');
  }
}

export function moodOfState(state) {
  return state.mood;
}

export function proofGroupOf(state) {
  if (state.proof === 'Issued' || state.proof === 'Overissued') return 'valid';
  if (state.proof === 'Rejected' || state.proof === 'Unusual') return 'invalid';
  return null;
}

export function feedIndex(state) {
  const nodes = [];
  const lookups = [];
  const rolls = [];
  const choices = [];
  const steps = [];
  for (const entry of state.feed) {
    if (entry.kind === 'scene') {
      steps.push(entry.step);
      for (const segment of entry.segments) {
        if (segment.source === 'node') nodes.push(segment.id);
        if (segment.source === 'lookup') lookups.push(`${segment.lookup}:${segment.key}`);
      }
    } else if (entry.kind === 'roll') {
      rolls.push(entry.rollKey);
    } else if (entry.kind === 'choice') {
      choices.push(`${entry.choiceId}:${entry.optionId}`);
    }
  }
  return { nodes, lookups, rolls, choices, steps };
}

export function expectedFactList(spec) {
  const material = story.materials[spec.materialId];
  const facts = [material.fact];
  if (spec.broadcast === 'F-A') {
    const ending = story.endings[spec.endingRef];
    if (ending.insert === 'call') facts.push(story.lookups.materialCall[spec.materialId].fact);
    if (ending.insert === 'residue') facts.push(story.lookups.materialResidue[spec.materialId].fact);
  }
  facts.push(...story.endings[spec.endingRef].facts);
  return facts;
}

export function createMemory() {
  return createMemoryStorage();
}
