import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import data from '../src/story/v0.3.data.js';
import { defaultStory, getStory } from '../src/story/index.js';
import {
  PROJECT_ROOT,
  isInstructionLine,
  normalizeNewlines,
  parseV03Source,
} from '../tools/import-v03.mjs';
import { validateV03Story } from '../src/core/v03-validate.js';

const sourcePath = resolve(PROJECT_ROOT, 'docs/V0.3-source.md');
const source = readFileSync(sourcePath, 'utf8');
const normalized = normalizeNewlines(source);
const lines = normalized.split('\n');

function trimLines(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function countLines(list) {
  const map = new Map();
  for (const line of list) map.set(line, (map.get(line) ?? 0) + 1);
  return map;
}

test('v0.3.data.js 与 docs/V0.3-source.md 重新导入结果逐字段一致', () => {
  assert.deepEqual(data, parseV03Source(source));
  assert.equal(data.meta.sourceHash, createHash('sha256').update(normalized, 'utf8').digest('hex'));
});

test('V0.3 注册表可用，同时不改变 V0.2 的默认入口', () => {
  assert.equal(getStory('v0.3').id, 'v0.3');
  assert.equal(defaultStory.id, 'v0.2');
});

test('剧本数据通过结构自检：骰表、流程引用、素材、结局与可达性', () => {
  assert.deepEqual(validateV03Story(data), []);
});

test('节点、骰表、素材、结局与条件表的数量符合 V0.3 原稿结构', () => {
  assert.equal(Object.keys(data.nodes).length, 41);
  assert.equal(Object.keys(data.tables).length, 13);
  assert.equal(Object.keys(data.choices).length, 2);
  assert.equal(Object.keys(data.endings).length, 8);
  assert.equal(Object.keys(data.materials).length, 12);
  assert.equal(Object.keys(data.lookups.bossEntry).length, 4);
  assert.equal(Object.keys(data.lookups.bossClosing).length, 4);
  assert.equal(Object.keys(data.lookups.moodClosing).length, 6);
  for (const lookupName of [
    'materialEntry',
    'materialBroadcast',
    'materialRetention',
    'materialCall',
    'materialResidue',
  ]) {
    assert.equal(Object.keys(data.lookups[lookupName]).length, 12, lookupName);
  }
  assert.deepEqual(
    Object.keys(data.endings),
    ['FA1', 'FA2', 'FA3', 'FA4', 'FB1', 'FB2', 'FB3', 'FB4'],
  );
  assert.equal(data.tables.D1.caption, '从已经懒得计较，到绝对不能再等。');
  assert.deepEqual(
    data.tables.D1.rows.map((row) => [row.min, row.max, row.ref, row.mood]),
    [
      [1, 30, 'O1', 'Mild'],
      [31, 80, 'O2', 'Angry'],
      [81, 100, 'O3', 'Desperate'],
    ],
  );
});

test('来源中的表格行数量与生成数据一致（34 行骰表、60 行素材表）', () => {
  const start = lines.findIndex((line) => line.startsWith('# 第一幕'));
  const end = lines.findIndex((line) => line.startsWith('## 交付与验收备注'));
  assert.ok(start > 0 && end > start);
  const tableRows = [];
  for (const raw of lines.slice(start, end)) {
    const text = raw.trim();
    if (!text.startsWith('|')) continue;
    const cells = text
      .replace(/^\|/u, '')
      .replace(/\|$/u, '')
      .split('|')
      .map((cell) => cell.trim());
    if (cells.every((cell) => /^:?-{3,}:?$/u.test(cell))) continue;
    tableRows.push(cells);
  }
  const diceRows = tableRows.filter((cells) => /^\d+(?:[～~\-—]\d+)?$/u.test(cells[0]));
  const materialRows = tableRows.filter((cells) => /^M\d{2}$/u.test(cells[0]));
  assert.equal(diceRows.length, 34);
  assert.equal(materialRows.length, 60);
  assert.equal(
    Object.values(data.tables).reduce((total, table) => total + table.rows.length, 0),
    34,
  );
  const materialTableCount = [
    'materialEntry',
    'materialBroadcast',
    'materialRetention',
    'materialCall',
    'materialResidue',
  ].reduce((total, name) => total + Object.keys(data.lookups[name]).length, 0);
  assert.equal(materialTableCount, 60);
});

test('源文正文逐行可追溯：没有遗漏的正文、骰表说明或条件表文字', () => {
  const start = lines.findIndex((line) => line.startsWith('# 第一幕'));
  const end = lines.findIndex((line) => line.startsWith('## 交付与验收备注'));
  const expected = [];
  for (const raw of lines.slice(start, end)) {
    const line = raw.trim();
    if (!line) continue;
    if (line === '---') continue;
    if (/^#{1,6}\s/u.test(line)) continue;
    if (line.startsWith('|')) continue;
    if (/^\*\*[^*]+\*\*$/u.test(line)) continue;
    if (/^-\s+\*\*/u.test(line)) continue;
    if (isInstructionLine(line)) continue;
    if (line.startsWith('【结束事实】')) continue;
    if (line.startsWith('此处插入《素材来电表》里当前 material 的一段。')) {
      const rest = line.slice('此处插入《素材来电表》里当前 material 的一段。'.length).trim();
      if (rest) expected.push(rest);
      continue;
    }
    if (line.startsWith('插入《素材残留表》对应段落。')) continue;
    if (line.startsWith('插入《素材来电表》对应段落。')) continue;
    expected.push(line);
  }

  const dataLines = [];
  for (const node of Object.values(data.nodes)) dataLines.push(...trimLines(node.text));
  for (const table of Object.values(data.tables)) {
    if (table.caption) dataLines.push(...trimLines(table.caption));
  }
  for (const map of Object.values(data.lookups)) {
    for (const entry of Object.values(map)) {
      dataLines.push(...trimLines(entry.text));
      if (entry.fact) dataLines.push(entry.fact);
    }
  }
  for (const ending of Object.values(data.endings)) {
    dataLines.push(...ending.facts.map((fact) => fact.trim()));
  }

  const expectedCounts = countLines(expected);
  const dataCounts = countLines(dataLines);
  for (const [line, count] of expectedCounts) {
    assert.ok(
      (dataCounts.get(line) ?? 0) >= count,
      `正文遗漏或改写：${line}`,
    );
  }
});

test('D2=10 只能先进入 D2E；H3 的楼主发言只在 D2E=1 的路线出现', () => {
  assert.equal(data.flow.steps.D2.rollKey, 'D2');
  const d2Rows = data.tables.D2.rows;
  assert.equal(d2Rows.find((row) => row.min <= 10 && row.max >= 10).ref, 'D2E');
  assert.equal(data.flow.steps.D2E.kind, 'roll');
  assert.equal(data.flow.steps.D2E.table, 'D2E');
  assert.deepEqual(
    data.tables.D2E.rows.map((row) => row.ref),
    ['H3', 'H4'],
  );
  assert.deepEqual(data.flow.steps.H3.items.map((item) => item.node), ['H3-preface', 'H3']);
  for (const boss of ['H1', 'H2', 'H4']) {
    assert.equal(
      data.flow.steps[boss].items.some((item) => item.node === 'H3-preface'),
      false,
    );
  }
});

test('F00、F-A、F-B 与末场条件入口与 V0.3 稿件一致', () => {
  assert.deepEqual(
    data.flow.steps.F00.items.map((item) => item.node ?? item.lookup),
    ['F00', 'bossEntry', 'materialEntry'],
  );
  assert.deepEqual(data.flow.steps['F-A'].items, [{ lookup: 'materialBroadcast', by: 'material' }]);
  assert.equal(data.flow.steps['F-A'].next, 'F-A-D5');
  assert.deepEqual(
    data.flow.steps['F-B'].items.map((item) => item.node ?? item.lookup),
    ['materialRetention', 'FB-COMMON'],
  );
  assert.equal(data.flow.steps['F-B'].next, 'F-B-D5');
  assert.equal(data.endings.FA1.insert, null);
  assert.equal(data.endings.FA2.insert, 'call');
  assert.equal(data.endings.FA3.insert, 'residue');
  assert.equal(data.endings.FA4.insert, 'call');
  for (const endingId of ['FB1', 'FB2', 'FB3', 'FB4']) {
    assert.equal(data.endings[endingId].insert, null);
  }
  for (const endingId of ['FA1', 'FA2', 'FA3', 'FA4', 'FB1', 'FB2', 'FB3', 'FB4']) {
    const items = data.flow.steps[endingId].items;
    assert.equal(items.at(-2).lookup, 'bossClosing');
    assert.equal(items.at(-1).lookup, 'moodClosing');
  }
});

test('剧本正文没有混入状态标签、章节编号或执行备注', () => {
  for (const [id, node] of Object.entries(data.nodes)) {
    assert.equal(node.text.includes('proof='), false, `${id} 含有 proof=`);
    assert.equal(node.text.includes('material ='), false, `${id} 含有 material =`);
    assert.equal(node.text.includes('boss ='), false, `${id} 含有 boss =`);
    assert.equal(node.text.includes('【结束事实】'), false, `${id} 含有结束事实行`);
    assert.equal(node.text.includes('此处插入'), false, `${id} 含有执行备注`);
    assert.equal(node.text.includes('这里插入'), false, `${id} 含有执行备注`);
  }
  for (const map of Object.values(data.lookups)) {
    for (const entry of Object.values(map)) {
      assert.equal(entry.text.includes('proof='), false);
      assert.equal(entry.text.includes('material ='), false);
      assert.equal(entry.text.includes('boss ='), false);
    }
  }
});
