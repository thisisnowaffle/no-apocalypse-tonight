/**
 * 界面渲染：只把调度层给的阶段描述和世界状态变成 DOM。
 * 不掷骰、不读写存档，也不改剧情数据。
 */
import { findRange } from '../core/dice.js';
import { getJourney, resolveRoute } from '../core/scheduler.js';

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [name, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (name === 'class') {
        node.className = value;
      } else if (name === 'dataset') {
        for (const [key, val] of Object.entries(value)) {
          if (val != null) node.dataset[key] = String(val);
        }
      } else if (name === 'text') {
        node.textContent = value;
      } else if (name.startsWith('on') && typeof value === 'function') {
        node.addEventListener(name.slice(2).toLowerCase(), value);
      } else if (value === true) {
        node.setAttribute(name, '');
      } else {
        node.setAttribute(name, String(value));
      }
    }
  }
  append(node, children);
  return node;
}

function append(node, children) {
  for (const child of children) {
    if (child == null || child === false) continue;
    if (Array.isArray(child)) {
      append(node, child);
    } else if (child instanceof Node) {
      node.append(child);
    } else {
      node.append(document.createTextNode(String(child)));
    }
  }
}

function roleOf(speaker) {
  if (!speaker) return 'guest';
  if (speaker.includes('台长')) return 'manager';
  if (speaker.includes('主播')) return 'anchor';
  if (speaker.includes('外勤')) return 'field';
  if (speaker.includes('临时工')) return 'temp';
  return 'guest';
}

/**
 * 渲染一条正文。raw 永远通过 textContent 呈现，不拼 HTML。
 */
export function renderBeat(beat, { animate = false } = {}) {
  const cls = `beat beat--${beat.type}${animate ? ' is-new' : ''}`;
  if (beat.type === 'scene') {
    return el('p', { class: cls, dataset: { beatType: 'scene' } },
      el('span', { class: 'beat__scene-mark', 'aria-hidden': 'true' }, '▸'),
      el('span', { class: 'beat__raw' }, beat.raw),
    );
  }
  if (beat.type === 'record') {
    return el('aside', { class: cls, dataset: { beatType: 'record' }, 'aria-label': '本局记录' },
      el('span', { class: 'beat__record-mark', 'aria-hidden': 'true' }, '▣'),
      el('p', { class: 'beat__record-raw' }, beat.raw),
    );
  }
  if (beat.type === 'form') {
    return el('p', { class: cls, dataset: { beatType: 'form' } }, beat.raw);
  }
  if (beat.type === 'caption') {
    return el('p', { class: cls, dataset: { beatType: 'caption' } }, beat.raw);
  }
  if (beat.type === 'dialogue') {
    const children = [];
    if (beat.speaker || beat.action) {
      const labelChildren = [];
      if (beat.speaker) {
        labelChildren.push(el('span', { class: 'speaker__avatar', 'aria-hidden': 'true' }, beat.speaker.slice(0, 1)));
        labelChildren.push(el('span', { class: 'speaker__name' }, beat.speaker));
      }
      if (beat.action) {
        labelChildren.push(el('span', { class: 'speaker__action' }, beat.action));
      }
      children.push(el('div', { class: 'speaker-row' }, labelChildren));
    }
    children.push(el('p', { class: 'speech' }, beat.text));
    return el('div', {
      class: cls,
      dataset: { beatType: 'dialogue', role: roleOf(beat.speaker) },
    }, children);
  }
  return el('p', { class: cls, dataset: { beatType: 'narration' } }, beat.raw);
}

function phaseHeading(desc) {
  if (desc.kind === 'roll') return desc.title ?? desc.cue ?? '';
  return desc.title ?? '';
}

export function renderSceneSlate(desc, story) {
  const heading = desc.kind === 'pause'
    ? (story?.meta?.title ?? '')
    : phaseHeading(desc);
  return el('header', { class: 'scene-slate' },
    el('span', { class: 'scene-slate__id', dataset: { slateId: desc.id ?? '' } }, desc.id ? `CUT ${desc.id}` : 'CUT'),
    el('h2', { class: 'scene-slate__title' }, heading),
  );
}

export function renderContinuePanel() {
  return el('div', { class: 'interaction interaction--continue' },
    el('button', {
      class: 'btn btn--primary',
      type: 'button',
      dataset: { action: 'advance' },
    }, '继续'),
    el('span', { class: 'continue-hint', 'aria-hidden': 'true' }, '点击正文，或按空格'),
  );
}

export function renderRollPanel(desc, state, { mode = 'normal' } = {}) {
  const value = state.rolls[desc.rollIndex];
  const hit = value == null ? null : findRange(desc.table, value);
  const panel = el('section', {
    class: 'interaction interaction--roll',
    dataset: { rollIndex: desc.rollIndex, phase: desc.phase },
    'aria-label': `1D${desc.die} 骰表`,
  });

  if (value == null) {
    panel.append(el('p', { class: 'roll-waiting' },
      el('span', { class: 'roll-waiting__die' }, `1D${desc.die}`),
      el('span', null, '尚未投掷'),
    ));
  } else {
    panel.append(el('p', { class: 'roll-readout', role: 'status' },
      el('span', { class: 'roll-readout__die' }, `1D${desc.die}`),
      el('span', { class: 'roll-readout__arrow', 'aria-hidden': 'true' }, '→'),
      el('strong', { class: 'roll-readout__value' }, String(value)),
    ));
  }

  const headerLabel = desc.phase === 'firstRoll' ? '新闻' : '事件';
  const table = el('table', { class: 'dice-table' },
    el('thead', null, el('tr', null,
      el('th', { scope: 'col' }, '骰点'),
      el('th', { scope: 'col' }, headerLabel),
    )),
    el('tbody', null, desc.table.map((row) => {
      const matched = hit && hit.ref === row.ref && hit.min === row.min && hit.max === row.max;
      return el('tr', {
        class: matched ? 'is-hit' : null,
        dataset: { ref: row.ref, min: row.min, max: row.max },
        'aria-current': matched ? 'true' : null,
      },
        el('td', { class: 'dice-range' }, `${row.min}～${row.max}`),
        el('td', { class: 'dice-label' }, row.label),
      );
    })),
  );

  panel.append(el('div', { class: 'dice-table-wrap' }, table));

  const controls = el('div', { class: 'interaction-controls' });
  if (value == null) {
    controls.append(el('button', {
      class: 'btn btn--primary',
      type: 'button',
      dataset: { action: 'roll' },
    }, `掷 1D${desc.die}`));
    if (mode === 'test' && state.testDice[desc.rollIndex] != null) {
      controls.append(el('span', { class: 'test-preset' }, `测试预置：${state.testDice[desc.rollIndex]}`));
    }
  } else {
    controls.append(el('button', {
      class: 'btn btn--primary',
      type: 'button',
      dataset: { action: 'advance' },
    }, '继续'));
    controls.append(el('span', { class: 'continue-hint', 'aria-hidden': 'true' }, '已确定，不可重投'));
  }
  panel.append(controls);
  return panel;
}

export function renderChoicePanel(desc) {
  return el('section', { class: 'interaction interaction--choice', dataset: { phase: desc.phase } },
    el('div', { class: 'choice-list' }, desc.options.map((option, index) => el('button', {
      class: 'choice',
      type: 'button',
      dataset: { action: 'choice', optionId: option.id },
    },
      el('span', { class: 'choice__index', 'aria-hidden': 'true' }, String(index + 1).padStart(2, '0')),
      el('span', { class: 'choice__label' }, option.label),
      el('span', { class: 'choice__arrow', 'aria-hidden': 'true' }, '→'),
    ))),
  );
}

/**
 * 当前阶段的主卡片。暂停页有独立排版，不使用普通分镜卡片。
 */
export function renderStory(desc, state, {
  mode = 'normal',
  animateLast = false,
  phaseChanged = false,
  story,
} = {}) {
  const sheet = el('section', {
    class: `story-sheet story-sheet--${desc.kind}${phaseChanged ? ' story-sheet--cut' : ''}`,
    id: 'story-sheet',
    dataset: { phase: desc.phase, kind: desc.kind },
    'aria-label': '剧情正文',
  });

  if (desc.kind === 'pause') {
    sheet.append(renderPausePanel(story, state));
    return sheet;
  }

  sheet.append(renderSceneSlate(desc));

  if (desc.kind === 'prose') {
    const beats = desc.blocks.slice(0, state.reveal);
    const body = el('div', { class: 'beats', id: 'beats' });
    beats.forEach((beat, index) => {
      body.append(renderBeat(beat, { animate: animateLast && index === beats.length - 1 }));
    });
    sheet.append(body);
    sheet.append(renderContinuePanel());
  } else if (desc.kind === 'roll') {
    sheet.append(renderRollPanel(desc, state, { mode }));
  } else if (desc.kind === 'choice') {
    sheet.append(renderChoicePanel(desc));
  }

  return sheet;
}

function renderJourneyList(story, state, { compact = false } = {}) {
  const journey = getJourney(story, state);
  if (journey.length === 0) {
    return el('p', { class: 'rundown-empty' }, '还没有确定任何步骤。');
  }
  return el('ol', { class: `journey${compact ? ' journey--compact' : ''}`, 'aria-label': '本局轨迹' },
    journey.map((step, index) => el('li', { class: 'journey__item', dataset: { step: step.key } },
      el('div', { class: 'journey__top' },
        el('span', { class: 'journey__stage' }, step.stage),
        step.value != null
          ? el('span', { class: 'journey__die' }, `1D${step.die} → ${step.value}`)
          : null,
      ),
      el('p', { class: 'journey__title' }, step.title),
      step.hit ? el('p', { class: 'journey__hit' }, `命中：${step.hit}`) : null,
    )),
  );
}

export function renderDiceStrip(state) {
  const labels = [
    ['首骰', '1D100'],
    ['次骰', '1D6'],
    ['末骰', '1D6'],
  ];
  return el('div', { class: 'dice-strip', 'aria-label': '三次强制骰' },
    labels.map(([kicker, die], index) => el('div', {
      class: `dice-cell${state.rolls[index] != null ? ' is-done' : ''}`,
      dataset: { diceIndex: index },
    },
      el('span', { class: 'dice-cell__kicker' }, kicker),
      el('span', { class: 'dice-cell__die' }, die),
      el('strong', { class: 'dice-cell__value' }, state.rolls[index] != null ? String(state.rolls[index]) : '—'),
    )),
  );
}

export function renderRundown({ story, state, includeHeading = true, includeRestart = true }) {
  const wrap = el('div', { class: 'rundown__inner' });
  if (includeHeading) {
    wrap.append(el('h2', { class: 'rundown__title' }, '本局记录'));
  }
  wrap.append(renderDiceStrip(state));
  wrap.append(el('h3', { class: 'rundown__subtitle' }, '已发生'));
  wrap.append(renderJourneyList(story, state, { compact: true }));
  if (state.facts.length > 0) {
    wrap.append(el('h3', { class: 'rundown__subtitle' }, '事实'));
    wrap.append(el('ul', { class: 'rundown-facts' }, state.facts.map((fact) => el('li', null, fact))));
  }
  if (includeRestart) {
    wrap.append(el('div', { class: 'rundown__actions' },
      el('button', {
        class: 'btn btn--quiet',
        type: 'button',
        dataset: { action: 'restart' },
      }, '重新开始'),
    ));
  }
  return wrap;
}

export function renderHistory(story, state) {
  const list = el('div', { class: 'history-list', id: 'history-list', dataset: { historyCount: state.history.length } });
  for (const entry of state.history) {
    if (entry.kind === 'beat') {
      list.append(el('div', { class: 'history-entry history-entry--beat' }, renderBeat(entry.beat)));
    } else if (entry.kind === 'choice') {
      list.append(el('article', { class: 'history-entry history-entry--choice' },
        el('span', { class: 'history-entry__tag' }, '玩家选择'),
        el('p', { class: 'history-entry__text' }, entry.label),
      ));
    } else if (entry.kind === 'roll') {
      list.append(el('article', { class: 'history-entry history-entry--roll' },
        el('div', { class: 'history-entry__tagrow' },
          el('span', { class: 'history-entry__tag' }, '骰点'),
          el('span', { class: 'history-entry__dice' }, `1D${entry.die} → ${entry.value}`),
        ),
        entry.title || entry.cue ? el('p', { class: 'history-entry__context' }, entry.title ?? entry.cue) : null,
        el('p', { class: 'history-entry__text' }, entry.resultLabel),
      ));
    }
  }
  return list;
}

/**
 * 暂停页。故意不写“真结局 / 评分 / 好感”等评价，只列本局轨迹与事实。
 */
export function renderPausePanel(story, state) {
  const { news, event, option, outcome } = resolveRoute(story, state.route);
  const wrap = el('div', { class: 'pause', id: 'pause-panel' });

  wrap.append(el('div', { class: 'pause__banner' },
    el('p', { class: 'pause__kicker' }, 'PAUSED'),
    el('h2', { class: 'pause__title' }, '本集暂停'),
    el('p', { class: 'pause__subtitle' }, outcome ? `《${outcome.title}》` : ''),
    el('p', { class: 'pause__code' }, `分镜编号：${[news?.id, event?.id, option?.id, outcome?.id].filter(Boolean).join(' / ')}`),
  ));

  wrap.append(el('section', { class: 'pause__section', 'aria-label': '本局轨迹' },
    el('h3', { class: 'pause__section-title' }, '本局轨迹'),
    renderJourneyList(story, state),
  ));

  if (state.facts.length > 0) {
    wrap.append(el('section', { class: 'pause__section', 'aria-label': '末尾事实' },
      el('h3', { class: 'pause__section-title' }, '末尾事实'),
      el('div', { class: 'pause__fact' }, state.facts.map((fact) => el('p', { class: 'beat__record-raw' }, fact))),
    ));
  }

  wrap.append(el('div', { class: 'pause__actions' },
    el('button', { class: 'btn btn--primary', type: 'button', dataset: { action: 'restart-now' } }, '新开一局'),
    el('button', { class: 'btn btn--outline', type: 'button', dataset: { action: 'history' } }, '回看本集'),
  ));
  return wrap;
}

export function renderHistoryDialogContent(story, state) {
  const body = el('div', { class: 'dialog-scroll' });
  if (state.history.length === 0) {
    body.append(el('p', { class: 'dialog-empty' }, '本局还没有可回看的内容。'));
  } else {
    body.append(renderHistory(story, state));
  }
  return body;
}

export function renderRecordBody(story, state) {
  return renderRundown({ story, state, includeHeading: false, includeRestart: true });
}
