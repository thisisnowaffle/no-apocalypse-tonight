/**
 * 事件调度：把世界状态（骰子、路线、阶段）翻译成当前阶段该展示什么。
 *
 * 这里不掷骰，也不改存档；只负责：
 * - 当前阶段 → 正文 / 骰表 / 选择 / 暂停
 * - 下一阶段是什么
 * - 当前已经确定的路线片段
 */
import { findRange } from './dice.js';
import { parseProse } from '../ui/parser.js';

export const PHASE = Object.freeze({
  PROLOGUE: 'prologue',
  FIRST_ROLL: 'firstRoll',
  NEWS_LEAD: 'newsLead',
  SECOND_ROLL: 'secondRoll',
  EVENT_LEAD: 'eventLead',
  CHOICE: 'choice',
  OPTION_LEAD: 'optionLead',
  THIRD_ROLL: 'thirdRoll',
  FRAGMENT: 'fragment',
  PAUSED: 'paused',
});

export const PHASE_ORDER = Object.freeze([
  PHASE.PROLOGUE,
  PHASE.FIRST_ROLL,
  PHASE.NEWS_LEAD,
  PHASE.SECOND_ROLL,
  PHASE.EVENT_LEAD,
  PHASE.CHOICE,
  PHASE.OPTION_LEAD,
  PHASE.THIRD_ROLL,
  PHASE.FRAGMENT,
  PHASE.PAUSED,
]);

export const ROLL_INDEX = Object.freeze({
  [PHASE.FIRST_ROLL]: 0,
  [PHASE.SECOND_ROLL]: 1,
  [PHASE.THIRD_ROLL]: 2,
});

const NEXT_PHASE = Object.freeze({
  [PHASE.PROLOGUE]: PHASE.FIRST_ROLL,
  [PHASE.FIRST_ROLL]: PHASE.NEWS_LEAD,
  [PHASE.NEWS_LEAD]: PHASE.SECOND_ROLL,
  [PHASE.SECOND_ROLL]: PHASE.EVENT_LEAD,
  [PHASE.EVENT_LEAD]: PHASE.CHOICE,
  [PHASE.OPTION_LEAD]: PHASE.THIRD_ROLL,
  [PHASE.THIRD_ROLL]: PHASE.FRAGMENT,
  [PHASE.FRAGMENT]: PHASE.PAUSED,
});

export function resolveRoute(story, route = {}) {
  const news = route.newsId ? story.news.find((item) => item.id === route.newsId) ?? null : null;
  const event = news && route.eventId
    ? news.events.find((item) => item.id === route.eventId) ?? null
    : null;
  const option = event && route.optionId
    ? event.options.find((item) => item.id === route.optionId) ?? null
    : null;
  const outcome = option && route.outcomeId
    ? option.outcomes.find((item) => item.id === route.outcomeId) ?? null
    : null;
  return { news, event, option, outcome };
}

function requireRoutePart(value, name) {
  if (!value) throw new Error(`当前状态缺少已确定的 ${name}`);
  return value;
}

function prose(id, title, text) {
  return {
    kind: 'prose',
    id,
    title,
    blocks: parseProse(text),
    fragmentTitle: null,
  };
}

/**
 * 当前阶段的展示描述。
 * kind = prose 时 blocks 为全部正文节拍，state.reveal 表示已经翻出几条。
 */
export function describePhase(story, state) {
  const route = resolveRoute(story, state.route);
  switch (state.phase) {
    case PHASE.PROLOGUE:
      return {
        ...prose(story.prologue.id, story.prologue.title, story.prologue.prose),
        phase: state.phase,
      };
    case PHASE.FIRST_ROLL:
      return {
        kind: 'roll',
        phase: state.phase,
        rollIndex: 0,
        id: story.firstRoll.id,
        title: story.firstRoll.title,
        die: story.firstRoll.die,
        cue: null,
        table: story.firstRoll.table,
      };
    case PHASE.NEWS_LEAD: {
      const news = requireRoutePart(route.news, '新闻');
      return {
        ...prose(news.id, news.title, news.lead),
        phase: state.phase,
      };
    }
    case PHASE.SECOND_ROLL: {
      const news = requireRoutePart(route.news, '新闻');
      return {
        kind: 'roll',
        phase: state.phase,
        rollIndex: 1,
        id: news.secondRoll.id,
        title: news.secondRoll.title,
        die: news.secondRoll.die,
        cue: null,
        table: news.secondRoll.table,
      };
    }
    case PHASE.EVENT_LEAD: {
      const event = requireRoutePart(route.event, '次级事件');
      return {
        ...prose(event.id, event.title, event.lead),
        phase: state.phase,
      };
    }
    case PHASE.CHOICE: {
      const event = requireRoutePart(route.event, '次级事件');
      return {
        kind: 'choice',
        phase: state.phase,
        id: event.id,
        title: event.choicePrompt,
        prompt: event.choicePrompt,
        options: event.options,
      };
    }
    case PHASE.OPTION_LEAD: {
      const option = requireRoutePart(route.option, '追踪方向');
      return {
        ...prose(option.id, option.label, option.lead),
        phase: state.phase,
      };
    }
    case PHASE.THIRD_ROLL: {
      const option = requireRoutePart(route.option, '追踪方向');
      return {
        kind: 'roll',
        phase: state.phase,
        rollIndex: 2,
        id: option.id,
        title: null,
        die: option.thirdRoll.die,
        cue: option.thirdRoll.cue,
        table: option.thirdRoll.table,
      };
    }
    case PHASE.FRAGMENT: {
      const outcome = requireRoutePart(route.outcome, '后续事件');
      return {
        ...prose(outcome.id, `《${outcome.title}》`, outcome.body),
        fragmentTitle: outcome.title,
        phase: state.phase,
      };
    }
    case PHASE.PAUSED:
      return {
        kind: 'pause',
        phase: state.phase,
        id: null,
        title: '本集暂停',
      };
    default:
      throw new Error(`未知阶段：${state.phase}`);
  }
}

/**
 * 点击“继续”之后会发生什么。
 * 返回：
 *   { action: 'reveal', beat }    翻出当前阶段的下一条正文
 *   { action: 'enter', phase }    进入下一阶段（进入后由状态层翻出该阶段第一条正文）
 *   null                          当前不能继续（等投骰 / 等选择 / 已暂停）
 */
export function getAdvanceTarget(story, state) {
  const desc = describePhase(story, state);
  if (desc.kind === 'prose') {
    if (state.reveal < desc.blocks.length) {
      return { action: 'reveal', beat: desc.blocks[state.reveal] };
    }
    if (state.phase === PHASE.FRAGMENT) {
      return { action: 'enter', phase: PHASE.PAUSED };
    }
    const next = NEXT_PHASE[state.phase];
    return next ? { action: 'enter', phase: next } : null;
  }
  if (desc.kind === 'roll') {
    const rolled = state.rolls[desc.rollIndex] != null;
    if (!rolled) return null;
    const next = NEXT_PHASE[state.phase];
    return next ? { action: 'enter', phase: next } : null;
  }
  return null;
}

/**
 * 已经发生的路线，供侧栏和暂停页使用。
 * 每个 step 都来自已确定的骰点或选项；没走到的阶段不会出现。
 */
export function getJourney(story, state) {
  const { news, event, option, outcome } = resolveRoute(story, state.route);
  const steps = [];

  if (news) {
    const first = state.rolls[0] == null ? null : findRange(story.firstRoll.table, state.rolls[0]);
    steps.push({
      key: 'news',
      stage: '新闻',
      id: news.id,
      title: news.title,
      die: story.firstRoll.die,
      value: state.rolls[0],
      hit: first?.label ?? null,
    });
  }
  if (event) {
    const second = state.rolls[1] == null ? null : findRange(news.secondRoll.table, state.rolls[1]);
    steps.push({
      key: 'event',
      stage: '次级事件',
      id: event.id,
      title: event.title,
      die: news.secondRoll.die,
      value: state.rolls[1],
      hit: second?.label ?? null,
    });
  }
  if (option) {
    steps.push({
      key: 'choice',
      stage: '追踪方向',
      id: option.id,
      title: option.label,
      die: null,
      value: null,
      hit: null,
    });
  }
  if (outcome) {
    const third = state.rolls[2] == null ? null : findRange(option.thirdRoll.table, state.rolls[2]);
    steps.push({
      key: 'outcome',
      stage: '后续事件',
      id: outcome.id,
      title: `《${outcome.title}》`,
      die: option.thirdRoll.die,
      value: state.rolls[2],
      hit: third?.label ?? null,
    });
  }

  return steps;
}
