#!/usr/bin/env node
/**
 * V0.3 原稿导入器。
 *
 * 唯一输入：docs/V0.3-source.md
 * 唯一输出：src/story/v0.3.data.js
 *
 * V0.3 采用“连续阅读”的流程图，而不是 V0.2 的 新闻 → 事件 → 选项 → 片段。
 * 导入器只拆分结构、提取骰表与条件表，不改写正文；所有条件分支都由
 * story.flow 中的 scene / roll / choice / end 步骤描述。
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = resolve(HERE, '..');
export const SOURCE_PATH = resolve(PROJECT_ROOT, 'docs/V0.3-source.md');
export const DATA_PATH = resolve(PROJECT_ROOT, 'src/story/v0.3.data.js');

const FULL_SPACE = '　';
const RANGE_RE = /^(\d+)\s*(?:[～~\-—]\s*(\d+))?$/u;
const DICE_HEADING_RE = /^(.*?)（1D(\d+)）\s*$/u;
const REF_RE = /(D2E|FA[1-4]|FB[1-4]|H[1-4]|O[123]|P[1-3]-[ab]|Q[1-3]-[ab]|P[1-3]|Q[1-3])/u;

const BOSS_BY_INDEX = Object.freeze({
  1: 'Sponsor',
  2: 'Intern',
  3: 'Chair',
  4: 'Viewer',
});

const MOOD_BY_O = Object.freeze({
  O1: 'Mild',
  O2: 'Angry',
  O3: 'Desperate',
});

const INSTRUCTION_PATTERNS = [
  /^若为 10，仅显示以下追加骰表并真实投骰，不提前选其一。$/u,
  /^（本条楼主发言仅当 D2E=1 时，在 H3 正文前出现；D2E=2 时不显示任何类似评价。）$/u,
  /^只执行玩家选中的一大路线。/u,
  /^这里插入当前 boss 对应的出场正文/u,
  /^此处插入 material 对应的实际反应/u,
  /^主播在选项确定后才看稿/u,
  /^根据 material 选择一段对应的正式新闻标题及真正演出/u,
  /^这里的素材仍存在/u,
  /^F-B 各结束后均保留当前 material/u,
  /^每局在 FA\/FB 正文及条件素材正文之后/u,
  /^最后播放 mood 一段/u,
];

export function normalizeNewlines(text) {
  return text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
}

export function isInstructionLine(line) {
  const text = String(line).trim();
  return INSTRUCTION_PATTERNS.some((pattern) => pattern.test(text));
}

function findLine(lines, regex, from = 0, to = lines.length) {
  for (let index = from; index < to; index += 1) {
    if (regex.test(lines[index])) return index;
  }
  return -1;
}

function requireFindLine(lines, regex, from = 0, to = lines.length) {
  const index = findLine(lines, regex, from, to);
  if (index < 0) throw new Error(`原稿中找不到标题：${regex}`);
  return index;
}

function headingSection(lines, regex, from = 0) {
  const start = requireFindLine(lines, regex, from);
  const heading = lines[start];
  const headingMatch = heading.match(/^(#{1,6})\s/u);
  if (!headingMatch) throw new Error(`不是 Markdown 标题：${heading}`);
  const level = headingMatch[1].length;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    const match = lines[index].match(/^(#{1,6})\s/u);
    if (match && match[1].length <= level) {
      end = index;
      break;
    }
  }
  return {
    start,
    end,
    level,
    heading,
    body: lines.slice(start + 1, end),
  };
}

function nextHeadingIndex(lines, from) {
  for (let index = from; index < lines.length; index += 1) {
    if (/^#{1,6}\s/u.test(lines[index])) return index;
  }
  return lines.length;
}

function titleAfterId(heading, id) {
  const bare = heading.replace(/^#{1,6}\s+/u, '').trim();
  if (!bare.startsWith(id)) {
    throw new Error(`标题 ${heading} 不以 ${id} 开头`);
  }
  return bare.slice(id.length).replace(/^[\s　]+/u, '').trim();
}

function parseDiceHeading(heading, id) {
  const rest = titleAfterId(heading, id);
  const match = rest.match(DICE_HEADING_RE);
  if (!match) throw new Error(`骰表标题缺少骰子面数：${heading}`);
  return { title: match[1].trim(), die: Number(match[2]) };
}

function tableCells(lines) {
  const rows = [];
  for (const raw of lines) {
    const text = raw.trim();
    if (!text.startsWith('|')) continue;
    const cells = text
      .replace(/^\|/u, '')
      .replace(/\|$/u, '')
      .split('|')
      .map((cell) => cell.trim());
    if (cells.every((cell) => /^:?-{3,}:?$/u.test(cell))) continue;
    rows.push(cells);
  }
  return rows;
}

function parseRangeCell(cell) {
  const match = String(cell).trim().match(RANGE_RE);
  if (!match) return null;
  const min = Number(match[1]);
  const max = match[2] ? Number(match[2]) : min;
  if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
    throw new Error(`骰点区间无效：${cell}`);
  }
  return { min, max };
}

function extractRef(text) {
  const match = String(text).match(REF_RE);
  return match ? match[1] : null;
}

function parseDiceTable(heading, id, bodyLines, expectedDie) {
  const { title, die } = parseDiceHeading(heading, id);
  if (expectedDie != null && die !== expectedDie) {
    throw new Error(`${id} 应为 1D${expectedDie}，原稿写的是 1D${die}`);
  }
  const cellsList = tableCells(bodyLines);
  const headers = cellsList.find((cells) => cells[0] === '骰点') ?? null;
  const rows = [];
  for (const cells of cellsList) {
    const range = parseRangeCell(cells[0]);
    if (!range) continue;
    if (cells.length < 2) throw new Error(`${id} 的骰表行缺少结果：${cells.join(' | ')}`);
    const values = cells.slice(1);
    const ref = values.length > 1 && /^O[123]$/u.test(values[0])
      ? values[0]
      : extractRef(values[0]);
    if (!ref) throw new Error(`${id} 的骰表行无法识别结果编号：${values[0]}`);
    const row = {
      min: range.min,
      max: range.max,
      ref,
      label: values[0],
      cells: values,
    };
    if (ref === 'O1' || ref === 'O2' || ref === 'O3') row.mood = values[1] ?? MOOD_BY_O[ref];
    rows.push(row);
  }
  if (rows.length === 0) throw new Error(`${id} 没有解析到骰表行`);
  const captionEnd = bodyLines.findIndex((line) => line.trim().startsWith('|'));
  const captionLines = bodyLines
    .slice(0, captionEnd < 0 ? 0 : captionEnd)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('**') && !isInstructionLine(line));
  return {
    id,
    title,
    die,
    caption: captionLines.length > 0 ? captionLines.join('\n') : null,
    headers,
    rows,
  };
}

function cleanProse(rawLines) {
  const kept = [];
  for (const raw of rawLines) {
    const line = raw.replace(/[ \t]+$/u, '').trim();
    if (!line) continue;
    if (line === '---') continue;
    if (/^#{1,6}\s/u.test(line)) continue;
    if (line.startsWith('|')) continue;
    if (/^\*\*[^*]+\*\*$/u.test(line)) continue;
    if (isInstructionLine(line)) continue;
    kept.push(line);
  }
  const text = kept.join('\n').trim();
  if (/\*\*/u.test(text) || /`/u.test(text)) {
    throw new Error(`正文中残留 Markdown 标记：${text.slice(0, 80)}`);
  }
  return text;
}

function splitBoldMarkers(bodyLines, regex) {
  const markers = [];
  for (let index = 0; index < bodyLines.length; index += 1) {
    const match = bodyLines[index].trim().match(regex);
    if (match) markers.push({ index, match });
  }
  return markers.map((marker, position) => {
    const next = markers[position + 1]?.index ?? bodyLines.length;
    return {
      match: marker.match,
      lines: bodyLines.slice(marker.index + 1, next),
    };
  });
}

function parseChoiceOptions(bodyLines) {
  const options = [];
  for (const raw of bodyLines) {
    const line = raw.trim();
    if (!line.startsWith('- ')) continue;
    const match = line.match(/^-\s+\*\*(.+?)\*\*/u);
    if (!match) continue;
    const label = match[1].trim();
    const idMatch = label.match(/^([A-Z]+(?:-[A-Z])?)：/u);
    if (!idMatch) throw new Error(`选项缺少编号：${label}`);
    options.push({ id: idMatch[1], label });
  }
  if (options.length === 0) throw new Error('没有解析到选项');
  return options;
}

function parseMaterialRecord(text) {
  const records = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('素材：') || line.startsWith('记录并带回：'));
  if (records.length !== 1) {
    throw new Error(`素材节点应当恰好有一条素材记录，实际 ${records.length} 条`);
  }
  const raw = records[0];
  const match = raw.match(/^([\s\S]*)\[([^\[\]]+)\]$/u);
  if (!match) throw new Error(`素材记录缺少方括号事实：${raw}`);
  return {
    raw,
    description: match[1].trim(),
    fact: match[2].trim(),
  };
}

function parseTextWithFact(text) {
  const match = text.match(/^([\s\S]*)\[([^\[\]]+)\]$/u);
  if (!match) throw new Error(`条件条目缺少方括号事实：${text}`);
  return {
    raw: text,
    text: match[1].trim(),
    fact: match[2].trim(),
  };
}

function parseEnding(id, title, rawLines) {
  const before = [];
  const after = [];
  let collectAfter = false;
  let proof = null;
  const facts = [];
  let insert = null;

  for (const raw of rawLines) {
    const line = raw.trim();
    if (!line) continue;

    if (line.startsWith('【结束事实】')) {
      const content = line.slice('【结束事实】'.length).trim();
      for (const part of content.split('；')) {
        const text = part.trim();
        if (!text) continue;
        const proofMatch = text.match(/^proof=([A-Za-z]+)$/u);
        if (proofMatch) {
          proof = proofMatch[1];
        } else {
          facts.push(text);
        }
      }
      continue;
    }

    if (id === 'FA2' && line.startsWith('此处插入《素材来电表》里当前 material 的一段。')) {
      insert = 'call';
      collectAfter = true;
      const rest = line.slice('此处插入《素材来电表》里当前 material 的一段。'.length).trim();
      if (rest) after.push(rest);
      continue;
    }

    if (line.startsWith('插入《素材残留表》对应段落。')) {
      insert = 'residue';
      continue;
    }

    if (line.startsWith('插入《素材来电表》对应段落。')) {
      insert = 'call';
      // 本条后面的“来电者提出新的合作需求……”是执行备注，不是正文。
      continue;
    }

    if (isInstructionLine(line)) continue;
    if (collectAfter) after.push(line);
    else before.push(line);
  }

  if (!proof) throw new Error(`${id} 缺少 proof 结束事实`);
  return {
    id,
    title,
    proof,
    facts,
    insert,
    beforeText: before.join('\n'),
    afterText: after.join('\n'),
  };
}

function parseKeyedRows(lines, keyRegex) {
  return tableCells(lines)
    .filter((cells) => cells[0] && keyRegex.test(cells[0]))
    .map((cells) => ({
      key: cells[0],
      cells: cells.slice(1),
    }));
}

function parseMaterialRows(lines, { withFact = false } = {}) {
  const rows = parseKeyedRows(lines, /^M\d{2}$/u);
  const map = {};
  for (const row of rows) {
    if (row.cells.length < 1) throw new Error(`素材表 ${row.key} 缺少正文`);
    if (withFact) {
      map[row.key] = parseTextWithFact(row.cells[0]);
    } else {
      map[row.key] = { text: row.cells[0] };
    }
  }
  return map;
}

function assertMaterialKeys(label, map, materials) {
  for (const id of materials) {
    if (!map[id]) throw new Error(`${label} 缺少素材 ${id}`);
  }
}

export function parseV03Source(source) {
  const normalized = normalizeNewlines(source);
  const lines = normalized.split('\n');
  const nodes = {};
  const tables = {};
  const lookups = {
    bossEntry: {},
    bossClosing: {},
    materialEntry: {},
    materialBroadcast: {},
    materialRetention: {},
    materialCall: {},
    materialResidue: {},
    moodClosing: {},
  };
  const endings = {};
  const choices = {};
  const materials = {};
  const steps = {};

  function addNode(id, title, text, extra = {}) {
    if (nodes[id]) throw new Error(`节点重复：${id}`);
    if (!text) throw new Error(`节点 ${id} 没有正文`);
    nodes[id] = { id, title: title || null, text, ...extra };
    return nodes[id];
  }

  function addTable(id, table) {
    if (tables[id]) throw new Error(`骰表重复：${id}`);
    tables[id] = table;
  }

  // ---------- 共同开场 ----------
  const o00 = headingSection(lines, /^## O00\s*$/u);
  addNode('O00', null, cleanProse(o00.body));

  // ---------- D1 与三种情绪开场 ----------
  const d1 = headingSection(lines, /^## D1　/u);
  addTable('D1', parseDiceTable(d1.heading, 'D1', d1.body, 100));
  for (const marker of splitBoldMarkers(d1.body, /^\*\*(O[123])\*\*$/u)) {
    const id = marker.match[1];
    addNode(id, null, cleanProse(marker.lines), { mood: MOOD_BY_O[id] });
  }
  if (!nodes.O1 || !nodes.O2 || !nodes.O3) throw new Error('D1 的三种开场正文不完整');

  const o01 = headingSection(lines, /^## O01\s*$/u);
  addNode('O01', null, cleanProse(o01.body));

  // ---------- D2、D2E、四种负责人 ----------
  const d2 = headingSection(lines, /^## D2　/u);
  const d2eStart = requireFindLine(lines, /^### D2E　/u, d2.start, d2.end);
  addTable('D2', parseDiceTable(d2.heading, 'D2', lines.slice(d2.start + 1, d2eStart), 10));

  const d2e = headingSection(lines, /^### D2E　/u);
  addTable('D2E', parseDiceTable(d2e.heading, 'D2E', d2e.body, 2));
  const hostLine = d2e.body.map((line) => line.trim()).find((line) => line.startsWith('【楼主】'));
  if (!hostLine) throw new Error('D2E 缺少 H3 前的楼主发言');
  addNode('H3-preface', null, hostLine);

  for (let index = 1; index <= 4; index += 1) {
    const section = headingSection(lines, new RegExp(`^### H${index}　`, 'u'));
    const match = section.heading.match(new RegExp(`^### H${index}　(.+?)（boss = (Sponsor|Intern|Chair|Viewer)）$`, 'u'));
    if (!match) throw new Error(`无法识别负责人标题：${section.heading}`);
    addNode(`H${index}`, match[1].trim(), cleanProse(section.body), { boss: match[2] });
  }

  // ---------- C1 ----------
  const c1Section = headingSection(lines, /^## C1　/u);
  const c1Options = parseChoiceOptions(c1Section.body);
  choices.C1 = {
    id: 'C1',
    title: titleAfterId(c1Section.heading, 'C1'),
    options: c1Options,
    next: { P: 'P00', Q: 'Q00' },
  };

  // ---------- 第二幕：P / Q 两条路线 ----------
  function collectRoute(path) {
    const route = path;
    const originSection = headingSection(lines, new RegExp(`^## ${route}00　`, 'u'));
    const originTitle = titleAfterId(originSection.heading, `${route}00`);
    addNode(`${route}00`, originTitle, cleanProse(originSection.body));

    const d3Section = headingSection(lines, new RegExp(`^## ${route}-D3　`, 'u'));
    const d3BodyEnd = nextHeadingIndex(lines, d3Section.start + 1);
    addTable(
      `${route}-D3`,
      parseDiceTable(d3Section.heading, `${route}-D3`, lines.slice(d3Section.start + 1, d3BodyEnd), 6),
    );

    for (let number = 1; number <= 3; number += 1) {
      const eventId = `${route}${number}`;
      const eventSection = headingSection(lines, new RegExp(`^### ${eventId}　`, 'u'));
      const d4HeadingIndex = requireFindLine(
        lines,
        new RegExp(`^#### ${eventId}-D4　`, 'u'),
        eventSection.start,
        eventSection.end,
      );
      addNode(
        eventId,
        titleAfterId(eventSection.heading, eventId),
        cleanProse(lines.slice(eventSection.start + 1, d4HeadingIndex)),
        { path: route, eventId },
      );

      const d4Section = headingSection(lines, new RegExp(`^#### ${eventId}-D4　`, 'u'), d4HeadingIndex);
      addTable(
        `${eventId}-D4`,
        parseDiceTable(d4Section.heading, `${eventId}-D4`, d4Section.body, 6),
      );

      const outcomeRegex = new RegExp(
        `^\\*\\*(${eventId}-[ab])　(.+?)（material = (M\\d{2})）\\*\\*$`,
        'u',
      );
      for (const marker of splitBoldMarkers(eventSection.body, outcomeRegex)) {
        const outcomeId = marker.match[1];
        const outcomeTitle = marker.match[2].trim();
        const materialId = marker.match[3];
        const body = cleanProse(marker.lines);
        const record = parseMaterialRecord(body);
        addNode(outcomeId, outcomeTitle, body, {
          path: route,
          eventId,
          material: materialId,
        });
        materials[materialId] = {
          id: materialId,
          nodeId: outcomeId,
          title: outcomeTitle,
          acquisition: record.raw,
          fact: record.fact,
        };
      }
    }
  }

  collectRoute('P');
  collectRoute('Q');

  // ---------- 第三幕：F00、负责人/素材入场、C2 ----------
  const f00 = headingSection(lines, /^## F00　/u);
  const fh1Index = requireFindLine(lines, /^### F-H1 /u, f00.start, f00.end);
  addNode('F00', titleAfterId(f00.heading, 'F00'), cleanProse(lines.slice(f00.start + 1, fh1Index)));

  for (let index = 1; index <= 4; index += 1) {
    const section = headingSection(lines, new RegExp(`^### F-H${index} `, 'u'));
    const match = section.heading.match(new RegExp(`^### F-H${index} (.+)$`, 'u'));
    if (!match) throw new Error(`无法识别 F-H${index} 标题`);
    lookups.bossEntry[BOSS_BY_INDEX[index]] = {
      title: match[1].trim(),
      text: cleanProse(section.body),
    };
  }

  const fmSection = headingSection(lines, /^### F-M /u, f00.start);
  lookups.materialEntry = parseMaterialRows(fmSection.body);

  const c2Section = headingSection(lines, /^### C2　/u, f00.start);
  const c2Options = parseChoiceOptions(c2Section.body);
  choices.C2 = {
    id: 'C2',
    title: titleAfterId(c2Section.heading, 'C2'),
    options: c2Options,
    next: { 'F-A': 'F-A', 'F-B': 'F-B' },
  };

  // ---------- F-A ----------
  const faSection = headingSection(lines, /^## F-A　/u);
  const faD5 = headingSection(lines, /^### F-A-D5　/u, faSection.start);
  lookups.materialBroadcast = parseMaterialRows(lines.slice(faSection.start + 1, faD5.start));
  addTable('F-A-D5', parseDiceTable(faD5.heading, 'F-A-D5', faD5.body, 100));

  for (const marker of splitBoldMarkers(faD5.body, /^\*\*(FA[1-4])《(.+?)》\*\*$/u)) {
    const id = marker.match[1];
    const title = marker.match[2].trim();
    const ending = parseEnding(id, title, marker.lines);
    endings[id] = {
      id,
      title,
      proof: ending.proof,
      facts: ending.facts,
      insert: ending.insert,
      node: id,
      postNode: ending.afterText ? `${id}-post` : null,
    };
    addNode(id, title, ending.beforeText);
    if (ending.afterText) addNode(`${id}-post`, null, ending.afterText);
  }

  const callSection = headingSection(lines, /^### 素材来电表/u, faSection.start);
  lookups.materialCall = parseMaterialRows(callSection.body, { withFact: true });
  const residueSection = headingSection(lines, /^### 素材残留表/u, faSection.start);
  lookups.materialResidue = parseMaterialRows(residueSection.body, { withFact: true });

  // ---------- F-B ----------
  const fbSection = headingSection(lines, /^## F-B　/u);
  const fbD5 = headingSection(lines, /^### F-B-D5　/u, fbSection.start);
  lookups.materialRetention = parseMaterialRows(lines.slice(fbSection.start + 1, fbD5.start));
  const commonStart = requireFindLine(lines, /^【共同播报】$/u, fbSection.start, fbD5.start);
  addNode('FB-COMMON', null, cleanProse(lines.slice(commonStart, fbD5.start)));
  addTable('F-B-D5', parseDiceTable(fbD5.heading, 'F-B-D5', fbD5.body, 100));

  for (const marker of splitBoldMarkers(fbD5.body, /^\*\*(FB[1-4])《(.+?)》\*\*$/u)) {
    const id = marker.match[1];
    const title = marker.match[2].trim();
    const ending = parseEnding(id, title, marker.lines);
    endings[id] = {
      id,
      title,
      proof: ending.proof,
      facts: ending.facts,
      insert: ending.insert,
      node: id,
      postNode: ending.afterText ? `${id}-post` : null,
    };
    addNode(id, title, ending.beforeText);
    if (ending.afterText) addNode(`${id}-post`, null, ending.afterText);
  }

  // ---------- 末场补充 ----------
  const supplement = headingSection(lines, /^## 末场补充/u);
  for (const row of parseKeyedRows(supplement.body, /^(Sponsor|Intern|Chair|Viewer)$/u)) {
    if (!row.cells[0]) throw new Error(`末场负责人 ${row.key} 缺少正文`);
    lookups.bossClosing[row.key] = { text: row.cells[0] };
  }
  for (const row of parseKeyedRows(supplement.body, /^(Mild|Angry|Desperate)$/u)) {
    if (row.cells.length < 2) throw new Error(`末场情绪 ${row.key} 应有两组正文`);
    lookups.moodClosing[`${row.key}|valid`] = { text: row.cells[0] };
    lookups.moodClosing[`${row.key}|invalid`] = { text: row.cells[1] };
  }

  // ---------- 流程图 ----------
  const scene = (items, next, title = null) => ({
    kind: 'scene',
    items,
    next,
    ...(title ? { title } : {}),
  });
  const roll = (rollKey, table) => ({ kind: 'roll', rollKey, table });
  const choice = (choiceId) => ({ kind: 'choice', choiceId });

  const nodeItem = (node) => ({ node });
  const lookupItem = (lookup, by) => ({ lookup, by });

  steps.O00 = scene([nodeItem('O00')], 'D1');
  steps.D1 = roll('D1', 'D1');
  steps.O1 = scene([nodeItem('O1')], 'O01');
  steps.O2 = scene([nodeItem('O2')], 'O01');
  steps.O3 = scene([nodeItem('O3')], 'O01');
  steps.O01 = scene([nodeItem('O01')], 'D2');
  steps.D2 = roll('D2', 'D2');
  steps.D2E = roll('D2E', 'D2E');
  steps.H1 = scene([nodeItem('H1')], 'C1');
  steps.H2 = scene([nodeItem('H2')], 'C1');
  steps.H3 = scene([nodeItem('H3-preface'), nodeItem('H3')], 'C1');
  steps.H4 = scene([nodeItem('H4')], 'C1');
  steps.C1 = choice('C1');

  for (const route of ['P', 'Q']) {
    steps[`${route}00`] = scene([nodeItem(`${route}00`)], `${route}-D3`);
    steps[`${route}-D3`] = roll('D3', `${route}-D3`);
    for (let number = 1; number <= 3; number += 1) {
      const eventId = `${route}${number}`;
      steps[eventId] = scene([nodeItem(eventId)], `${eventId}-D4`);
      steps[`${eventId}-D4`] = roll('D4', `${eventId}-D4`);
      for (const suffix of ['a', 'b']) {
        const outcomeId = `${eventId}-${suffix}`;
        steps[outcomeId] = scene([nodeItem(outcomeId)], 'F00');
      }
    }
  }

  steps.F00 = scene([
    nodeItem('F00'),
    lookupItem('bossEntry', 'boss'),
    lookupItem('materialEntry', 'material'),
  ], 'C2');
  steps.C2 = choice('C2');
  steps['F-A'] = scene([
    lookupItem('materialBroadcast', 'material'),
  ], 'F-A-D5', '新闻照常播出');
  steps['F-B'] = scene([
    lookupItem('materialRetention', 'material'),
    nodeItem('FB-COMMON'),
  ], 'F-B-D5', '今天最重要的新闻');
  steps['F-A-D5'] = roll('D5', 'F-A-D5');
  steps['F-B-D5'] = roll('D5', 'F-B-D5');

  for (const ending of Object.values(endings)) {
    const items = [nodeItem(ending.id)];
    if (ending.insert === 'call') items.push(lookupItem('materialCall', 'material'));
    if (ending.insert === 'residue') items.push(lookupItem('materialResidue', 'material'));
    if (ending.postNode) items.push(nodeItem(ending.postNode));
    items.push(lookupItem('bossClosing', 'boss'));
    items.push(lookupItem('moodClosing', 'moodProof'));
    steps[ending.id] = scene(items, 'END');
  }
  steps.END = { kind: 'end' };

  // ---------- 完整性与一致性检查 ----------
  const materialIds = Array.from({ length: 12 }, (_, index) => `M${String(index + 1).padStart(2, '0')}`);
  for (const id of materialIds) {
    if (!materials[id]) throw new Error(`缺少素材获取节点：${id}`);
  }
  assertMaterialKeys('F-M 素材入场', lookups.materialEntry, materialIds);
  assertMaterialKeys('F-A 播出正文', lookups.materialBroadcast, materialIds);
  assertMaterialKeys('F-A 来电表', lookups.materialCall, materialIds);
  assertMaterialKeys('F-A 残留表', lookups.materialResidue, materialIds);
  assertMaterialKeys('F-B 素材保留', lookups.materialRetention, materialIds);

  for (const boss of ['Sponsor', 'Intern', 'Chair', 'Viewer']) {
    if (!lookups.bossEntry[boss]) throw new Error(`缺少 F00 负责人入场：${boss}`);
    if (!lookups.bossClosing[boss]) throw new Error(`缺少末场负责人反应：${boss}`);
  }
  for (const mood of ['Mild', 'Angry', 'Desperate']) {
    for (const group of ['valid', 'invalid']) {
      if (!lookups.moodClosing[`${mood}|${group}`]) {
        throw new Error(`缺少末场情绪反应：${mood}/${group}`);
      }
    }
  }
  for (const endingId of ['FA1', 'FA2', 'FA3', 'FA4', 'FB1', 'FB2', 'FB3', 'FB4']) {
    if (!endings[endingId]) throw new Error(`缺少结局：${endingId}`);
  }
  if (endings.FA1.insert || endings.FA1.postNode) throw new Error('FA1 不应有素材插入');
  if (endings.FA2.insert !== 'call') throw new Error('FA2 应插入素材来电');
  if (endings.FA3.insert !== 'residue') throw new Error('FA3 应插入素材残留');
  if (endings.FA4.insert !== 'call') throw new Error('FA4 应插入素材来电');
  for (const ending of Object.values(endings)) {
    if (ending.id.startsWith('FB') && ending.insert) throw new Error(`${ending.id} 不应插入 F-A 条件素材`);
  }

  const allSteps = Object.entries(steps);
  for (const [stepId, step] of allSteps) {
    if (step.kind === 'scene') {
      if (!step.next || !steps[step.next]) throw new Error(`场景 ${stepId} 的下一节点不存在：${step.next}`);
      for (const item of step.items) {
        if (item.node && !nodes[item.node]) throw new Error(`场景 ${stepId} 引用了不存在的节点：${item.node}`);
        if (item.lookup && !lookups[item.lookup]) throw new Error(`场景 ${stepId} 引用了不存在的条件表：${item.lookup}`);
      }
    } else if (step.kind === 'roll') {
      if (!tables[step.table]) throw new Error(`骰子步骤 ${stepId} 的骰表不存在：${step.table}`);
      for (const row of tables[step.table].rows) {
        if (!steps[row.ref]) throw new Error(`骰表 ${step.table} 的结果 ${row.ref} 没有对应步骤`);
      }
    } else if (step.kind === 'choice') {
      if (!choices[step.choiceId]) throw new Error(`选择步骤 ${stepId} 的选项不存在`);
      for (const optionId of Object.keys(choices[step.choiceId].next)) {
        if (!choices[step.choiceId].options.some((option) => option.id === optionId)) {
          throw new Error(`选择 ${stepId} 缺少选项定义：${optionId}`);
        }
        if (!steps[choices[step.choiceId].next[optionId]]) {
          throw new Error(`选择 ${stepId} 的下一节点不存在：${optionId}`);
        }
      }
    } else if (step.kind !== 'end') {
      throw new Error(`未知流程步骤类型：${stepId}/${step.kind}`);
    }
  }

  // 所有骰表必须覆盖对应骰子的全部点数。
  for (const table of Object.values(tables)) {
    const cursor = new Array(table.die + 1).fill(false);
    for (const row of table.rows) {
      if (row.min < 1 || row.max > table.die) throw new Error(`${table.id} 区间越界`);
      for (let value = row.min; value <= row.max; value += 1) {
        if (cursor[value]) throw new Error(`${table.id} 区间重叠`);
        cursor[value] = true;
      }
    }
    for (let value = 1; value <= table.die; value += 1) {
      if (!cursor[value]) throw new Error(`${table.id} 遗漏骰点 ${value}`);
    }
  }

  // 每个素材节点之后都应该能通过流程走到末场，且每个素材都可以被 F-A/F-B 使用。
  for (const material of Object.values(materials)) {
    const node = nodes[material.nodeId];
    if (!node || node.material !== material.id) throw new Error(`素材 ${material.id} 与节点不一致`);
  }

  const data = {
    id: 'v0.3',
    meta: {
      title: '本台今晚不播世界末日',
      version: 'V0.3',
      edition: '论坛连续阅读测试版',
      episode: '盖个章',
      source: 'docs/V0.3-source.md',
      sourceHash: createHash('sha256').update(normalized, 'utf8').digest('hex'),
    },
    nodes,
    tables,
    choices,
    lookups,
    endings,
    materials,
    flow: {
      start: 'O00',
      steps,
    },
  };

  return data;
}

function escapeTemplate(text) {
  return text
    .replace(/\\/gu, '\\\\')
    .replace(/`/gu, '\\`')
    .replace(/\$\{/gu, '\\${');
}

function formatValue(value, indent = 0) {
  const pad = ' '.repeat(indent);
  const childPad = ' '.repeat(indent + 2);
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return `[\n${value.map((item) => `${childPad}${formatValue(item, indent + 2)},`).join('\n')}\n${pad}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    const lines = entries.map(([key, item]) => {
      const safeKey = /^[A-Za-z_$][\w$]*$/u.test(key) ? key : JSON.stringify(key);
      return `${childPad}${safeKey}: ${formatValue(item, indent + 2)},`;
    });
    return `{\n${lines.join('\n')}\n${pad}}`;
  }
  if (typeof value === 'string') {
    if (value.includes('\n')) return `\`${escapeTemplate(value)}\``;
    return JSON.stringify(value);
  }
  return JSON.stringify(value);
}

export function serializeV03Data(data) {
  const body = formatValue(data, 0);
  return `// 本文件由 tools/import-v03.mjs 从 docs/V0.3-source.md 生成。\n// 原稿是唯一依据；修改正文前请先修改原稿并重新导入。\n\nconst v03 = ${body};\n\nexport { v03 };\nexport default v03;\n`;
}

function main() {
  const source = readFileSync(SOURCE_PATH, 'utf8');
  const data = parseV03Source(source);
  const generated = serializeV03Data(data);
  const current = (() => {
    try {
      return readFileSync(DATA_PATH, 'utf8');
    } catch {
      return '';
    }
  })();

  if (process.argv.includes('--check')) {
    if (current !== generated) {
      console.error('v0.3.data.js 与原稿导入结果不一致。请运行 npm run v03:story:build');
      process.exitCode = 1;
    } else {
      console.log('v0.3.data.js 与原稿一致。');
    }
    return;
  }

  writeFileSync(DATA_PATH, generated, 'utf8');
  console.log(`已生成 ${DATA_PATH}（${Buffer.byteLength(generated, 'utf8')} bytes）`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
