/**
 * V0.3 界面渲染：把已经记录的 feed 和当前待办步骤变成 DOM。
 * 不投骰、不读写存档、不决定剧情；所有剧情文字来自 story 数据。
 */
import { el } from './render.js';
import { parseV03Prose } from './v03-parser.js';
import {
  BOSS_TEXT,
  MOOD_TEXT,
  PATH_TEXT,
  PROOF_TEXT,
  ROLL_TEXT,
  labelOr,
} from './v03-labels.js';

function roleClassOf(speaker) {
  if (!speaker) return 'guest';
  if (speaker.includes('台长')) return 'manager';
  if (speaker.includes('主播')) return 'anchor';
  if (speaker.includes('外勤')) return 'field';
  if (speaker.includes('临时工')) return 'temp';
  if (speaker === '甲方' || speaker === '老板' || speaker === '负责人') return 'boss';
  if (speaker === '椅子') return 'chair';
  if (speaker === '观众') return 'viewer';
  if (speaker === '教员') return 'teacher';
  if (speaker === '大姐' || speaker === '员工' || speaker === '投诉人' || speaker === '保安') return 'staff';
  return 'guest';
}

export function renderV03Beat(beat) {
  const base = `beat beat--${beat.type}`;
  switch (beat.type) {
    case 'scene':
      return el(
        'p',
        { class: base, dataset: { beatType: 'scene' } },
        el('span', { class: 'beat__scene-mark', 'aria-hidden': 'true' }, '▸'),
        el('span', { class: 'beat__raw' }, beat.text),
      );
    case 'host':
      return el(
        'aside',
        { class: base, dataset: { beatType: 'host' }, 'aria-label': '楼主发言' },
        el('span', { class: 'host-badge' }, '楼主'),
        el('p', { class: 'host-text' }, beat.text),
      );
    case 'record':
      return el(
        'aside',
        { class: base, dataset: { beatType: 'record' }, 'aria-label': '素材记录' },
        el('div', { class: 'record-head' }, el('span', { class: 'record-prefix' }, beat.prefix)),
        el('p', { class: 'record-text' }, beat.description),
        beat.fact
          ? el(
              'p',
              { class: 'record-fact' },
              el('span', { class: 'record-fact__label' }, '新事实'),
              beat.fact,
            )
          : null,
      );
    case 'form':
      return el('p', { class: base, dataset: { beatType: 'form' } }, beat.raw);
    case 'dialogue': {
      const children = [];
      if (beat.speaker || beat.action) {
        const rowChildren = [];
        if (beat.speaker) {
          rowChildren.push(
            el('span', { class: 'speaker__avatar', 'aria-hidden': 'true' }, beat.speaker.slice(0, 1)),
          );
          rowChildren.push(el('span', { class: 'speaker__name' }, beat.speaker));
        }
        if (beat.action) {
          rowChildren.push(el('span', { class: 'speaker__action' }, beat.action));
        }
        children.push(el('div', { class: 'speaker-row' }, rowChildren));
      }
      children.push(el('p', { class: 'speech' }, beat.text));
      if (beat.after) children.push(el('p', { class: 'beat__after' }, beat.after));
      return el(
        'div',
        {
          class: base,
          dataset: { beatType: 'dialogue', role: roleClassOf(beat.speaker) },
        },
        children,
      );
    }
    default:
      return el('p', { class: base, dataset: { beatType: 'narration' } }, beat.raw);
  }
}

function tableHeaders(table) {
  const headers = table.headers ? [...table.headers] : ['骰点', '结果'];
  const widest = Math.max(...table.rows.map((row) => row.cells.length + 1), 2);
  while (headers.length < widest) headers.push('结果');
  return headers;
}

function renderDiceTable(table, { hit = null } = {}) {
  const headers = tableHeaders(table);
  const head = el(
    'thead',
    null,
    el(
      'tr',
      null,
      headers.map((header) => el('th', { scope: 'col' }, header)),
    ),
  );
  const body = el(
    'tbody',
    null,
    table.rows.map((row) => {
      const matched = Boolean(
        hit &&
          hit.ref === row.ref &&
          hit.min === row.min &&
          hit.max === row.max,
      );
      const cells = [el('td', { class: 'dice-range' }, `${row.min}～${row.max}`)];
      row.cells.forEach((cell) => cells.push(el('td', { class: 'dice-label' }, cell)));
      while (cells.length < headers.length) cells.push(el('td', { class: 'dice-label' }, ''));
      return el(
        'tr',
        {
          class: matched ? 'is-hit' : null,
          dataset: { ref: row.ref, min: row.min, max: row.max },
          'aria-current': matched ? 'true' : null,
        },
        cells,
      );
    }),
  );
  return el('div', { class: 'dice-table-wrap' }, el('table', { class: 'dice-table' }, head, body));
}

function renderRollCard(entry, story) {
  const table = story.tables[entry.tableId];
  const card = el('article', {
    class: 'post post--roll',
    dataset: { entryKind: 'roll', rollKey: entry.rollKey },
  });
  card.append(
    el(
      'header',
      { class: 'roll-card__head' },
      el('p', { class: 'post__kicker' }, `骰点 · ${ROLL_TEXT[entry.rollKey] ?? `1D${entry.die}`}`),
      el('h2', { class: 'roll-card__title' }, entry.title ?? ''),
      el(
        'p',
        { class: 'roll-card__value', role: 'status' },
        el('span', { class: 'roll-card__die' }, `1D${entry.die}`),
        el('span', { class: 'roll-card__arrow', 'aria-hidden': 'true' }, '→'),
        el('strong', null, String(entry.value)),
      ),
    ),
  );
  if (entry.caption) card.append(el('p', { class: 'dice-caption' }, entry.caption));
  card.append(
    renderDiceTable(table, {
      hit: { ref: entry.ref, min: entry.min, max: entry.max },
    }),
  );
  card.append(
    el(
      'p',
      { class: 'roll-card__hit' },
      `命中 ${entry.min}～${entry.max}：${entry.label}`,
    ),
  );
  return card;
}

function renderChoiceCard(entry, story) {
  const choice = story.choices[entry.choiceId];
  const card = el('article', {
    class: 'post post--choice',
    dataset: { entryKind: 'choice', choiceId: entry.choiceId },
  });
  card.append(
    el(
      'header',
      { class: 'post__head' },
      el('p', { class: 'post__kicker' }, '玩家选择'),
      el('h2', { class: 'post__title' }, choice?.title ?? entry.title),
    ),
  );
  card.append(
    el(
      'ol',
      { class: 'choice-history' },
      (choice?.options ?? []).map((option) => {
        const chosen = option.id === entry.optionId;
        return el(
          'li',
          {
            class: chosen ? 'is-chosen' : null,
            'aria-current': chosen ? 'true' : null,
          },
          el('span', { class: 'choice-history__label' }, option.label),
          chosen ? el('span', { class: 'choice-history__mark' }, '已选') : null,
        );
      }),
    ),
  );
  return card;
}

function renderFactChip(fact) {
  return el(
    'aside',
    { class: 'fact-chip', 'aria-label': '本局新事实' },
    el('p', { class: 'fact-chip__label' }, '新事实'),
    el('p', { class: 'fact-chip__text' }, fact),
  );
}

function renderSceneCard(entry) {
  const card = el('article', {
    class: 'post post--scene',
    dataset: { entryKind: 'scene', step: entry.step },
  });
  if (entry.title) {
    card.append(
      el(
        'header',
        { class: 'post__head' },
        el('h2', { class: 'post__title' }, entry.title),
      ),
    );
  }
  const body = el('div', { class: 'post__body' });
  for (const segment of entry.segments) {
    if (segment.title && segment.title !== entry.title) {
      body.append(el('h3', { class: 'post__subtitle' }, segment.title));
    }
    const beats = el('div', { class: 'beats' });
    for (const beat of parseV03Prose(segment.text)) beats.append(renderV03Beat(beat));
    body.append(beats);
    if (segment.source === 'lookup' && segment.fact) body.append(renderFactChip(segment.fact));
  }
  card.append(body);
  return card;
}

export function renderFeedEntries(story, state) {
  const feed = el('div', { class: 'feed', id: 'story-feed' });
  for (const entry of state.feed) {
    if (entry.kind === 'scene') feed.append(renderSceneCard(entry));
    else if (entry.kind === 'roll') feed.append(renderRollCard(entry, story));
    else if (entry.kind === 'choice') feed.append(renderChoiceCard(entry, story));
  }
  return feed;
}

function renderPendingRoll(pending, state, { mode }) {
  const table = pending.table;
  const card = el('section', {
    class: 'pending pending--roll',
    id: 'pending-card',
    dataset: { pendingKind: 'roll', rollKey: pending.rollKey, tableId: pending.tableId },
    'aria-label': `${table.title}，1D${table.die}`,
  });
  card.append(
    el(
      'header',
      { class: 'pending__head' },
      el('p', { class: 'pending__kicker' }, '等待投骰'),
      el('h2', { class: 'pending__title' }, table.title),
      el('p', { class: 'pending__die' }, `1D${table.die}`),
    ),
  );
  if (table.caption) card.append(el('p', { class: 'dice-caption' }, table.caption));
  card.append(renderDiceTable(table));
  const controls = el('div', { class: 'pending__controls' });
  controls.append(
    el(
      'button',
      {
        class: 'btn btn--primary btn--roll',
        type: 'button',
        dataset: { action: 'roll' },
      },
      `掷 1D${table.die}`,
    ),
  );
  if (mode === 'test' && state.testDice[pending.rollKey] != null) {
    controls.append(
      el('span', { class: 'test-preset' }, `测试预置：${state.testDice[pending.rollKey]}`),
    );
  }
  controls.append(el('span', { class: 'pending__hint' }, '结果一经确定不可重投。'));
  card.append(controls);
  return card;
}

function renderPendingChoice(pending) {
  const choice = pending.choice;
  const card = el('section', {
    class: 'pending pending--choice',
    id: 'pending-card',
    dataset: { pendingKind: 'choice', choiceId: pending.choiceId },
    'aria-label': choice.title,
  });
  card.append(
    el(
      'header',
      { class: 'pending__head' },
      el('p', { class: 'pending__kicker' }, '等待选择'),
      el('h2', { class: 'pending__title' }, choice.title),
    ),
  );
  card.append(
    el(
      'div',
      { class: 'choice-list' },
      choice.options.map((option) =>
        el(
          'button',
          {
            class: 'choice',
            type: 'button',
            dataset: {
              action: 'choice',
              choiceId: pending.choiceId,
              optionId: option.id,
            },
          },
          el('span', { class: 'choice__label' }, option.label),
          el('span', { class: 'choice__arrow', 'aria-hidden': 'true' }, '→'),
        ),
      ),
    ),
  );
  card.append(el('p', { class: 'pending__hint' }, '选择后自动追加后续正文。'));
  return card;
}

function summaryItems(story, state, { includeEnding = true } = {}) {
  const items = [
    ['情绪', labelOr(state.mood, MOOD_TEXT)],
    ['负责人', labelOr(state.boss, BOSS_TEXT)],
    ['路线', labelOr(state.path, PATH_TEXT)],
    ['事件', state.eventId ?? '—'],
    [
      '素材',
      state.material
        ? `${state.material} · ${story.materials[state.material]?.title ?? ''}`
        : '—',
    ],
  ];
  if (includeEnding) {
    items.push([
      '末场事件',
      state.ending
        ? `${state.ending}《${story.endings[state.ending]?.title ?? ''}》`
        : '—',
    ]);
  }
  return items;
}

function renderSummaryList(story, state, options) {
  return el(
    'dl',
    { class: 'status-list' },
    summaryItems(story, state, options).map(([term, value]) =>
      el('div', { class: 'status-list__row' }, el('dt', null, term), el('dd', null, value)),
    ),
  );
}

function renderRollList(state) {
  const entries = Object.entries(state.rolls).filter(([, roll]) => roll != null);
  if (entries.length === 0) return el('p', { class: 'record-empty' }, '尚未投骰。');
  return el(
    'ul',
    { class: 'record-list' },
    entries.map(([rollKey, roll]) =>
      el(
        'li',
        { class: 'record-list__row' },
        el('span', { class: 'record-list__label' }, ROLL_TEXT[rollKey] ?? rollKey),
        el('span', { class: 'record-list__value' }, `${roll.value}（命中 ${roll.ref}）`),
      ),
    ),
  );
}

function renderChoiceList(story, state) {
  const entries = Object.entries(state.choices).filter(([, optionId]) => optionId != null);
  if (entries.length === 0) return el('p', { class: 'record-empty' }, '尚未做出选择。');
  return el(
    'ul',
    { class: 'record-list record-list--choices' },
    entries.map(([choiceId, optionId]) => {
      const choice = story.choices[choiceId];
      const option = choice?.options.find((item) => item.id === optionId);
      return el(
        'li',
        { class: 'record-list__row' },
        el('span', { class: 'record-list__label' }, choice?.title ?? choiceId),
        el('span', { class: 'record-list__value' }, option?.label ?? optionId),
      );
    }),
  );
}

function renderFacts(state) {
  if (state.facts.length === 0) return el('p', { class: 'record-empty' }, '还没有已记录事实。');
  return el('ul', { class: 'fact-list' }, state.facts.map((fact) => el('li', null, fact)));
}

function renderRecordButtons() {
  return el(
    'div',
    { class: 'record-actions' },
    el('button', { class: 'btn btn--ghost btn--small', type: 'button', dataset: { action: 'history' } }, '完整剧情'),
    el('button', { class: 'btn btn--ghost btn--small', type: 'button', dataset: { action: 'copy' } }, '复制记录'),
    el('button', { class: 'btn btn--ghost btn--small', type: 'button', dataset: { action: 'download' } }, '导出记录'),
    el('button', { class: 'btn btn--quiet btn--small', type: 'button', dataset: { action: 'restart' } }, '重新开始'),
  );
}

export function renderRecordBody(story, state) {
  return el(
    'div',
    { class: 'record-panel' },
    el('section', { class: 'record-section' }, el('h3', { class: 'record-section__title' }, '本局状态'), renderSummaryList(story, state)),
    el('section', { class: 'record-section' }, el('h3', { class: 'record-section__title' }, '骰点'), renderRollList(state)),
    el('section', { class: 'record-section' }, el('h3', { class: 'record-section__title' }, '选择'), renderChoiceList(story, state)),
    el('section', { class: 'record-section' }, el('h3', { class: 'record-section__title' }, '本局事实'), renderFacts(state)),
    renderRecordButtons(),
  );
}

export function renderRundown(story, state) {
  const wrap = el('div', { class: 'rundown__inner' });
  wrap.append(el('h2', { class: 'rundown__title' }, '本局记录'));
  wrap.append(renderRecordBody(story, state));
  return wrap;
}

export function renderEndPanel(story, state) {
  const ending = state.ending ? story.endings[state.ending] : null;
  const card = el('section', {
    class: 'end-panel',
    id: 'end-panel',
    'aria-label': '本集结束',
  });
  card.append(
    el('p', { class: 'end-panel__kicker' }, '本集结束'),
    el('h2', { class: 'end-panel__title' }, `《${story.meta.episode}》`),
  );
  card.append(
    el(
      'div',
      { class: 'end-panel__proof', role: 'status' },
      el('p', { class: 'end-panel__proof-label' }, '实习证明'),
      el(
        'p',
        { class: 'end-panel__proof-value' },
        labelOr(state.proof, PROOF_TEXT),
      ),
    ),
  );
  card.append(
    el(
      'section',
      { class: 'end-panel__section' },
      el('h3', { class: 'end-panel__section-title' }, '本局记录'),
      renderSummaryList(story, state, { includeEnding: false }),
    ),
  );
  card.append(
    el(
      'section',
      { class: 'end-panel__section' },
      el('h3', { class: 'end-panel__section-title' }, '本局事实'),
      renderFacts(state),
    ),
  );
  if (state.broadcast === 'F-B' && state.material) {
    const material = story.materials[state.material];
    const retention = story.lookups.materialRetention[state.material];
    card.append(
      el(
        'section',
        { class: 'end-panel__section end-panel__retention' },
        el('h3', { class: 'end-panel__section-title' }, '素材保留'),
        el(
          'p',
          { class: 'end-panel__retention-line' },
          el('span', { class: 'end-panel__retention-label' }, '原始获得'),
          material.acquisition,
        ),
        el(
          'p',
          { class: 'end-panel__retention-line' },
          el('span', { class: 'end-panel__retention-label' }, '未播出的后续'),
          retention.text,
        ),
      ),
    );
  }
  if (ending) {
    card.append(
      el(
        'p',
        { class: 'end-panel__ending' },
        `末场事件：${ending.id}《${ending.title}》`,
      ),
    );
  }
  card.append(
    el(
      'div',
      { class: 'end-panel__actions' },
      el('button', { class: 'btn btn--primary', type: 'button', dataset: { action: 'history' } }, '查看完整记录'),
      el('button', { class: 'btn btn--outline', type: 'button', dataset: { action: 'copy' } }, '复制记录'),
      el('button', { class: 'btn btn--outline', type: 'button', dataset: { action: 'download' } }, '导出记录'),
      el('button', { class: 'btn btn--danger', type: 'button', dataset: { action: 'restart' } }, '新开一局'),
    ),
  );
  return card;
}

export function renderPending(pending, state, { mode }) {
  if (pending.kind === 'roll') return renderPendingRoll(pending, state, { mode });
  if (pending.kind === 'choice') return renderPendingChoice(pending);
  return null;
}

export function renderMain(story, state, pending, { mode }) {
  const feed = renderFeedEntries(story, state);
  if (pending?.kind === 'roll' || pending?.kind === 'choice') {
    feed.append(renderPending(pending, state, { mode }));
  } else if (pending?.kind === 'end') {
    feed.append(renderEndPanel(story, state));
  }
  return feed;
}

export function renderHistoryContent(story, state) {
  const wrap = el('div', { class: 'dialog-history' });
  const feed = el('div', { class: 'feed feed--history', id: 'history-feed' });
  for (const entry of state.feed) {
    if (entry.kind === 'scene') feed.append(renderSceneCard(entry));
    else if (entry.kind === 'roll') feed.append(renderRollCard(entry, story));
    else if (entry.kind === 'choice') feed.append(renderChoiceCard(entry, story));
  }
  if (state.feed.length === 0) {
    wrap.append(el('p', { class: 'dialog-empty' }, '本局还没有可回看的内容。'));
  } else {
    wrap.append(feed);
  }
  return wrap;
}
