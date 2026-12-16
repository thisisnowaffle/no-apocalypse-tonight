/**
 * V0.3 连续阅读世界状态与引擎。
 *
 * 与 V0.2 不同，这里没有“继续/下一句”推进：
 * - 状态里保存当前停在哪个流程图步骤；
 * - 投骰或选择后，引擎自动追加整段节点正文，直到下一个必须作决定的步骤；
 * - feed 保存已经追加过的全部内容，刷新时直接恢复，不重新生成或重掷。
 *
 * 随机源、存档和骰表校验分别复用 dice.js、save.js 与 v03-validate.js。
 */
import { createSaveStore } from './save.js';
import { createCryptoRng, findRange, rollDie } from './dice.js';
import { V03_ROLL_KEYS, validateV03Story } from './v03-validate.js';

export const STATE_SCHEMA = 1;

export const TEST_DICE_SPECS = Object.freeze([
  { key: 'D1', label: 'D1 1D100（临时工的心情）', sides: 100 },
  { key: 'D2', label: 'D2 1D10（新负责人）', sides: 10 },
  { key: 'D2E', label: 'D2E 1D2（D2=10 时的追加判定）', sides: 2 },
  { key: 'D3', label: 'D3 1D6（路线事件）', sides: 6 },
  { key: 'D4', label: 'D4 1D6（事件余波/素材）', sides: 6 },
  { key: 'D5', label: 'D5 1D100（最终现实变化）', sides: 100 },
]);

const CHOICE_KEYS = Object.freeze(['C1', 'C2']);
const PROOF_VALID = new Set(['Issued', 'Overissued']);
const PROOF_INVALID = new Set(['Rejected', 'Unusual']);

function clone(value) {
  return structuredClone(value);
}

function emptyRolls() {
  return Object.fromEntries(V03_ROLL_KEYS.map((key) => [key, null]));
}

function emptyChoices() {
  return Object.fromEntries(CHOICE_KEYS.map((key) => [key, null]));
}

export function proofGroup(proof) {
  if (PROOF_VALID.has(proof)) return 'valid';
  if (PROOF_INVALID.has(proof)) return 'invalid';
  return null;
}

export function normalizeTestDice(input) {
  const source = input && typeof input === 'object' ? input : {};
  const result = {};
  TEST_DICE_SPECS.forEach((spec, index) => {
    const raw = Array.isArray(input) ? input[index] : source[spec.key];
    result[spec.key] = Number.isInteger(raw) && raw >= 1 && raw <= spec.sides ? raw : null;
  });
  return result;
}

function resolveItem(story, state, item) {
  if (item.node) {
    const node = story.nodes[item.node];
    if (!node) throw new Error(`找不到节点：${item.node}`);
    const materialFact = node.material ? story.materials?.[node.material]?.fact ?? null : null;
    return {
      source: 'node',
      id: node.id,
      title: node.title ?? null,
      text: node.text,
      fact: materialFact,
    };
  }
  if (item.lookup) {
    const map = story.lookups?.[item.lookup];
    if (!map) throw new Error(`找不到条件表：${item.lookup}`);
    let key;
    if (item.by === 'moodProof') {
      const group = proofGroup(state.proof);
      if (!group) throw new Error(`结束前不能解析情绪末场：${state.proof}`);
      key = `${state.mood}|${group}`;
    } else {
      key = state[item.by];
    }
    const entry = map[key];
    if (!entry) throw new Error(`条件表 ${item.lookup} 缺少条目：${key}`);
    return {
      source: 'lookup',
      lookup: item.lookup,
      key,
      title: entry.title ?? null,
      text: entry.text,
      fact: entry.fact ?? null,
    };
  }
  throw new Error('场景条目既不是节点也不是条件表');
}

function appendScene(story, state, stepId, step) {
  const segments = step.items.map((item) => resolveItem(story, state, item));
  const title = step.title ?? segments.find((segment) => segment.title)?.title ?? null;
  state.feed.push({
    kind: 'scene',
    step: stepId,
    title,
    segments,
  });

  for (const segment of segments) {
    if (segment.fact) state.facts.push(segment.fact);
  }
  const ending = story.endings?.[stepId];
  if (ending) {
    for (const fact of ending.facts ?? []) state.facts.push(fact);
  }
}

function executeScenes(story, state) {
  let guard = 0;
  for (;;) {
    const step = story.flow.steps[state.step];
    if (!step) throw new Error(`流程步骤不存在：${state.step}`);
    if (step.kind !== 'scene') return;
    appendScene(story, state, state.step, step);
    state.step = step.next;
    guard += 1;
    if (guard > 1000) throw new Error('场景推进超过上限，可能存在循环引用');
  }
}

function applyTargetMetadata(story, state, target) {
  const node = story.nodes?.[target];
  if (node) {
    if (node.mood) state.mood = node.mood;
    if (node.boss) state.boss = node.boss;
    if (node.path) state.path = node.path;
    if (node.eventId) state.eventId = node.eventId;
    if (node.material) {
      state.material = node.material;
      state.outcomeId = target;
    }
  }
  const ending = story.endings?.[target];
  if (ending) {
    state.ending = target;
    state.proof = ending.proof;
  }
}

export function initialState(story, mode = 'normal', {
  testDice = null,
  now = Date.now(),
} = {}) {
  if (mode !== 'normal' && mode !== 'test') throw new Error(`未知模式：${mode}`);
  const state = {
    schema: STATE_SCHEMA,
    storyId: story.id,
    mode,
    step: story.flow.start,
    mood: null,
    boss: null,
    path: null,
    eventId: null,
    outcomeId: null,
    material: null,
    broadcast: null,
    ending: null,
    proof: 'Pending',
    rolls: emptyRolls(),
    choices: emptyChoices(),
    facts: [],
    feed: [],
    testDice: mode === 'test' ? normalizeTestDice(testDice) : normalizeTestDice(null),
    createdAt: now,
    updatedAt: now,
  };
  executeScenes(story, state);
  return state;
}

/**
 * 写入一次已经产生的骰点。只接受当前待投的那颗骰，已投位置不会被覆盖。
 * 投骰后自动继续追加场景，直到下一个投骰、选择或结束。
 */
export function applyRoll(story, state, value, { now = Date.now() } = {}) {
  const step = story.flow.steps[state.step];
  if (!step || step.kind !== 'roll') return state;
  if (state.rolls[step.rollKey] != null) return state;
  const table = story.tables[step.table];
  if (!table) throw new Error(`骰表不存在：${step.table}`);
  if (!Number.isInteger(value) || value < 1 || value > table.die) {
    throw new RangeError(`骰点 ${value} 不在 1D${table.die} 的范围内`);
  }
  const row = findRange(table.rows, value);
  if (!row) throw new Error(`骰点 ${value} 没有命中任何区间`);

  const next = clone(state);
  next.rolls[step.rollKey] = {
    tableId: table.id,
    die: table.die,
    value,
    ref: row.ref,
  };
  next.feed.push({
    kind: 'roll',
    rollKey: step.rollKey,
    tableId: table.id,
    title: table.title,
    die: table.die,
    caption: table.caption ?? null,
    value,
    ref: row.ref,
    min: row.min,
    max: row.max,
    label: row.label,
    cells: row.cells,
  });
  applyTargetMetadata(story, next, row.ref);
  next.step = row.ref;
  executeScenes(story, next);
  next.updatedAt = now;
  return next;
}

export function applyChoice(story, state, choiceId, optionId, { now = Date.now() } = {}) {
  const step = story.flow.steps[state.step];
  if (!step || step.kind !== 'choice' || step.choiceId !== choiceId) return state;
  const choice = story.choices?.[choiceId];
  if (!choice) return state;
  const option = choice.options.find((item) => item.id === optionId);
  if (!option) return state;
  const target = choice.next?.[optionId];
  if (!target) return state;

  const next = clone(state);
  next.choices[choiceId] = option.id;
  if (choiceId === 'C1') next.path = option.id;
  if (choiceId === 'C2') next.broadcast = option.id;
  next.feed.push({
    kind: 'choice',
    choiceId,
    title: choice.title,
    optionId: option.id,
    label: option.label,
  });
  next.step = target;
  executeScenes(story, next);
  next.updatedAt = now;
  return next;
}

export function applyRestart(story, state, { now = Date.now() } = {}) {
  return initialState(story, state.mode, {
    testDice: state.mode === 'test' ? state.testDice : null,
    now,
  });
}

/**
 * 测试模式专用：修改尚未投出的某一颗骰的指定值。null 表示恢复随机。
 */
export function applySetTestDie(state, rollKey, value, { now = Date.now() } = {}) {
  if (state.mode !== 'test') return state;
  const spec = TEST_DICE_SPECS.find((item) => item.key === rollKey);
  if (!spec) return state;
  if (state.rolls?.[rollKey] != null) return state;
  const normalized = value == null ? null : value;
  if (normalized !== null) {
    if (!Number.isInteger(normalized) || normalized < 1 || normalized > spec.sides) return state;
  }
  if (state.testDice[rollKey] === normalized) return state;
  const next = clone(state);
  next.testDice[rollKey] = normalized;
  next.updatedAt = now;
  return next;
}

function deterministicFieldsEqual(a, b) {
  const keys = [
    'step',
    'mood',
    'boss',
    'path',
    'eventId',
    'outcomeId',
    'material',
    'broadcast',
    'ending',
    'proof',
    'rolls',
    'choices',
    'facts',
    'feed',
  ];
  for (const key of keys) {
    if (JSON.stringify(a[key] ?? null) !== JSON.stringify(b[key] ?? null)) return false;
  }
  return true;
}

/**
 * 校验一份状态是否仍然对应本剧本，并且 feed 与骰点/选择彼此一致。
 * 实现方式是按 feed 中的骰点与选择从头重放一遍，再比较所有确定性字段。
 * 这样刷新后不会出现重复正文、错位骰点或被手改的存档。
 */
export function isValidState(story, state, expectedMode = null) {
  try {
    if (!state || typeof state !== 'object') return false;
    if (state.schema !== STATE_SCHEMA || state.storyId !== story.id) return false;
    if (state.mode !== 'normal' && state.mode !== 'test') return false;
    if (expectedMode && state.mode !== expectedMode) return false;
    if (!story.flow?.steps?.[state.step]) return false;
    if (!Array.isArray(state.feed) || !Array.isArray(state.facts)) return false;
    if (!state.rolls || typeof state.rolls !== 'object' || !state.choices || typeof state.choices !== 'object') {
      return false;
    }
    if (!state.testDice || typeof state.testDice !== 'object' || Array.isArray(state.testDice)) return false;
    for (const spec of TEST_DICE_SPECS) {
      if (!Object.prototype.hasOwnProperty.call(state.testDice, spec.key)) return false;
      const value = state.testDice[spec.key];
      if (value == null) continue;
      if (!Number.isInteger(value) || value < 1 || value > spec.sides) return false;
    }
    if (state.mode === 'normal' && Object.values(state.testDice).some((value) => value != null)) {
      return false;
    }
    if (state.facts.some((fact) => typeof fact !== 'string')) return false;

    let replay = initialState(story, state.mode, { testDice: null, now: state.createdAt });
    for (const entry of state.feed) {
      if (!entry || typeof entry !== 'object') return false;
      if (entry.kind === 'roll') {
        if (typeof entry.rollKey !== 'string' || !Number.isInteger(entry.value)) return false;
        const current = story.flow.steps[replay.step];
        if (!current || current.kind !== 'roll' || current.rollKey !== entry.rollKey) return false;
        const next = applyRoll(story, replay, entry.value, { now: state.createdAt });
        if (next === replay) return false;
        replay = next;
      } else if (entry.kind === 'choice') {
        if (typeof entry.choiceId !== 'string' || typeof entry.optionId !== 'string') return false;
        const current = story.flow.steps[replay.step];
        if (!current || current.kind !== 'choice' || current.choiceId !== entry.choiceId) return false;
        const next = applyChoice(story, replay, entry.choiceId, entry.optionId, {
          now: state.createdAt,
        });
        if (next === replay) return false;
        replay = next;
      } else if (entry.kind !== 'scene') {
        return false;
      }
    }

    return deterministicFieldsEqual(replay, state);
  } catch {
    return false;
  }
}

export function getPending(story, state) {
  const step = story.flow.steps[state.step];
  if (!step) return null;
  if (step.kind === 'roll') {
    const table = story.tables[step.table];
    return {
      kind: 'roll',
      stepId: state.step,
      rollKey: step.rollKey,
      tableId: step.table,
      table,
      hasRoll: state.rolls[step.rollKey] != null,
    };
  }
  if (step.kind === 'choice') {
    return {
      kind: 'choice',
      stepId: state.step,
      choiceId: step.choiceId,
      choice: story.choices[step.choiceId],
    };
  }
  if (step.kind === 'end') {
    return { kind: 'end' };
  }
  return null;
}

/**
 * 轻量引擎：把纯状态操作、真实随机与存档接起来。界面只通过它行动。
 */
export function createGame({
  story,
  mode = 'normal',
  storage,
  saveStore,
  rng = createCryptoRng(),
  now = () => Date.now(),
  fresh = false,
  testDice = null,
} = {}) {
  if (!story) throw new Error('createGame 需要 story');
  if (mode !== 'normal' && mode !== 'test') throw new Error(`未知模式：${mode}`);

  const problems = validateV03Story(story);
  if (problems.length > 0) {
    throw new Error(`V0.3 剧本校验失败：\n${problems.join('\n')}`);
  }

  const saves = saveStore ?? createSaveStore({ storyId: story.id, mode, storage });
  let loadIssue = null;
  let state = null;

  if (!fresh) {
    const loaded = saves.load();
    if (loaded.error) {
      loadIssue = loaded.error;
    } else if (loaded.envelope) {
      if (isValidState(story, loaded.envelope.state, mode)) {
        state = loaded.envelope.state;
      } else {
        loadIssue = 'invalid-state';
      }
    }
  }

  if (!state) {
    state = initialState(story, mode, {
      testDice: mode === 'test' ? normalizeTestDice(testDice) : null,
      now: now(),
    });
    saves.save(state);
  }

  function commit(next) {
    state = next;
    saves.save(state);
  }

  return {
    get state() {
      return state;
    },
    get loadIssue() {
      return loadIssue;
    },
    get persistence() {
      return saves.available;
    },
    get saveKey() {
      return saves.key;
    },
    pending() {
      return getPending(story, state);
    },
    describe() {
      return getPending(story, state);
    },
    roll() {
      const step = story.flow.steps[state.step];
      if (!step || step.kind !== 'roll') return null;
      if (state.rolls[step.rollKey] != null) return null;
      const table = story.tables[step.table];
      let value = null;
      if (mode === 'test') {
        const specified = state.testDice[step.rollKey];
        if (specified != null) value = specified;
      }
      if (value == null) value = rollDie(table.die, rng);
      const next = applyRoll(story, state, value, { now: now() });
      if (next === state) return null;
      commit(next);
      return { rollKey: step.rollKey, die: table.die, value, row: findRange(table.rows, value) };
    },
    choose(choiceId, optionId) {
      const step = story.flow.steps[state.step];
      if (!step || step.kind !== 'choice' || step.choiceId !== choiceId) return false;
      const next = applyChoice(story, state, choiceId, optionId, { now: now() });
      if (next === state) return false;
      commit(next);
      return true;
    },
    restart() {
      const next = applyRestart(story, state, { now: now() });
      commit(next);
      return next;
    },
    setTestDie(rollKey, value) {
      if (mode !== 'test') return false;
      const next = applySetTestDie(state, rollKey, value, { now: now() });
      if (next === state) return false;
      commit(next);
      return true;
    },
  };
}
