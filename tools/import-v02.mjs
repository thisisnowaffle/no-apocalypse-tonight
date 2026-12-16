#!/usr/bin/env node
/**
 * V0.2 原稿导入器。
 *
 * 唯一输入：docs/V0.2-source.md
 * 唯一输出：src/story/v0.2.data.js
 *
 * 本文件只做结构拆分，不改写正文。只要原稿的剧本结构继续保持
 * “## 新闻 / ### 事件 / #### 选项 / **片段**”这套写法，就可以
 * 用同一套规则重新导入。改名外的事件请直接修改生成后的数据模块，
 * 或为它单独编写导入器。
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = resolve(HERE, '..');
export const SOURCE_PATH = resolve(PROJECT_ROOT, 'docs/V0.2-source.md');
export const DATA_PATH = resolve(PROJECT_ROOT, 'src/story/v0.2.data.js');

const RANGE_RE = /^(\d+)\s*[～~\-—]\s*(\d+)$/;
const ID_LABEL_RE = /^([A-Z][A-Z0-9-]*)\s*[:：]\s*(.*)$/;

function normalizeNewlines(text) {
  return text.replace(/\r\n?/g, '\n');
}

function sourceLines(source) {
  return normalizeNewlines(source).split('\n');
}

function trimProse(lines) {
  const kept = lines
    .map((line) => line.replace(/\s+$/u, ''))
    .filter((line) => line.trim() !== '' && line.trim() !== '---');
  // 正文中不应遗留任何 Markdown 标题或表格行；出现即说明结构识别失败。
  for (const line of kept) {
    if (/^(#{1,4})\s/.test(line) || line.trim().startsWith('|')) {
      throw new Error(`正文中混入了结构行：${line}`);
    }
  }
  const prose = kept.join('\n').trim();
  if (/[*`]/.test(prose)) {
    throw new Error(`正文中出现未处理的 Markdown 标记：${prose.slice(0, 80)}`);
  }
  return prose;
}

function parseRange(label) {
  const match = label.trim().match(RANGE_RE);
  if (!match) {
    throw new Error(`无法识别骰点区间：${label}`);
  }
  return { min: Number(match[1]), max: Number(match[2]) };
}

function parseTableRow(line) {
  const cells = line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
  return cells;
}

function parseRollTable(lines, { expectedColumns = ['骰点', '事件'], requireLabels = true } = {}) {
  const table = [];
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue;
    const cells = parseTableRow(line);
    if (cells.every((cell) => /^:?-{3,}:?$/.test(cell))) continue;
    if (cells[0] === '骰点' && cells[1] === '新闻') continue;
    if (cells[0] === '骰点' && cells[1] === '事件') continue;
    if (cells.length < 2) throw new Error(`骰表行无法解析：${line}`);
    const { min, max } = parseRange(cells[0]);
    let ref = null;
    let label = cells[1];
    if (requireLabels) {
      const match = cells[1].match(ID_LABEL_RE);
      if (!match) throw new Error(`骰表标签缺少编号：${cells[1]}`);
      ref = match[1];
      label = cells[1];
    }
    table.push({ min, max, ref, label });
  }
  return table;
}

function findHeading(lines, regex, from = 0, to = lines.length) {
  for (let i = from; i < to; i += 1) {
    const match = lines[i].match(regex);
    if (match) return { index: i, match };
  }
  return null;
}

function isStoryBoundary(line) {
  return (
    line.trim() === '---' ||
    /^##\s/.test(line) ||
    /^###\s/.test(line)
  );
}

function collectOption(lines, optionStart, optionEnd) {
  const headingMatch = lines[optionStart].match(/^####\s+([A-Z][A-Z0-9-]*)[\s\u3000]+(.+?)\s*$/);
  if (!headingMatch) throw new Error(`无法识别选项标题：${lines[optionStart]}`);
  const id = headingMatch[1];
  const label = headingMatch[2];

  let cueIndex = -1;
  for (let i = optionStart + 1; i < optionEnd; i += 1) {
    if (/^【掷\s*1D6[:：].*】\s*$/u.test(lines[i].trim())) {
      cueIndex = i;
      break;
    }
  }
  if (cueIndex === -1) throw new Error(`选项 ${id} 缺少“掷 1D6”提示`);

  const cue = lines[cueIndex].trim();
  const tableEnd = (() => {
    for (let i = cueIndex + 1; i < optionEnd; i += 1) {
      if (/^\*\*[A-Z][A-Z0-9-]*《.+?》\*\*\s*$/.test(lines[i])) return i;
    }
    return optionEnd;
  })();

  const table = parseRollTable(lines.slice(cueIndex + 1, tableEnd), {
    expectedColumns: ['骰点', '事件'],
  });
  const outcomes = [];
  for (let i = tableEnd; i < optionEnd; i += 1) {
    const outcomeMatch = lines[i].match(/^\*\*([A-Z][A-Z0-9-]*)《(.+?)》\*\*\s*$/);
    if (!outcomeMatch) continue;
    let bodyEnd = optionEnd;
    for (let j = i + 1; j < optionEnd; j += 1) {
      if (/^#{2,4}\s/.test(lines[j]) || isStoryBoundary(lines[j])) {
        bodyEnd = j;
        break;
      }
      if (/^\*\*[A-Z][A-Z0-9-]*《.+?》\*\*\s*$/.test(lines[j])) {
        bodyEnd = j;
        break;
      }
    }
    outcomes.push({
      id: outcomeMatch[1],
      title: outcomeMatch[2],
      body: trimProse(lines.slice(i + 1, bodyEnd)),
    });
    i = bodyEnd - 1;
  }

  return {
    option: {
      id,
      label,
      lead: trimProse(lines.slice(optionStart + 1, cueIndex)),
      thirdRoll: { cue, die: 6, table },
      outcomes,
    },
    end: optionEnd,
  };
}

function collectEvent(lines, eventStart, eventEnd) {
  const headingMatch = lines[eventStart].match(/^###\s+([A-Z][A-Z0-9-]*)[\s\u3000]+(.+?)\s*$/);
  if (!headingMatch) throw new Error(`无法识别事件标题：${lines[eventStart]}`);
  const id = headingMatch[1];
  const title = headingMatch[2];

  const choicePromptIndex = (() => {
    for (let i = eventStart + 1; i < eventEnd; i += 1) {
      if (lines[i].trim() === '**玩家选择：**') return i;
    }
    return -1;
  })();
  if (choicePromptIndex === -1) throw new Error(`事件 ${id} 缺少玩家选择段`);

  const choicePrompt = lines[choicePromptIndex].trim().replace(/^\*\*/, '').replace(/\*\*$/, '');
  const options = [];
  for (let i = choicePromptIndex + 1; i < eventEnd; i += 1) {
    if (!/^####\s+/.test(lines[i])) continue;
    let next = eventEnd;
    for (let j = i + 1; j < eventEnd; j += 1) {
      if (/^####\s+/.test(lines[j]) || /^###\s/.test(lines[j]) || /^##\s/.test(lines[j])) {
        next = j;
        break;
      }
    }
    options.push(collectOption(lines, i, next).option);
    i = next - 1;
  }

  return {
    event: {
      id,
      title,
      lead: trimProse(lines.slice(eventStart + 1, choicePromptIndex)),
      choicePrompt,
      options,
    },
    end: eventEnd,
  };
}

function headingIndexes(lines, regex, start, end) {
  const indexes = [];
  for (let i = start; i < end; i += 1) {
    if (regex.test(lines[i])) indexes.push(i);
  }
  return indexes;
}

/**
 * 解析 V0.2 原稿。返回值就是写入 v0.2.data.js 的纯数据对象。
 */
export function parseV02Source(source) {
  const normalized = normalizeNewlines(source);
  const lines = sourceLines(normalized);
  const hash = createHash('sha256').update(normalized, 'utf8').digest('hex');

  const prologueHeading = findHeading(lines, /^##\s+(O00)[\s\u3000]+(.+?)\s*$/);
  const firstRollHeading = findHeading(lines, /^###\s+(D01)[：:]\s*(.+?)（1D100）\s*$/);
  const acceptanceHeading = findHeading(lines, /^##\s+DSH\s+交付及验收\s*$/);
  if (!prologueHeading || !firstRollHeading || !acceptanceHeading) {
    throw new Error('未找到 O00 / D01 / DSH 验收等关键分段');
  }
  const storyEnd = acceptanceHeading.index;

  // 新闻 ## 标题，只接受 A–D，避免把使用说明和验收段当成剧情。
  const newsHeadings = headingIndexes(lines, /^##\s+[A-D][\s\u3000]+.+$/, firstRollHeading.index, storyEnd);

  const prologue = {
    id: prologueHeading.match[1],
    title: prologueHeading.match[2],
    prose: trimProse(lines.slice(prologueHeading.index + 1, firstRollHeading.index)),
  };

  const firstRollEnd = newsHeadings[0] ?? storyEnd;
  const firstRoll = {
    id: firstRollHeading.match[1],
    title: firstRollHeading.match[2],
    die: 100,
    table: parseRollTable(lines.slice(firstRollHeading.index + 1, firstRollEnd)),
  };

  const news = [];
  for (let n = 0; n < newsHeadings.length; n += 1) {
    const start = newsHeadings[n];
    const end = newsHeadings[n + 1] ?? storyEnd;
    const heading = lines[start].match(/^##\s+([A-D])[\s\u3000]+(.+?)\s*$/);
    if (!heading) throw new Error(`新闻标题解析失败：${lines[start]}`);
    const id = heading[1];
    const title = heading[2];

    const secondRollHeading = findHeading(
      lines,
      new RegExp(`^###\\s+(${id}-D2)[\\s\\u3000]+(.+?)（1D6）\\s*$`),
      start + 1,
      end,
    );
    if (!secondRollHeading) throw new Error(`新闻 ${id} 缺少 D2 骰表`);
    const secondRoll = {
      id: secondRollHeading.match[1],
      title: secondRollHeading.match[2],
      die: 6,
      ...{ table: [] },
    };

    const eventHeadings = headingIndexes(lines, new RegExp(`^###\\s+${id}[12][\\s\\u3000]+.+$`), secondRollHeading.index + 1, end);
    const secondRollEnd = eventHeadings[0] ?? end;
    secondRoll.table = parseRollTable(lines.slice(secondRollHeading.index + 1, secondRollEnd));

    const events = [];
    for (let e = 0; e < eventHeadings.length; e += 1) {
      const eventStart = eventHeadings[e];
      const eventEnd = eventHeadings[e + 1] ?? end;
      events.push(collectEvent(lines, eventStart, eventEnd).event);
    }

    news.push({
      id,
      title,
      lead: trimProse(lines.slice(start + 1, secondRollHeading.index)),
      secondRoll,
      events,
    });
  }

  const data = {
    id: 'v0.2',
    meta: {
      title: '本台今晚不播世界末日',
      version: 'V0.2',
      edition: '安科演出测试版',
      episode: '来都来了',
      source: 'docs/V0.2-source.md',
      sourceHash: hash,
    },
    prologue,
    firstRoll,
    news,
  };
  return data;
}

function jsLiteral(value) {
  return JSON.stringify(value);
}

function jsProse(value, indent) {
  if (typeof value !== 'string') return jsLiteral(value);
  if (!value.includes('\n')) return jsLiteral(value);
  if (value.includes('`') || value.includes('${')) {
    throw new Error('正文含有反引号或 ${，不能直接写成模板字符串');
  }
  return `\`${value}\``;
}

function formatObject(value, indent = 0) {
  const pad = ' '.repeat(indent);
  const childPad = ' '.repeat(indent + 2);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const lines = value.map((item) => `${childPad}${formatObject(item, indent + 2)},`);
    return `[\n${lines.join('\n')}\n${pad}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    const lines = entries.map(([key, item]) => {
      const safeKey = /^[A-Za-z_$][\w$]*$/.test(key) ? key : jsLiteral(key);
      return `${childPad}${safeKey}: ${formatObject(item, indent + 2)},`;
    });
    return `{\n${lines.join('\n')}\n${pad}}`;
  }
  if (typeof value === 'string') {
    // 多行正文（prose / lead / body）使用模板字符串，便于继续编辑。
    // 单行 cue 也保留为普通字符串。
    if (value.includes('\n')) return jsProse(value, indent);
    return jsLiteral(value);
  }
  return JSON.stringify(value);
}

export function serializeV02Data(data) {
  const body = formatObject(data, 0);
  return `// 本文件由 tools/import-v02.mjs 从 docs/V0.2-source.md 生成。\n// 原稿是唯一依据；修改正文前请先修改原稿并重新导入，或同步更新一致性测试。\n\nconst v02 = ${body};\n\nexport { v02 };\nexport default v02;\n`;
}

function main() {
  const source = readFileSync(SOURCE_PATH, 'utf8');
  const data = parseV02Source(source);
  const generated = serializeV02Data(data);
  const current = (() => {
    try {
      return readFileSync(DATA_PATH, 'utf8');
    } catch {
      return '';
    }
  })();
  if (process.argv.includes('--check')) {
    if (current !== generated) {
      console.error('v0.2.data.js 与原稿导入结果不一致。请运行 npm run story:build');
      process.exitCode = 1;
    } else {
      console.log('v0.2.data.js 与原稿一致。');
    }
    return;
  }
  writeFileSync(DATA_PATH, generated, 'utf8');
  console.log(`已生成 ${DATA_PATH}（${Buffer.byteLength(generated, 'utf8')} bytes）`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
