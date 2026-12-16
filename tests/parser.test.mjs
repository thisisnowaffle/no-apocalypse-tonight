import test from 'node:test';
import assert from 'node:assert/strict';
import story from '../src/story/index.js';
import { parseProse } from '../src/ui/parser.js';

test('场景、对白、动作、记录、字幕和表格项被区分，但 raw 不改写', () => {
  const cases = [
    ['【六点五十九分。演播室。】', 'scene', {}],
    ['主播：“今天稿呢？”', 'dialogue', { speaker: '主播', action: null, text: '“今天稿呢？”' }],
    ['主播从另一边走过来：“你也能动？”', 'dialogue', { speaker: '主播', action: '从另一边走过来', text: '“你也能动？”' }],
    ['台长看合同：“从哪搬？”', 'dialogue', { speaker: '台长', action: '看合同', text: '“从哪搬？”' }],
    ['弟弟：（举牌）“十天往返，含住宿和早餐。”', 'dialogue', { speaker: '弟弟', action: '（举牌）', text: '“十天往返，含住宿和早餐。”' }],
    ['台长（举纸）：给它转正。', 'dialogue', { speaker: '台长', action: '（举纸）', text: '给它转正。' }],
    ['“搬到哪？”', 'dialogue', { speaker: null, action: null, text: '“搬到哪？”' }],
    ['门外有个人拿着一份报纸进来：“主播，你昨天请假去哪儿了？”', 'dialogue', { speaker: null, action: '门外有个人拿着一份报纸进来', text: '“主播，你昨天请假去哪儿了？”' }],
    ['记录：[台长的欠租获得意外的偿付材料；十分钟午休已用完]。', 'record', {}],
    ['字幕：明天见。', 'caption', {}],
    ['失物名称：午休（10分钟）', 'form', {}],
    ['台长反复看简历里一项：二十年本台经验。', 'narration', {}],
    ['画面：明日晚间新闻，片尾字幕。', 'narration', {}],
    ['工作人员递出一张旧登记证。', 'narration', {}],
  ];
  for (const [raw, type, expected] of cases) {
    const [beat] = parseProse(raw);
    assert.equal(beat.type, type, raw);
    assert.equal(beat.raw, raw, 'raw 必须逐字保留');
    for (const [key, value] of Object.entries(expected)) {
      assert.equal(beat[key], value, `${raw} 的 ${key}`);
    }
  }
});

test('角色称号不会被拆开，未知说话人不会被擅自命名', () => {
  const variants = [
    ['未来临时工：“现在能看到我吗？”', '未来临时工'],
    ['未来的临时工：“听我说。待会儿有一家公司打电话，你一定要接。”', '未来的临时工'],
    ['现在的临时工：“喂……喂？我们台长在。什么？你们是来招台长的？”', '现在的临时工'],
    ['本台台长：“其实我对这个收购计划也做了一些前期……”', '本台台长'],
    ['外星台长：“你谁啊？”', '外星台长'],
    ['未来主播：“明天见。”', '未来主播'],
    ['饮水机：“吵什么。”', '饮水机'],
  ];
  for (const [raw, speaker] of variants) {
    const [beat] = parseProse(raw);
    assert.equal(beat.type, 'dialogue');
    assert.equal(beat.speaker, speaker);
  }
  const unknownRaw = '门外有个人拿着一份报纸进来：“主播，你昨天请假去哪儿了？”';
  const [unknown] = parseProse(unknownRaw);
  assert.equal(unknown.type, 'dialogue');
  assert.equal(unknown.speaker, null);
  assert.equal(unknown.action, '门外有个人拿着一份报纸进来');
  assert.equal(unknown.raw, unknownRaw);
});

test('所有剧本正文行都能被识别，且没有一行在解析中丢失或改写', () => {
  const storyTexts = [];
  const add = (text) => storyTexts.push(text);
  add(story.prologue.prose);
  for (const news of story.news) {
    add(news.lead);
    for (const event of news.events) {
      add(event.lead);
      for (const option of event.options) {
        add(option.lead);
        add(option.thirdRoll.cue);
        for (const outcome of option.outcomes) add(outcome.body);
      }
    }
  }
  const allowedTypes = new Set(['scene', 'narration', 'dialogue', 'record', 'form', 'caption']);
  let totalLines = 0;
  for (const text of storyTexts) {
    const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
    const beats = parseProse(text);
    totalLines += lines.length;
    assert.equal(beats.length, lines.length, '每个正文行都应且只应成为一个节拍');
    assert.deepEqual(beats.map((beat) => beat.raw), lines);
    for (const beat of beats) {
      assert.equal(allowedTypes.has(beat.type), true);
      assert.equal(typeof beat.raw, 'string');
    }
  }
  assert.ok(totalLines > 350);
});
