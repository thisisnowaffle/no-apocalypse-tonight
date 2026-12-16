/**
 * 世界状态与游戏引擎。
 *
 * 状态里只保存本局发生过的具体事实：
 * - 已确定的三个骰点
 * - 走到的新闻 / 次级事件 / 选项 / 片段
 * - 正文中出现的“记录：[…]。”事实
 * - 已翻开的正文历史
 * 没有好感、成功率、善恶、稳定度、评分等数值。
 */
import { createSaveStore } from './save.js';
import { createCryptoRng, findRange, rollDie, validateTable } from './dice.js';
import {
  PHASE,
  PHASE_ORDER,
  describePhase,
  resolveRoute,
  getAdvanceTarget,
} from './scheduler.js';

export const STATE_SCHEMA = 1;
export const TEST_DICE_SIDES = Object.freeze([100, 6, 6]);
const BEAT_TYPES = new Set(['scene', 'narration', 'dialogue', 'record', 'form', 'caption']);

function clone(value) {
  return structuredClone(value);
}

export function normalizeTestDice(input) {
  const source = Array.isArray(input) ? input : [];
  return TEST_DICE_SIDES.map((sides, index) => {
    const value = source[index];
    return Number.isInteger(value) && value >= 1 && value <= sides ? value : null;
  });
}

function appendBeat(state, beat) {
  state.history.push({ kind: 'beat', beat });
  if (beat.type === 'record') {
    state.facts.push(beat.raw);
  }
}

function startPhase(story, state, phase) {
  state.phase = phase;
  state.reveal = 0;
  const desc = describePhase(story, state);
  if (desc.kind === 'prose' && desc.blocks.length > 0) {
    state.reveal = 1;
    appendBeat(state, desc.blocks[0]);
  }
  return state;
}

/**
 * 新开一局。第一格正文立即翻开，后续仍由点击推进。
 */
export function initialState(story, mode = 'normal', {
  testDice = null,
  now = Date.now(),
} = {}) {
  if (mode !== 'normal' && mode !== 'test') {
    throw new Error(`未知模式：${mode}`);
  }
  const state = {
    schema: STATE_SCHEMA,
    storyId: story.id,
    mode,
    phase: PHASE.PROLOGUE,
    reveal: 0,
    route: { newsId: null, eventId: null, optionId: null, outcomeId: null },
    rolls: [null, null, null],
    facts: [],
    history: [],
    testDice: mode === 'test' ? normalizeTestDice(testDice) : [null, null, null],
    createdAt: now,
    updatedAt: now,
  };
  startPhase(story, state, PHASE.PROLOGUE);
  return state;
}

/**
 * 点击推进：翻出下一条正文，或在正文读完后进入下一阶段。
 * 骰表未投时无法前进，选择阶段也不能靠“继续”跳过。
 */
export function applyAdvance(story, state, { now = Date.now() } = {}) {
  const target = getAdvanceTarget(story, state);
  if (!target) return state;
  const next = clone(state);
  if (target.action === 'reveal') {
    appendBeat(next, target.beat);
    next.reveal += 1;
  } else if (target.action === 'enter') {
    startPhase(story, next, target.phase);
  }
  next.updatedAt = now;
  return next;
}

/**
 * 写入一次已经产生的骰点。已经投过的位置不会被覆盖，所以不能重投。
 * 这个函数不产生随机数，只接受调用方已经得到的合法骰点。
 */
export function applyRoll(story, state, value, { now = Date.now() } = {}) {
  const desc = describePhase(story, state);
  if (desc.kind !== 'roll') return state;
  const index = desc.rollIndex;
  if (state.rolls[index] != null) return state;
  if (!Number.isInteger(value) || value < 1 || value > desc.die) {
    throw new RangeError(`骰点 ${value} 不在 1D${desc.die} 的范围内`);
  }
  const row = findRange(desc.table, value);
  if (!row) throw new Error(`骰点 ${value} 没有命中任何区间`);

  const next = clone(state);
  next.rolls[index] = value;

  if (index === 0) {
    next.route = { newsId: row.ref, eventId: null, optionId: null, outcomeId: null };
  } else if (index === 1) {
    next.route.eventId = row.ref;
    next.route.optionId = null;
    next.route.outcomeId = null;
  } else {
    next.route.outcomeId = row.ref;
  }

  next.history.push({
    kind: 'roll',
    rollIndex: index,
    die: desc.die,
    value,
    id: desc.id,
    title: desc.title,
    cue: desc.cue,
    resultId: row.ref,
    resultLabel: row.label,
  });
  next.updatedAt = now;
  return next;
}

/**
 * 玩家选定两种追踪方向之一。选完立即进入该选项的前置正文。
 */
export function applyChoice(story, state, optionId, { now = Date.now() } = {}) {
  const desc = describePhase(story, state);
  if (desc.kind !== 'choice') return state;
  const option = desc.options.find((item) => item.id === optionId);
  if (!option) return state;

  const next = clone(state);
  next.route.optionId = option.id;
  next.route.outcomeId = null;
  next.rolls[2] = null;
  next.history.push({ kind: 'choice', id: option.id, label: option.label });
  startPhase(story, next, PHASE.OPTION_LEAD);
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
 * 测试模式专用：修改尚未投出的某一颗骰的指定值。value 传 null 表示随机。
 * 正常模式、已投出的骰子都不会被改动。
 */
export function applySetTestDie(state, index, value, { now = Date.now() } = {}) {
  if (state.mode !== 'test') return state;
  if (!Number.isInteger(index) || index < 0 || index > 2) return state;
  if (state.rolls[index] != null) return state;
  const sides = TEST_DICE_SIDES[index];
  const normalized = value == null ? null : value;
  if (normalized !== null && (!Number.isInteger(normalized) || normalized < 1 || normalized > sides)) {
    return state;
  }
  if (state.testDice[index] === normalized) return state;
  const next = clone(state);
  next.testDice[index] = normalized;
  next.updatedAt = now;
  return next;
}

function isValidBeat(beat) {
  return Boolean(
    beat &&
    typeof beat === 'object' &&
    BEAT_TYPES.has(beat.type) &&
    typeof beat.raw === 'string' &&
    beat.raw.length > 0,
  );
}

function isValidHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.kind === 'beat') return isValidBeat(entry.beat);
  if (entry.kind === 'choice') {
    return typeof entry.id === 'string' && typeof entry.label === 'string';
  }
  if (entry.kind === 'roll') {
    return (
      Number.isInteger(entry.rollIndex) &&
      entry.rollIndex >= 0 &&
      entry.rollIndex <= 2 &&
      Number.isInteger(entry.die) &&
      Number.isInteger(entry.value) &&
      entry.value >= 1 &&
      entry.value <= entry.die &&
      typeof entry.resultLabel === 'string'
    );
  }
  return false;
}

/**
 * 校验一份状态是否仍然可以安全还原到本剧本。
 * 失败时应用会放弃坏档，而不是带着半截状态继续。
 */
export function isValidState(story, state, expectedMode = null) {
  if (!state || typeof state !== 'object') return false;
  if (state.schema !== STATE_SCHEMA || state.storyId !== story.id) return false;
  if (state.mode !== 'normal' && state.mode !== 'test') return false;
  if (expectedMode && state.mode !== expectedMode) return false;
  if (!PHASE_ORDER.includes(state.phase)) return false;
  if (!Number.isInteger(state.reveal) || state.reveal < 0) return false;

  if (!Array.isArray(state.rolls) || state.rolls.length !== 3) return false;
  for (let i = 0; i < 3; i += 1) {
    const value = state.rolls[i];
    if (value == null) continue;
    if (!Number.isInteger(value) || value < 1 || value > TEST_DICE_SIDES[i]) return false;
  }

  const route = state.route;
  if (!route || typeof route !== 'object') return false;
  for (const key of ['newsId', 'eventId', 'optionId', 'outcomeId']) {
    if (route[key] != null && typeof route[key] !== 'string') return false;
  }

  if (!Array.isArray(state.facts) || state.facts.some((fact) => typeof fact !== 'string')) return false;
  if (!Array.isArray(state.history) || state.history.length === 0) return false;
  if (!state.history.every(isValidHistoryEntry)) return false;

  if (!Array.isArray(state.testDice) || state.testDice.length !== 3) return false;
  for (let i = 0; i < 3; i += 1) {
    const value = state.testDice[i];
    if (value == null) continue;
    if (!Number.isInteger(value) || value < 1 || value > TEST_DICE_SIDES[i]) return false;
  }
  if (state.mode === 'normal' && state.testDice.some((value) => value != null)) return false;

  const { news, event, option, outcome } = resolveRoute(story, route);
  if (route.newsId && !news) return false;
  if (route.eventId && (!news || !event || !news.events.includes(event))) return false;
  if (route.optionId && (!event || !option || !event.options.includes(option))) return false;
  if (route.outcomeId && (!option || !outcome || !option.outcomes.includes(outcome))) return false;

  if (state.rolls[0] != null && !news) return false;
  if (news && state.rolls[0] == null) return false;
  if (state.rolls[1] != null && !event) return false;
  if (event && state.rolls[1] == null) return false;
  if (state.rolls[2] != null && !outcome) return false;
  if (outcome && state.rolls[2] == null) return false;

  // 骰点、命中的区间与路线必须彼此一致，避免坏档或手改存档进入错位状态。
  if (state.rolls[0] != null && findRange(story.firstRoll.table, state.rolls[0])?.ref !== route.newsId) {
    return false;
  }
  if (state.rolls[1] != null && findRange(news.secondRoll.table, state.rolls[1])?.ref !== route.eventId) {
    return false;
  }
  if (state.rolls[2] != null && findRange(option.thirdRoll.table, state.rolls[2])?.ref !== route.outcomeId) {
    return false;
  }

  const r = state.rolls;
  switch (state.phase) {
    case PHASE.PROLOGUE:
      if (news || event || option || outcome || r.some((v) => v != null)) return false;
      break;
    case PHASE.FIRST_ROLL:
      if (event || option || outcome || r[1] != null || r[2] != null) return false;
      if ((route.newsId != null) !== (r[0] != null)) return false;
      break;
    case PHASE.NEWS_LEAD:
      if (!news || !r[0] || event || option || outcome || r[1] != null || r[2] != null) return false;
      break;
    case PHASE.SECOND_ROLL:
      if (!news || !r[0] || option || outcome || r[2] != null) return false;
      if ((route.eventId != null) !== (r[1] != null)) return false;
      break;
    case PHASE.EVENT_LEAD:
    case PHASE.CHOICE:
      if (!news || !event || !r[0] || !r[1] || option || outcome || r[2] != null) return false;
      break;
    case PHASE.OPTION_LEAD:
      if (!news || !event || !option || !r[0] || !r[1] || outcome || r[2] != null) return false;
      break;
    case PHASE.THIRD_ROLL:
      if (!news || !event || !option || !r[0] || !r[1]) return false;
      if ((route.outcomeId != null) !== (r[2] != null)) return false;
      break;
    case PHASE.FRAGMENT:
    case PHASE.PAUSED:
      if (!news || !event || !option || !outcome || !r[0] || !r[1] || !r[2]) return false;
      break;
    default:
      return false;
  }

  let desc;
  try {
    desc = describePhase(story, state);
  } catch {
    return false;
  }
  if (desc.kind === 'prose') {
    if (state.reveal < 1 || state.reveal > desc.blocks.length) return false;
  } else if (state.reveal !== 0) {
    return false;
  }

  const historyFacts = state.history
    .filter((entry) => entry.kind === 'beat' && entry.beat.type === 'record')
    .map((entry) => entry.beat.raw);
  if (historyFacts.length !== state.facts.length) return false;
  if (historyFacts.some((fact, index) => fact !== state.facts[index])) return false;

  return true;
}

/**
 * 校验当前剧本数据里的全部骰表。自动测试和引擎启动时都会用。
 */
export function validateStoryTables(story) {
  const problems = [];
  const check = (label, table, sides) => {
    const errors = validateTable(table, sides);
    for (const error of errors) problems.push(`${label}：${error}`);
  };
  check(story.firstRoll.id, story.firstRoll.table, story.firstRoll.die);
  for (const news of story.news) {
    check(news.secondRoll.id, news.secondRoll.table, news.secondRoll.die);
    for (const event of news.events) {
      for (const option of event.options) {
        check(option.id, option.thirdRoll.table, option.thirdRoll.die);
      }
    }
  }
  return problems;
}

/**
 * 轻量引擎：把纯状态操作和存档接起来。界面只通过它行动。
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

  const saves = saveStore ?? createSaveStore({ storyId: story.id, mode, storage });
  const tableProblems = validateStoryTables(story);
  if (tableProblems.length > 0) {
    throw new Error(`剧本骰表校验失败：\n${tableProblems.join('\n')}`);
  }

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
    describe() {
      return describePhase(story, state);
    },
    advance() {
      const next = applyAdvance(story, state, { now: now() });
      if (next === state) return false;
      commit(next);
      return true;
    },
    roll() {
      const desc = describePhase(story, state);
      if (desc.kind !== 'roll' || state.rolls[desc.rollIndex] != null) return null;
      let value = null;
      if (mode === 'test') {
        const specified = state.testDice[desc.rollIndex];
        if (specified != null) value = specified;
      }
      if (value == null) value = rollDie(desc.die, rng);
      const next = applyRoll(story, state, value, { now: now() });
      if (next === state) return null;
      commit(next);
      return { value, die: desc.die, row: findRange(desc.table, value) };
    },
    choose(optionId) {
      const next = applyChoice(story, state, optionId, { now: now() });
      if (next === state) return false;
      commit(next);
      return true;
    },
    restart() {
      const next = applyRestart(story, state, { now: now() });
      commit(next);
      return next;
    },
    setTestDie(index, value) {
      if (mode !== 'test') return false;
      const next = applySetTestDie(state, index, value, { now: now() });
      if (next === state) return false;
      commit(next);
      return true;
    },
  };
}
