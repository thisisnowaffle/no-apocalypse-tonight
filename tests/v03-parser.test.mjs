import test from 'node:test';
import assert from 'node:assert/strict';
import data from '../src/story/v0.3.data.js';
import {
  parseV03Line,
  parseV03Prose,
  V03_ROLE_NAMES,
} from '../src/ui/v03-parser.js';

test('V0.3 称号与表情提示：场景行只显示称号，不显示表情', () => {
  const cue = parseV03Line('【临时工／着急】');
  assert.equal(cue.type, 'scene');
  assert.equal(cue.raw, '【临时工／着急】');
  assert.equal(cue.text, '临时工');

  const office = parseV03Line('【办公室。甲方／礼貌的微笑】');
  assert.equal(office.type, 'scene');
  assert.equal(office.text, '办公室。甲方');
  assert.equal(parseV03Line('【电视台。下午六点。】').text, '电视台。下午六点。');

  assert.ok(V03_ROLE_NAMES.includes('前台长'));
  assert.ok(V03_ROLE_NAMES.includes('椅子'));
  assert.ok(V03_ROLE_NAMES.includes('教员'));
});

test('对白：称号对白、动作对白、无主对白与混合行', () => {
  const simple = parseV03Line('临时工：“您去哪？”');
  assert.equal(simple.type, 'dialogue');
  assert.equal(simple.speaker, '临时工');
  assert.equal(simple.action, null);
  assert.equal(simple.text, '“您去哪？”');

  const action = parseV03Line('台长把纸箱塞给外勤：“我不是台长了。”');
  assert.equal(action.type, 'dialogue');
  assert.equal(action.speaker, '台长');
  assert.equal(action.action, '把纸箱塞给外勤');
  assert.equal(action.text, '“我不是台长了。”');

  const anonymous = parseV03Line('“那您能不能先告诉我车停哪儿了？”');
  assert.equal(anonymous.type, 'dialogue');
  assert.equal(anonymous.speaker, null);
  assert.equal(anonymous.text, '“那您能不能先告诉我车停哪儿了？”');

  const mixed = parseV03Line(
    '主播：“本台前台长今日完成跨行业就业试岗。”镜头切到穿鲨鱼服抢客人的录像。',
  );
  assert.equal(mixed.type, 'dialogue');
  assert.equal(mixed.speaker, '主播');
  assert.equal(mixed.text, '“本台前台长今日完成跨行业就业试岗。”');
  assert.equal(mixed.after, '镜头切到穿鲨鱼服抢客人的录像。');

  const reminder = parseV03Line(
    '临时工掏出手机，收到一封来自“工服人事系统”的提醒：“恭喜入职洗涤公司，本月工作安排如下。”',
  );
  assert.equal(reminder.type, 'dialogue');
  assert.equal(reminder.speaker, null, '来自提醒的引语不应误归给临时工');
  assert.match(reminder.action, /^临时工掏出手机/);
});

test('楼主、素材记录、单据表单与普通旁白使用不同节拍类型', () => {
  const host = parseV03Line('【楼主】台长，你办公室那把椅子到底值多少钱啊。');
  assert.equal(host.type, 'host');
  assert.equal(host.text, '台长，你办公室那把椅子到底值多少钱啊。');

  const record = parseV03Line('素材：抵押签字录像及虚拟见证记录。[前台长本人曾参与交接的直播确认]');
  assert.equal(record.type, 'record');
  assert.equal(record.prefix, '素材：');
  assert.equal(record.description, '抵押签字录像及虚拟见证记录。');
  assert.equal(record.fact, '前台长本人曾参与交接的直播确认');

  const form = parseV03Line('抵押人：本台台长。');
  assert.equal(form.type, 'form');
  assert.equal(form.raw, '抵押人：本台台长。');

  const narration = parseV03Line('外勤上午出了门，还没回来。台长的办公室里一直有搬东西的声音。');
  assert.equal(narration.type, 'narration');
  assert.equal(narration.raw, '外勤上午出了门，还没回来。台长的办公室里一直有搬东西的声音。');
});

test('所有剧本正文只要逐行解析，raw 都与原文逐行一致', () => {
  const texts = [
    ...Object.values(data.nodes).map((node) => node.text),
    ...Object.values(data.lookups).flatMap((map) =>
      Object.values(map).map((entry) => entry.text),
    ),
  ];
  for (const text of texts) {
    const rawLines = text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    assert.deepEqual(
      parseV03Prose(text).map((beat) => beat.raw),
      rawLines,
      '解析器改写了正文行',
    );
  }
});

test('条件素材与末场文本中的混合引语也能拆成对白和后续旁白', () => {
  const beats = parseV03Prose(data.lookups.bossClosing.Sponsor.text);
  assert.equal(beats.length, 1);
  assert.equal(beats[0].type, 'dialogue');
  assert.equal(beats[0].speaker, '甲方');
  assert.match(beats[0].action, /^拿起当晚节目单/);
  assert.equal(beats[0].text, '“你们明天慢慢算。”');
  assert.equal(beats[0].after, null);

  const broadcast = parseV03Prose(data.lookups.materialBroadcast.M01.text);
  assert.equal(broadcast.length, 1);
  assert.equal(broadcast[0].speaker, '主播');
  assert.match(broadcast[0].after, /^镜头切到/);
});
