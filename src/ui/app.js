import story from '../story/index.js';
import { createGame } from '../core/world.js';
import { createCryptoRng } from '../core/dice.js';
import { PHASE } from '../core/scheduler.js';
import {
  el,
  renderStory,
  renderRundown,
  renderHistoryDialogContent,
  renderRecordBody,
} from './render.js';

const TEST_PARAMS = ['d100', 'd6a', 'd6b'];
const TEST_SPECS = [
  { label: '首骰 1D100（新闻）', sides: 100 },
  { label: '次骰 1D6（次级事件）', sides: 6 },
  { label: '末骰 1D6（后续事件）', sides: 6 },
];

function numericParam(params, name) {
  const raw = params.get(name);
  if (raw == null || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isInteger(value) ? value : null;
}

function labelOf(desc) {
  if (desc.kind === 'pause') return '本集暂停';
  return desc.title || desc.cue || desc.id || '';
}

function renderFatal(root, error) {
  root.replaceChildren(el('main', { class: 'fatal', role: 'alert' },
    el('p', { class: 'eyebrow' }, '本台 · 晚间新闻'),
    el('h1', { class: 'fatal__title' }, '本集暂时无法开播'),
    el('p', { class: 'fatal__text' }, '浏览器没有完成游戏初始化。请使用现代浏览器，并通过本地 HTTP 服务打开本页。'),
    el('pre', { class: 'fatal__detail' }, String(error?.message ?? error)),
  ));
}

export function startApp() {
  const root = document.getElementById('app');
  if (!root) return;

  const params = new URLSearchParams(window.location.search);
  const testMode = params.get('test') === '1';
  const mode = testMode ? 'test' : 'normal';
  const seededDice = testMode ? TEST_PARAMS.map((name) => numericParam(params, name)) : null;

  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }

  let game;
  try {
    game = createGame({
      story,
      mode,
      storage,
      testDice: seededDice,
      rng: createCryptoRng(),
      now: () => Date.now(),
    });
  } catch (error) {
    renderFatal(root, error);
    return;
  }

  // ---------- 外壳 ----------
  const historyButton = el('button', {
    class: 'btn btn--ghost btn--small',
    type: 'button',
    dataset: { action: 'history' },
  }, '回看');
  const recordsButton = el('button', {
    class: 'btn btn--ghost btn--small only-narrow',
    type: 'button',
    dataset: { action: 'records' },
  }, '本局记录');

  const masthead = el('header', { class: 'masthead' },
    el('div', { class: 'masthead__inner' },
      el('div', { class: 'masthead__brand' },
        el('p', { class: 'eyebrow' }, '本台 · 晚间新闻'),
        el('h1', { class: 'title' }, story.meta.title),
        el('p', { class: 'subtitle' }, `${story.meta.edition} ${story.meta.version} · 测试篇：《${story.meta.episode}》`),
      ),
      el('div', { class: 'masthead__side' },
        el('div', { class: 'onair' },
          el('span', { class: 'onair__dot', 'aria-hidden': 'true' }),
          'ON AIR',
        ),
        testMode ? el('span', { class: 'mode-badge' }, '开发测试') : null,
        el('div', { class: 'header-actions' }, historyButton, recordsButton),
      ),
    ),
  );

  const noticeMount = el('div', { id: 'notice-root' });
  const testMount = el('div', { id: 'test-root' });
  const mainStage = el('main', { class: 'stage', id: 'stage' });
  const sideRundown = el('aside', { class: 'rundown', id: 'side-rundown', 'aria-label': '本局记录' });
  const layout = el('div', { class: 'layout', id: 'layout' }, mainStage, sideRundown);
  const liveStatus = el('div', { class: 'sr-only', id: 'sr-status', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });

  root.replaceChildren(
    el('div', { class: 'site' },
      masthead,
      noticeMount,
      testMount,
      layout,
      liveStatus,
    ),
  );

  // ---------- 测试模式面板（只创建一次，之后只更新控件状态） ----------
  let updateTestPanel = () => {};

  if (testMode) {
    const selects = [];
    const statuses = [];
    const grid = el('div', { class: 'dev-grid' });

    TEST_SPECS.forEach((spec, index) => {
      const select = el('select', {
        class: 'dev-select',
        id: `test-die-${index}`,
        dataset: { testDie: index },
      });
      select.append(el('option', { value: '' }, '随机'));
      for (let value = 1; value <= spec.sides; value += 1) {
        select.append(el('option', { value: String(value) }, String(value)));
      }
      const status = el('span', { class: 'dev-field__status' });
      selects.push(select);
      statuses.push(status);
      select.addEventListener('change', () => {
        const value = select.value === '' ? null : Number(select.value);
        const changed = game.setTestDie(index, value);
        if (changed) {
          renderCurrent({ prev: null, scroll: false });
          updateLiveStatus(`测试骰点已更新为：${value == null ? '随机' : value}`);
        }
      });
      grid.append(el('div', { class: 'dev-field' },
        el('label', { class: 'dev-field__label', for: select.id }, spec.label),
        select,
        status,
      ));
    });

    const exitLink = el('a', { class: 'dev-exit', href: window.location.pathname }, '退出测试（返回正常模式）');
    const details = el('details', { class: 'dev-panel', open: true, id: 'test-panel' },
      el('summary', { class: 'dev-panel__summary' }, '开发测试模式'),
      el('p', { class: 'dev-note' }, '只影响尚未投出的骰子；已确定的骰点不会被改写。测试模式使用独立存档。'),
      grid,
      el('div', { class: 'dev-panel__foot' }, exitLink),
    );
    testMount.append(details);

    updateTestPanel = () => {
      selects.forEach((select, index) => {
        const state = game.state;
        select.value = state.testDice[index] == null ? '' : String(state.testDice[index]);
        select.disabled = state.rolls[index] != null;
        const status = statuses[index];
        if (state.rolls[index] != null) {
          status.textContent = `已投：${state.rolls[index]}`;
          status.classList.add('is-locked');
        } else if (state.testDice[index] != null) {
          status.textContent = `已指定：${state.testDice[index]}`;
          status.classList.remove('is-locked');
        } else {
          status.textContent = '随机';
          status.classList.remove('is-locked');
        }
      });
    };
  }

  // ---------- 弹窗 ----------
  let openDialog = null;

  function showDialog({ title, body, className = '' }) {
    if (openDialog) {
      openDialog.close();
      openDialog = null;
    }
    const dialog = el('dialog', {
      class: `sheet-dialog ${className}`.trim(),
      'aria-label': title,
    });
    const closeButton = el('button', {
      class: 'dialog-close btn btn--ghost btn--small',
      type: 'button',
      'aria-label': '关闭',
    }, '关闭');
    closeButton.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (openDialog === dialog) openDialog = null;
    });
    dialog.append(el('div', { class: 'dialog-panel' },
      el('header', { class: 'dialog-head' },
        el('h2', { class: 'dialog-title' }, title),
        closeButton,
      ),
      el('div', { class: 'dialog-body' }, body),
    ));
    document.body.append(dialog);
    dialog.showModal();
    openDialog = dialog;
    return dialog;
  }

  function openHistory() {
    const body = renderHistoryDialogContent(story, game.state);
    showDialog({ title: '回看本集', body, className: 'history-dialog' });
  }

  function openRecords() {
    const body = el('div', { class: 'dialog-record' }, renderRecordBody(story, game.state));
    showDialog({ title: '本局记录', body, className: 'records-dialog' });
  }

  function openRestartConfirm() {
    const cancel = el('button', { class: 'btn btn--outline', type: 'button' }, '取消');
    const confirm = el('button', { class: 'btn btn--danger', type: 'button' }, '新开一局');
    const dialog = showDialog({
      title: '重新开始？',
      className: 'confirm-dialog',
      body: el('div', { class: 'confirm-body' },
        el('p', { class: 'confirm-text' }, '本局已经确定的骰点、正文回看和记录都会被清空。'),
        el('div', { class: 'confirm-actions' }, cancel, confirm),
      ),
    });
    cancel.addEventListener('click', () => dialog.close());
    confirm.addEventListener('click', () => {
      dialog.close();
      performRestart();
    });
  }

  // ---------- 渲染 ----------
  function snapshot() {
    return { phase: game.state.phase, reveal: game.state.reveal };
  }

  function updateLiveStatus(text) {
    liveStatus.textContent = text;
  }

  function updateNotices() {
    noticeMount.replaceChildren();
    const issues = ['invalid-state', 'corrupt', 'invalid-envelope'];
    if (!game.persistence) {
      noticeMount.append(el('div', { class: 'notice notice--warning', role: 'status' },
        '浏览器没有提供本地存储，本局进度无法在刷新后保留。',
      ));
    } else if (issues.includes(game.loadIssue)) {
      noticeMount.append(el('div', { class: 'notice notice--warning', role: 'status' },
        '上一局存档无法读取，已开始新一局。',
      ));
    }
  }

  /**
   * 重画当前剧情、侧栏、提示与测试面板。
   * prev 为动作前的 {phase, reveal}；只有动作前后阶段/翻页不同才播短暂转场。
   */
  function renderCurrent({ prev = null, scroll = false, restart = false } = {}) {
    const state = game.state;
    const desc = game.describe();
    const phaseChanged = Boolean(prev && prev.phase !== state.phase);
    const animateLast = Boolean(
      prev && desc.kind === 'prose' && (prev.phase !== state.phase || prev.reveal !== state.reveal),
    );
    const sheet = renderStory(desc, state, {
      mode,
      animateLast,
      phaseChanged,
      story,
    });
    mainStage.replaceChildren(sheet);

    const paused = state.phase === PHASE.PAUSED;
    layout.classList.toggle('layout--solo', paused);
    sideRundown.hidden = paused;
    if (!paused) {
      sideRundown.replaceChildren(renderRundown({ story, state }));
    } else {
      sideRundown.replaceChildren();
    }

    updateTestPanel();
    updateNotices();

    if (scroll) {
      if (restart) {
        window.scrollTo(0, 0);
      } else if (phaseChanged) {
        sheet.scrollIntoView({ block: 'start' });
      } else if (desc.kind === 'prose') {
        const newest = sheet.querySelector('.beats .beat:last-child');
        newest?.scrollIntoView({ block: 'nearest' });
      } else {
        sheet.querySelector('.interaction')?.scrollIntoView({ block: 'nearest' });
      }
    }
    return { desc, phaseChanged };
  }

  // ---------- 动作 ----------
  function performAdvance() {
    const prev = snapshot();
    if (!game.advance()) return false;
    const info = renderCurrent({ prev, scroll: true });
    if (info.phaseChanged) {
      updateLiveStatus(`已进入：${labelOf(info.desc)}`);
    } else if (info.desc.kind === 'prose') {
      updateLiveStatus(info.desc.blocks[game.state.reveal - 1]?.raw ?? '');
    }
    return true;
  }

  function performRoll() {
    const prev = snapshot();
    const result = game.roll();
    if (!result) return false;
    renderCurrent({ prev, scroll: true });
    updateLiveStatus(`1D${result.die} 掷出 ${result.value}，命中 ${result.row.label}`);
    return true;
  }

  function performChoice(optionId) {
    const prev = snapshot();
    const desc = game.describe();
    const option = desc.kind === 'choice' ? desc.options.find((item) => item.id === optionId) : null;
    if (!option || !game.choose(optionId)) return false;
    renderCurrent({ prev, scroll: true });
    updateLiveStatus(`已选择：${option.label}`);
    return true;
  }

  function performRestart() {
    const prev = snapshot();
    game.restart();
    renderCurrent({ prev, scroll: true, restart: true });
    updateLiveStatus('已新开一局');
  }

  function handleAction(action, actionElement) {
    switch (action) {
      case 'advance':
        performAdvance();
        break;
      case 'roll':
        performRoll();
        break;
      case 'choice':
        performChoice(actionElement.dataset.optionId);
        break;
      case 'history':
        openHistory();
        break;
      case 'records':
        openRecords();
        break;
      case 'restart':
        openRestartConfirm();
        break;
      case 'restart-now':
        performRestart();
        break;
      default:
        break;
    }
  }

  // ---------- 事件 ----------
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const actionElement = target.closest('[data-action]');
    if (actionElement) {
      handleAction(actionElement.dataset.action, actionElement);
      return;
    }
    if (openDialog) return;
    if (target.closest('#story-sheet')) {
      const desc = game.describe();
      if (desc.kind === 'prose') {
        if (performAdvance()) event.preventDefault();
      }
    }
  });

  document.addEventListener('keydown', (event) => {
    if (openDialog) return;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (![' ', 'Enter', 'ArrowRight'].includes(event.key)) return;
    const target = event.target;
    if (target instanceof Element && target.closest('a, button, input, select, textarea, summary, [contenteditable="true"]')) {
      return;
    }
    if (performAdvance()) event.preventDefault();
  });

  // ---------- 启动画面 ----------
  updateTestPanel();
  renderCurrent({ prev: null, scroll: false });
}
