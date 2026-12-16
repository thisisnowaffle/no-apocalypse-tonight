/**
 * 把剧本里的“一行正文”拆成可渲染的节拍。
 *
 * 这里只做识别和显示分类，不改写 raw。测试会核对每个 raw 与 V0.2 原稿一致。
 * 以后新增角色称号时，只需要把新称号补进 ROLE_NAMES；
 * 不在列表里的“某人做着某事：”会被当作动作 + 对白，而不会被擅自命名。
 */
const ROLE_NAMES = [
  '本台台长',
  '外星台长',
  '现在的临时工',
  '未来的临时工',
  '未来临时工',
  '现在临时工',
  '未来主播',
  '前市长',
  '现市长',
  '前员工',
  '外卖员',
  '送货员',
  '冠军马',
  '工作人员',
  '面试者',
  '电视机',
  '收音机',
  '经纪人',
  '志愿者',
  '饮水机',
  '台长',
  '主播',
  '外勤',
  '临时工',
  '债主',
  '记者',
  '哥哥',
  '弟弟',
  '保安',
  '小孩',
  '来客',
  '客户',
  '电话',
  '马',
].sort((a, b) => b.length - a.length);

const FORM_PREFIX = /^(失物名称|失主|遗失地点|失物|登记类型|标签|工作经验|期望职位)：/u;
const COLON_RE = /^([^：]+)：([\s\S]*)$/u;
const PAREN_SUFFIX_RE = /^(.*?)(（[^）]*）)$/u;
const LEADING_ACTION_RE = /^(（[^）]*）)(“[\s\S]*”)$/u;

function matchRole(base) {
  for (const role of ROLE_NAMES) {
    if (base === role) return { role, rest: '' };
    if (base.startsWith(role) && base.length > role.length) {
      return { role, rest: base.slice(role.length) };
    }
  }
  return null;
}

function labelParts(label) {
  const paren = label.match(PAREN_SUFFIX_RE);
  const base = paren ? paren[1] : label;
  const suffixAction = paren ? paren[2] : '';
  return { base, suffixAction };
}

function isExactRole(label) {
  const { base } = labelParts(label);
  return ROLE_NAMES.includes(base);
}

function isDialogueShape(line) {
  const match = line.match(COLON_RE);
  if (!match) return null;
  const [, label, speech] = match;
  if (isExactRole(label)) return match;
  if (/^(?:（[^）]*）)?“/.test(speech)) return match;
  return null;
}

function parseDialogue(line) {
  const match = line.match(COLON_RE);
  const rawLabel = match ? match[1] : '';
  let speech = match ? match[2] : line;
  if (!match) {
    return { type: 'dialogue', raw: line, speaker: null, action: null, text: line, attributed: false };
  }

  const { base, suffixAction } = labelParts(rawLabel);
  const roleMatch = matchRole(base);
  let speaker = null;
  let action = '';
  if (roleMatch) {
    speaker = roleMatch.role;
    action = `${roleMatch.rest}${suffixAction}`;
  } else {
    action = `${base}${suffixAction}`;
  }

  const leading = speech.match(LEADING_ACTION_RE);
  if (leading) {
    action += leading[1];
    speech = leading[2];
  }

  return {
    type: 'dialogue',
    raw: line,
    speaker,
    action: action || null,
    text: speech,
    attributed: Boolean(speaker),
  };
}

/**
 * @param {string} line 已去掉首尾空白的正文行
 * @returns {{type: 'scene'|'narration'|'dialogue'|'record'|'form'|'caption', raw: string}}
 */
function parseLine(rawLine) {
  const line = rawLine.trim();
  if (/^【[\s\S]*】$/.test(line)) {
    return { type: 'scene', raw: line };
  }
  if (/^记录：\[[\s\S]*\]。$/.test(line)) {
    return { type: 'record', raw: line };
  }
  if (/^字幕：/.test(line)) {
    return { type: 'caption', raw: line };
  }
  if (FORM_PREFIX.test(line)) {
    return { type: 'form', raw: line };
  }
  if (/^“[\s\S]*”$/.test(line)) {
    return parseDialogue(line);
  }
  const dialogue = isDialogueShape(line);
  if (dialogue) {
    return parseDialogue(line);
  }
  return { type: 'narration', raw: line };
}

const cache = new Map();

/**
 * 逐行解析正文。空行只是排版间隔，不单独成为节拍。
 * 返回的数组按出现顺序排列；每个节拍的 raw 保留该行原文。
 */
export function parseProse(text) {
  if (cache.has(text)) return cache.get(text);
  const beats = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map(parseLine);
  cache.set(text, beats);
  return beats;
}

export { ROLE_NAMES };
