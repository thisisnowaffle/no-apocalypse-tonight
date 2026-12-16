/**
 * 骰子判定。
 *
 * 正常模式的随机数全部来自 Web Crypto 的 crypto.getRandomValues；
 * 使用拒绝采样避免取模偏差，也不使用可预测的伪随机数做兜底。
 */
export function createCryptoRng(cryptoObject = globalThis.crypto) {
  if (!cryptoObject || typeof cryptoObject.getRandomValues !== 'function') {
    throw new Error('当前环境不支持 crypto.getRandomValues，无法进行真实随机投骰。');
  }
  const buffer = new Uint32Array(1);
  return function cryptoRng(sides) {
    if (!Number.isInteger(sides) || sides < 2) {
      throw new RangeError(`骰子面数必须是大于等于 2 的整数，收到 ${sides}`);
    }
    // 2^32 不能被 sides 整除时，舍弃尾部的余数区间，保证每面概率完全相同。
    const limit = Math.floor(0x100000000 / sides) * sides;
    let value;
    do {
      cryptoObject.getRandomValues(buffer);
      value = buffer[0];
    } while (value >= limit);
    return (value % sides) + 1;
  };
}

/**
 * 掷一颗骰子。rng 是 (sides) => integer 的函数；测试可以注入确定性实现。
 */
export function rollDie(sides, rng = createCryptoRng()) {
  if (!Number.isInteger(sides) || sides < 2) {
    throw new RangeError(`骰子面数必须是大于等于 2 的整数，收到 ${sides}`);
  }
  const value = rng(sides);
  if (!Number.isInteger(value) || value < 1 || value > sides) {
    throw new RangeError(`随机源返回了无效骰点：${value}（应为 1–${sides}）`);
  }
  return value;
}

export function findRange(table, value) {
  return table.find((row) => value >= row.min && value <= row.max) ?? null;
}

/**
 * 检查一张表是否无重叠、无遗漏地覆盖 1..sides。
 * 返回 errors 数组；空数组表示通过。
 */
export function validateTable(table, sides) {
  const errors = [];
  if (!Array.isArray(table) || table.length === 0) {
    return ['骰表为空'];
  }
  const rows = [...table].sort((a, b) => a.min - b.min || a.max - b.max);
  let cursor = 1;
  for (const row of rows) {
    if (!Number.isInteger(row.min) || !Number.isInteger(row.max)) {
      errors.push(`区间不是整数：${row?.label ?? '未知行'}`);
      continue;
    }
    if (row.min > row.max) {
      errors.push(`区间倒置：${row.min}–${row.max}`);
      continue;
    }
    if (row.min < 1 || row.max > sides) {
      errors.push(`区间越界：${row.min}–${row.max}`);
    }
    if (row.min < cursor) {
      errors.push(`区间重叠：${row.min}–${row.max}`);
    } else if (row.min > cursor) {
      errors.push(`区间遗漏：${cursor}–${row.min - 1}`);
    }
    cursor = Math.max(cursor, row.max + 1);
  }
  if (cursor <= sides) {
    errors.push(`区间遗漏：${cursor}–${sides}`);
  }
  return errors;
}
