import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import story from '../src/story/index.js';
import { parseV02Source, PROJECT_ROOT } from '../tools/import-v02.mjs';
import { validateTable } from '../src/core/dice.js';
import { parseProse } from '../src/ui/parser.js';
import { PHASE } from '../src/core/scheduler.js';
import { createGame, validateStoryTables } from '../src/core/world.js';
import { createMemoryStorage } from '../src/core/save.js';

const sourcePath = resolve(PROJECT_ROOT, 'docs/V0.2-source.md');

test('生成的数据与 V0.2 原稿逐字段一致', () => {
  const source = readFileSync(sourcePath, 'utf8');
  const parsed = parseV02Source(source);
  assert.deepEqual(story, parsed);
  assert.match(story.meta.sourceHash, /^[a-f0-9]{64}$/);
});

test('原稿的行、表格与标题数量全部覆盖到数据结构中', () => {
  const lines = readFileSync(sourcePath, 'utf8').replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((line) => line.startsWith('## O00'));
  const end = lines.findIndex((line) => line.startsWith('## DSH'));
  assert.ok(start > 0 && end > start);

  const region = lines.slice(start, end);
  const sourceContentLines = [];
  const sourceTables = [];
  for (const raw of region) {
    const line = raw.trim();
    if (!line || line === '---') continue;
    if (/^#{2,4}\s/.test(line)) continue;
    if (line.startsWith('**')) continue;
    if (line.startsWith('|')) {
      const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
      if (cells.every((cell) => /^:?-{3,}:?$/.test(cell))) continue;
      if (cells[0] === '骰点') continue;
      sourceTables.push(`${cells[0]}|${cells[1]}`);
      continue;
    }
    sourceContentLines.push(line);
  }

  const content = [];
  const addProse = (text) => content.push(...text.split('\n').map((line) => line.trim()).filter(Boolean));
  addProse(story.prologue.prose);
  for (const news of story.news) {
    addProse(news.lead);
    for (const event of news.events) {
      addProse(event.lead);
      for (const option of event.options) {
        addProse(option.lead);
        content.push(option.thirdRoll.cue);
        for (const outcome of option.outcomes) {
          addProse(outcome.body);
        }
      }
    }
  }

  assert.deepEqual([...content].sort(), [...sourceContentLines].sort(), '正文行存在遗漏、重复或改写');

  const tables = [];
  const addTable = (table) => {
    for (const row of table) tables.push(`${row.min}～${row.max}|${row.label}`);
  };
  addTable(story.firstRoll.table);
  for (const news of story.news) {
    addTable(news.secondRoll.table);
    for (const event of news.events) {
      for (const option of event.options) addTable(option.thirdRoll.table);
    }
  }
  assert.deepEqual([...tables].sort(), [...sourceTables].sort(), '骰表行存在遗漏、重复或改写');

  assert.equal((readFileSync(sourcePath, 'utf8').match(/^#### [A-D]\d-[PQ]/gm) ?? []).length, 16);
  assert.equal((readFileSync(sourcePath, 'utf8').match(/^\*\*[A-D]\d-[PQ][12]《/gm) ?? []).length, 32);
  assert.equal((readFileSync(sourcePath, 'utf8').match(/^\*\*玩家选择：\*\*$/gm) ?? []).length, 8);
});

test('四种新闻、八种次级事件、十六张第三骰表、三十二条路线', () => {
  assert.equal(story.news.length, 4);
  assert.deepEqual(story.news.map((news) => news.id), ['A', 'B', 'C', 'D']);
  assert.equal(story.firstRoll.die, 100);
  assert.equal(story.firstRoll.table.length, 4);

  const allEvents = story.news.flatMap((news) => news.events);
  assert.equal(allEvents.length, 8);
  assert.deepEqual(allEvents.map((event) => event.id), ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2']);

  const allOptions = allEvents.flatMap((event) => event.options);
  assert.equal(allOptions.length, 16);
  assert.equal(allOptions.filter((option) => option.thirdRoll.table.length === 2).length, 16);
  assert.equal(allOptions.flatMap((option) => option.outcomes).length, 32);
  assert.equal(new Set(allOptions.flatMap((option) => option.outcomes.map((outcome) => outcome.id))).size, 32);
});

test('每个节点都有两个选项、每个选项都有两个片段和完整记录', () => {
  for (const news of story.news) {
    assert.equal(news.lead.trim().length > 0, true, `${news.id} 新闻缺少开场正文`);
    assert.equal(news.events.length, 2, `${news.id} 应有 2 个次级事件`);
    for (const event of news.events) {
      assert.equal(event.lead.trim().length > 0, true, `${event.id} 缺少事件正文`);
      assert.equal(event.choicePrompt, '玩家选择：');
      assert.equal(event.options.length, 2, `${event.id} 应有两个追踪方向`);
      for (const option of event.options) {
        assert.equal(option.lead.trim().length > 0, true, `${option.id} 缺少选项前置正文`);
        assert.match(option.thirdRoll.cue, /^【掷 1D6：.+】$/);
        assert.equal(option.thirdRoll.die, 6);
        assert.equal(option.outcomes.length, 2, `${option.id} 应有两个后续片段`);
        for (const outcome of option.outcomes) {
          const beats = parseProse(outcome.body);
          assert.ok(beats.length > 0, `${outcome.id} 缺少正文`);
          const records = beats.filter((beat) => beat.type === 'record');
          assert.equal(records.length, 1, `${outcome.id} 应恰好有一条记录`);
          assert.equal(records[0].raw, outcome.body.trim().split('\n').at(-1), `${outcome.id} 的记录应位于片段末尾`);
        }
      }
    }
  }
});

test('所有骰表完整覆盖，无重叠、无遗漏，且区间引用正确', () => {
  assert.deepEqual(validateStoryTables(story), []);
  assert.deepEqual(validateTable(story.firstRoll.table, 100), []);
  for (const news of story.news) {
    assert.deepEqual(validateTable(news.secondRoll.table, 6), []);
    for (const event of news.events) {
      for (const option of event.options) {
        assert.deepEqual(validateTable(option.thirdRoll.table, 6), []);
      }
    }
  }

  assert.deepEqual(story.firstRoll.table.map((row) => row.ref), story.news.map((news) => news.id));
  for (const news of story.news) {
    assert.deepEqual(news.secondRoll.table.map((row) => row.ref), news.events.map((event) => event.id));
    for (const event of news.events) {
      for (const option of event.options) {
        assert.deepEqual(
          option.thirdRoll.table.map((row) => row.ref),
          option.outcomes.map((outcome) => outcome.id),
        );
      }
    }
  }
});

test('原稿中的 C、D 名称差异被原样保留，没有被擅自统一', () => {
  assert.equal(story.firstRoll.table[2].label, 'C：本台面向全市招聘员工，条件不限');
  assert.equal(story.news[2].title, '本台公开招聘，条件不限');
  assert.equal(story.firstRoll.table[3].label, 'D：本台明天的节目已经全部播完');
  assert.equal(story.news[3].title, '本台明天的节目已经播完');
});

test('正常入口处于序章，首格正文已翻开但没有任何骰点', () => {
  const game = createGame({
    story,
    mode: 'normal',
    storage: createMemoryStorage(),
    fresh: true,
    rng: () => { throw new Error('尚未到投骰时机'); },
    now: () => 1,
  });
  assert.equal(game.state.phase, PHASE.PROLOGUE);
  assert.equal(game.state.reveal, 1);
  assert.equal(game.state.rolls.every((value) => value === null), true);
  assert.equal(game.state.route.newsId, null);
  assert.equal(game.state.history.length, 1);
});
