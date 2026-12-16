import { getStory } from '../story/index.js';
import { createGame, TEST_DICE_SPECS } from '../core/v03-world.js';
import { createCryptoRng } from '../core/dice.js';
import { el } from './render.js';
import {
  renderMain,
  renderRundown,
  renderHistoryContent,
  renderRecordBody,
} from './v03-render.js';
import { buildTranscript } from './v03-export.js';

const story = getStory('v0.3');
const AUTO_ROLL_KEY = 'no-apocalypse-tonight:v0.3:auto-roll';
const TEST_PARAMS = [
  ['d1', 'D1'],
  ['d2', 'D2'],
  ['d2e', 'D2E'],
  ['d3', 'D3'],
  ['d4', 'D4'],
  ['d5', 'D5'],
];

function numericParam(params, name) {
  const raw = params.get(name);
  if (raw == null || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isInteger(value) ? value : null;
}

function readAutoRollPref(storage) {
  if (!storage) return false;
  try {
    return storage.getItem(AUTO_ROLL_KEY) === '1';
  } catch {
    return false;
  }
}

function writeAutoRollPref(storage, value) {
  if (!storage) return;
  try {
    storage.setItem(AUTO_ROLL_KEY, value ? '1' : '0');
  } catch {
    // 本地存储不可用时，自动投骰仍只在当前页面内生效。
  }
}

function renderFatal(root, error) {
  root.replaceChildren(
    el(
      'main',
      { class: 'fatal', role: 'alert' },
      el('p', { class: 'eyebrow' }, '本台 · 晚间新闻 · V0.3'),
      el('h1', { class: 'fatal__title' }, '本集暂时无法开播'),
      el(
        'p',
        { class: 'fatal__text' },
        '浏览器没有完成游戏初始化。请使用现代浏览器，并通过本地 HTTP 服务打开本页。',
      ),
      el('pre', { class: 'fatal__detail' }, String(error?.message ?? error)),
    ),
  );
}

export function startApp() {
  const root = document.getElementById('app');
  if (!root) return;

  const params = new URLSearchParams(window.location.search);
  const testMode = params.get('test') === '1';
  const mode = testMode ? 'test' : 'normal';
  const seeded = {};
  if (testMode) {
    for (const [paramName, key] of TEST_PARAMS) {
      const value = numericParam(params, paramName);
      if (value != null) seeded[key] = value;
    }
  }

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
      testDice: testMode ? seeded : null,
      rng: createCryptoRng(),
      now: () => Date.now(),
    });
  } catch (error) {
    renderFatal(root, error);
    return;
  }

  let autoRoll = readAutoRollPref(storage);
  let autoTimer = null;
  let openDialog = null;
  let toastTimer = null;
  const reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- 外壳 ----------
  const historyButton = el(
    'button',
    {
      class: 'btn btn--ghost btn--small',
      type: 'button',
      dataset: { action: 'history' },
    },
    '回看',
  );
  const recordsButton = el(
    'button',
    {
      class: 'btn btn--ghost btn--small',
      type: 'button',
      dataset: { action: 'records' },
    },
    '本局记录',
  );

  const autoRollInput = el('input', {
    type: 'checkbox',
    id: 'auto-roll',
  });
  autoRollInput.checked = autoRoll;

  const masthead = el(
    'header',
    { class: 'masthead' },
    el(
      'div',
      { class: 'masthead__inner' },
      el(
        'div',
        { class: 'masthead__brand' },
        el('p', { class: 'eyebrow' }, '本台 · 晚间新闻 · 论坛连续阅读'),
        el('h1', { class: 'title' }, story.meta.title),
        el(
          'p',
          { class: 'subtitle' },
          `${story.meta.edition} ${story.meta.version} · 测试篇：《${story.meta.episode}》`,
        ),
      ),
      el(
        'div',
        { class: 'masthead__side' },
        el(
          'div',
          { class: 'onair' },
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
  const readingBar = el(
    'div',
    { class: 'reading-bar' },
    el(
      'label',
      { class: 'auto-roll', for: 'auto-roll' },
      autoRollInput,
      el('span', { class: 'auto-roll__text' }, '自动投骰'),
    ),
    el(
      'span',
      { class: 'reading-bar__hint' },
      '默认关闭。只自动投骰，不会自动替你选择行动；骰表与结果仍会保留。',
    ),
  );
  const stage = el('main', { class: 'stage', id: 'stage' });
  const side = el('aside', { class: 'side', id: 'side', 'aria-label': '本局记录' });
  const layout = el('div', { class: 'layout', id: 'layout' }, stage, side);
  const liveStatus = el('div', {
    class: 'sr-only',
    id: 'sr-status',
    role: 'status',
    'aria-live': 'polite',
    'aria-atomic': 'true',
  });
  const backLatest = el(
    'button',
    {
      class: 'back-latest',
      id: 'back-latest',
      type: 'button',
      dataset: { action: 'latest' },
      hidden: true,
    },
    '回到最新 ↓',
  );
  const toast = el('div', {
    class: 'toast',
    id: 'toast',
    role: 'status',
    'aria-live': 'polite',
  });

  root.replaceChildren(
    el(
      'div',
      { class: 'site' },
      masthead,
      noticeMount,
      testMount,
      readingBar,
      layout,
      liveStatus,
      backLatest,
      toast,
    ),
  );

  // ---------- 测试模式面板 ----------
  let updateTestPanel = () => {};

  if (testMode) {
    const selects = new Map();
    const statuses = new Map();
    const grid = el('div', { class: 'dev-grid' });

    for (const spec of TEST_DICE_SPECS) {
      const select = el('select', {
        class: 'dev-select',
        id: `test-die-${spec.key}`,
        dataset: { testDie: spec.key },
      });
      select.append(el('option', { value: '' }, '随机'));
      for (let value = 1; value <= spec.sides; value += 1) {
        select.append(el('option', { value: String(value) }, String(value)));
      }
      const status = el('span', { class: 'dev-field__status' });
      selects.set(spec.key, select);
      statuses.set(spec.key, status);
      select.addEventListener('change', () => {
        const value = select.value === '' ? null : Number(select.value);
        const changed = game.setTestDie(spec.key, value);
        if (changed) {
          render({ scroll: 'none' });
          updateLiveStatus(`测试骰点 ${spec.key} 已更新为：${value == null ? '随机' : value}`);
        }
      });
      grid.append(
        el(
          'div',
          { class: 'dev-field' },
          el('label', { class: 'dev-field__label', for: select.id }, spec.label),
          select,
          status,
        ),
      );
    }

    const exitLink = el(
      'a',
      { class: 'dev-exit', href: window.location.pathname },
      '退出测试（返回正常阅读）',
    );
    const details = el(
      'details',
      { class: 'dev-panel', open: true, id: 'test-panel' },
      el('summary', { class: 'dev-panel__summary' }, '开发测试模式'),
      el(
        'p',
        { class: 'dev-note' },
        '六个骰点都可预置。只影响尚未投出的骰子；已经投出的骰点不能改写。D2E 仅当 D2=10 时使用。测试模式使用独立存档。',
      ),
      grid,
      el('div', { class: 'dev-panel__foot' }, exitLink),
    );
    testMount.append(details);

    updateTestPanel = () => {
      const state = game.state;
      for (const spec of TEST_DICE_SPECS) {
        const select = selects.get(spec.key);
        select.value = state.testDice[spec.key] == null ? '' : String(state.testDice[spec.key]);
        select.disabled = state.rolls[spec.key] != null;
        const status = statuses.get(spec.key);
        if (state.rolls[spec.key] != null) {
          status.textContent = `已投：${state.rolls[spec.key].value}`;
          status.classList.add('is-locked');
        } else if (state.testDice[spec.key] != null) {
          status.textContent = `已指定：${state.testDice[spec.key]}`;
          status.classList.remove('is-locked');
        } else {
          status.textContent = '随机';
          status.classList.remove('is-locked');
        }
      }
    };
  }

  // ---------- 弹窗 ----------
  function showDialog({ title, body, className = '' }) {
    if (openDialog) openDialog.close();
    cancelAutoRoll();
    const dialog = el('dialog', {
      class: `sheet-dialog ${className}`.trim(),
      'aria-label': title,
    });
    const closeButton = el(
      'button',
      {
        class: 'dialog-close btn btn--ghost btn--small',
        type: 'button',
        'aria-label': '关闭',
      },
      '关闭',
    );
    closeButton.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (openDialog === dialog) openDialog = null;
      updateBackLatest();
    });
    dialog.append(
      el(
        'div',
        { class: 'dialog-panel' },
        el(
          'header',
          { class: 'dialog-head' },
          el('h2', { class: 'dialog-title' }, title),
          closeButton,
        ),
        el('div', { class: 'dialog-body' }, body),
      ),
    );
    document.body.append(dialog);
    dialog.showModal();
    openDialog = dialog;
    return dialog;
  }

  function openHistory() {
    showDialog({
      title: '完整剧情回看',
      body: renderHistoryContent(story, game.state),
      className: 'history-dialog',
    });
  }

  function openRecords() {
    showDialog({
      title: '本局记录',
      body: el('div', { class: 'dialog-record' }, renderRecordBody(story, game.state)),
      className: 'records-dialog',
    });
  }

  function openRestartConfirm() {
    const cancel = el('button', { class: 'btn btn--outline', type: 'button' }, '取消');
    const confirm = el('button', { class: 'btn btn--danger', type: 'button' }, '新开一局');
    const dialog = showDialog({
      title: '新开一局？',
      className: 'confirm-dialog',
      body: el(
        'div',
        { class: 'confirm-body' },
        el(
          'p',
          { class: 'confirm-text' },
          '本局已经确定的骰点、已追加的正文和本局记录都会被清空。这个操作不能撤销。',
        ),
        el('div', { class: 'confirm-actions' }, cancel, confirm),
      ),
    });
    cancel.addEventListener('click', () => dialog.close());
    confirm.addEventListener('click', () => {
      dialog.close();
      performRestart();
    });
  }

  // ---------- 提示与状态 ----------
  function updateLiveStatus(text) {
    liveStatus.textContent = text;
  }

  function showToast(text) {
    toast.textContent = text;
    toast.classList.add('is-visible');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove('is-visible');
      toastTimer = null;
    }, 2600);
  }

  function updateNotices() {
    noticeMount.replaceChildren();
    const issues = ['invalid-state', 'corrupt', 'invalid-envelope'];
    if (!game.persistence) {
      noticeMount.append(
        el(
          'div',
          { class: 'notice notice--warning', role: 'status' },
          '浏览器没有提供本地存储，本局进度无法在刷新后保留。',
        ),
      );
    } else if (issues.includes(game.loadIssue)) {
      noticeMount.append(
        el(
          'div',
          { class: 'notice notice--warning', role: 'status' },
          '上一局存档无法读取，已开始新一局。',
        ),
      );
    }
  }

  // ---------- 滚动 ----------
  function nearBottom(threshold = 160) {
    return (
      window.innerHeight + window.scrollY >=
      document.documentElement.scrollHeight - threshold
    );
  }

  function scrollToBottom(behavior = 'auto') {
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: reducedMotion ? 'auto' : behavior,
    });
  }

  function updateBackLatest() {
    const bottomGap =
      document.documentElement.scrollHeight - (window.innerHeight + window.scrollY);
    const hasMoreThanOpening = game.state.feed.length > 1;
    backLatest.hidden = !hasMoreThanOpening || bottomGap < 220;
  }

  // ---------- 自动投骰 ----------
  function cancelAutoRoll() {
    if (autoTimer) {
      window.clearTimeout(autoTimer);
      autoTimer = null;
    }
  }

  function scheduleAutoRoll() {
    cancelAutoRoll();
    if (!autoRoll || openDialog) return;
    const pending = game.pending();
    if (!pending || pending.kind !== 'roll') return;
    autoTimer = window.setTimeout(() => {
      autoTimer = null;
      if (!autoRoll || openDialog) return;
      const current = game.pending();
      if (!current || current.kind !== 'roll') return;
      performRoll();
    }, 360);
  }

  autoRollInput.addEventListener('change', () => {
    autoRoll = autoRollInput.checked;
    writeAutoRollPref(storage, autoRoll);
    if (autoRoll) {
      updateLiveStatus('自动投骰已开启');
      scheduleAutoRoll();
    } else {
      cancelAutoRoll();
      updateLiveStatus('自动投骰已关闭');
    }
  });

  // ---------- 渲染 ----------
  function render({ scroll = 'none' } = {}) {
    const state = game.state;
    const pending = game.pending();
    stage.replaceChildren(renderMain(story, state, pending, { mode }));
    side.replaceChildren(renderRundown(story, state));
    updateTestPanel();
    updateNotices();

    if (scroll === 'top') window.scrollTo(0, 0);
    else if (scroll === 'latest') scrollToBottom('auto');

    updateBackLatest();
    window.requestAnimationFrame(updateBackLatest);
  }

  // ---------- 动作 ----------
  function performRoll() {
    const prevNear = nearBottom();
    const result = game.roll();
    if (!result) return false;
    render({ scroll: prevNear ? 'latest' : 'none' });
    updateLiveStatus(`1D${result.die} 掷出 ${result.value}，命中 ${result.row.label}`);
    scheduleAutoRoll();
    return true;
  }

  function performChoice(choiceId, optionId) {
    const prevNear = nearBottom();
    const choice = story.choices[choiceId];
    const option = choice?.options.find((item) => item.id === optionId);
    if (!option || !game.choose(choiceId, optionId)) return false;
    render({ scroll: prevNear ? 'latest' : 'none' });
    updateLiveStatus(`已选择：${option.label}`);
    scheduleAutoRoll();
    return true;
  }

  function performRestart() {
    cancelAutoRoll();
    game.restart();
    render({ scroll: 'top' });
    updateLiveStatus('已新开一局');
  }

  async function copyTranscript() {
    const text = buildTranscript(story, game.state, { mode });
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showToast('已复制本局记录');
        updateLiveStatus('本局记录已复制');
        return;
      }
      throw new Error('clipboard unavailable');
    } catch {
      try {
        const textarea = el('textarea', { class: 'copy-fallback' });
        textarea.value = text;
        document.body.append(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        textarea.remove();
        if (!ok) throw new Error('execCommand failed');
        showToast('已复制本局记录');
        updateLiveStatus('本局记录已复制');
      } catch {
        showToast('复制失败，请使用“导出记录”');
      }
    }
  }

  function downloadTranscript() {
    const text = buildTranscript(story, game.state, { mode });
    const blob = new Blob([`\uFEFF${text}`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = el('a', {
      href: url,
      download: `本台今晚不播世界末日-V0.3-本局记录.txt`,
      hidden: true,
    });
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('已导出本局记录');
    updateLiveStatus('本局记录已导出');
  }

  function handleAction(action, actionElement) {
    switch (action) {
      case 'roll':
        performRoll();
        break;
      case 'choice':
        performChoice(actionElement.dataset.choiceId, actionElement.dataset.optionId);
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
      case 'copy':
        copyTranscript();
        break;
      case 'download':
        downloadTranscript();
        break;
      case 'latest':
        scrollToBottom('smooth');
        updateBackLatest();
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
    if (!actionElement) return;
    event.preventDefault();
    handleAction(actionElement.dataset.action, actionElement);
  });

  window.addEventListener('scroll', updateBackLatest, { passive: true });
  window.addEventListener('resize', updateBackLatest);

  // ---------- 启动 ----------
  const initialScroll =
    game.state.feed.length > 1 || game.state.step === 'END' ? 'latest' : 'top';
  render({ scroll: initialScroll });
}
