/**
 * V0.3 正文行解析。
 *
 * 与 V0.2 的逐行点击播放不同，V0.3 按完整自然段连续追加；但正文仍然是一行一个
 * 节拍。这里只做显示分类，不改写 raw。角色称号只显示称号，表情提示不进入正文。
 */
import { ROLE_NAMES as V02_ROLE_NAMES } from './parser.js';

export const V03_ROLE_NAMES = Object.freeze([
  ...new Set([
    ...V02_ROLE_NAMES,
    '前台长',
    '负责人',
    '老板',
    '保安',
    '大姐',
    '员工',
    '投诉人',
    '教员',
    '甲方',
    '椅子',
    '观众',
    '工作人员',
    '主持人',
    '大爷',
    '前台',
  ]),
].sort((a, b) => b.length - a.length));

const FORM_PREFIX = /^(抵押人|抵押物|处置时间|演员名单|临时负责人|单位名称|实习期间|工作岗位)：/u;
const RECORD_PREFIX = /^(素材：|记录并带回：)([\s\S]*)$/u;
const HOST_PREFIX = /^【楼主】([\s\S]*)$/u;
const SCENE_RE = /^【([\s\S]*)】$/u;
const COLON = '：';

function matchRole(label) {
  if (!label || /[“”]/u.test(label)) return null;
  for (const role of V03_ROLE_NAMES) {
    if (label === role) return { speaker: role, action: '' };
    if (label.startsWith(role) && label.length > role.length) {
      return { speaker: role, action: label.slice(role.length).trim() };
    }
  }
  return null;
}

function splitSpeech(text) {
  let rest = text.trim();
  let leadingAction = '';
  const leading = rest.match(/^（[^）]*）/u);
  if (leading) {
    leadingAction = leading[0];
    rest = rest.slice(leading[0].length).trim();
  }
  if (!rest.startsWith('“')) return null;
  const end = rest.indexOf('”', 1);
  if (end < 0) return null;
  return {
    text: rest.slice(0, end + 1),
    after: rest.slice(end + 1).trim() || null,
    leadingAction,
  };
}

function findDialogueParts(line) {
  if (line.startsWith('“')) {
    const split = splitSpeech(line);
    if (split) return { label: null, ...split };
  }
  let index = line.indexOf(COLON);
  while (index >= 0) {
    const rest = line.slice(index + 1).trim();
    if (rest.startsWith('“') || rest.startsWith('（')) {
      const split = splitSpeech(rest);
      if (split) {
        return {
          label: line.slice(0, index).trim(),
          ...split,
        };
      }
    }
    index = line.indexOf(COLON, index + 1);
  }
  return null;
}

function parseDialogue(line) {
  const parts = findDialogueParts(line);
  if (!parts) return null;
  const matched = matchRole(parts.label);
  let speaker = null;
  let action = '';
  if (matched) {
    speaker = matched.speaker;
    action = matched.action;
  } else if (parts.label) {
    action = parts.label;
  }
  if (parts.leadingAction) action = action ? `${action}${parts.leadingAction}` : parts.leadingAction;
  return {
    type: 'dialogue',
    raw: line,
    speaker,
    action: action || null,
    text: parts.text,
    after: parts.after,
    attributed: Boolean(speaker),
  };
}

function parseRecord(line) {
  const match = line.match(RECORD_PREFIX);
  if (!match) return null;
  const rest = match[2].trim();
  const factMatch = rest.match(/^([\s\S]*)\[([^\[\]]+)\]$/u);
  return {
    type: 'record',
    raw: line,
    prefix: match[1],
    description: factMatch ? factMatch[1].trim() : rest,
    fact: factMatch ? factMatch[2].trim() : null,
  };
}

function parseLine(rawLine) {
  const line = rawLine.trim();
  if (!line) return null;

  const host = line.match(HOST_PREFIX);
  if (host) {
    return { type: 'host', raw: line, text: host[1].trim() };
  }

  const scene = line.match(SCENE_RE);
  if (scene) {
    const inside = scene[1];
    const slash = inside.indexOf('／');
    return {
      type: 'scene',
      raw: line,
      text: slash >= 0 ? inside.slice(0, slash) : inside,
    };
  }

  if (FORM_PREFIX.test(line)) {
    return { type: 'form', raw: line };
  }

  const record = parseRecord(line);
  if (record) return record;

  const dialogue = parseDialogue(line);
  if (dialogue) return dialogue;

  return { type: 'narration', raw: line };
}

const cache = new Map();

/**
 * 逐行解析一段正文。返回的每个节拍都保留 raw，渲染时不会改写原句。
 */
export function parseV03Prose(text) {
  if (cache.has(text)) return cache.get(text);
  const beats = String(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map(parseLine)
    .filter(Boolean);
  cache.set(text, beats);
  return beats;
}

export { parseLine as parseV03Line };
