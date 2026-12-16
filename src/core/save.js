/**
 * 存档管理：只负责 localStorage 读写与版本信封，不参与剧情规则。
 *
 * 正常模式与测试模式使用不同 key，避免测试骰点污染正常游戏。
 * 刷新后页面只读取已保存的状态，不会重新掷骰。
 */
export const SAVE_FORMAT = 1;
export const SAVE_PREFIX = 'no-apocalypse-tonight';

function normalizeStoryId(storyId) {
  return String(storyId).toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
}

export function saveKeyFor(storyId, mode) {
  return `${SAVE_PREFIX}:${normalizeStoryId(storyId)}:${mode}:v${SAVE_FORMAT}`;
}

function resolveStorage(storage) {
  if (storage !== undefined) return storage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createSaveStore({
  storyId = 'v0.2',
  mode = 'normal',
  storage,
  now = () => new Date().toISOString(),
} = {}) {
  if (mode !== 'normal' && mode !== 'test') {
    throw new Error(`未知存档模式：${mode}`);
  }
  const store = storage === undefined ? resolveStorage() : storage;
  const key = saveKeyFor(storyId, mode);
  let available = Boolean(store);
  let lastError = null;

  function load() {
    if (!store) {
      return { envelope: null, error: 'unavailable' };
    }
    let raw;
    try {
      raw = store.getItem(key);
    } catch (error) {
      available = false;
      lastError = String(error?.message ?? error);
      return { envelope: null, error: 'unavailable', detail: lastError };
    }
    if (raw == null || raw === '') {
      return { envelope: null, error: null };
    }
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.format !== SAVE_FORMAT || !parsed.state) {
        return { envelope: null, error: 'invalid-envelope' };
      }
      return { envelope: parsed, error: null };
    } catch (error) {
      lastError = String(error?.message ?? error);
      return { envelope: null, error: 'corrupt', detail: lastError };
    }
  }

  function save(state) {
    if (!store) {
      return { ok: false, error: 'unavailable' };
    }
    try {
      const envelope = {
        format: SAVE_FORMAT,
        savedAt: now(),
        state,
      };
      store.setItem(key, JSON.stringify(envelope));
      available = true;
      return { ok: true };
    } catch (error) {
      available = false;
      lastError = String(error?.message ?? error);
      return { ok: false, error: 'write-failed', detail: lastError };
    }
  }

  function clear() {
    if (!store) return false;
    try {
      store.removeItem(key);
      return true;
    } catch (error) {
      lastError = String(error?.message ?? error);
      return false;
    }
  }

  return {
    key,
    mode,
    storyId,
    get available() {
      return available;
    },
    get lastError() {
      return lastError;
    },
    load,
    save,
    clear,
  };
}

export function createMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
    _dump() {
      return Object.fromEntries(data);
    },
  };
}
