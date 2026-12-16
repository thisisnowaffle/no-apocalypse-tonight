/**
 * V0.3 状态标签。只出现在记录区、末场结算与导出文本里，不写进剧情旁白。
 */
export const MOOD_TEXT = Object.freeze({
  Mild: 'Mild（平常）',
  Angry: 'Angry（不耐烦）',
  Desperate: 'Desperate（着急）',
});

export const BOSS_TEXT = Object.freeze({
  Sponsor: 'Sponsor（甲方）',
  Intern: 'Intern（临时工）',
  Chair: 'Chair（椅子）',
  Viewer: 'Viewer（观众）',
});

export const PATH_TEXT = Object.freeze({
  P: 'P（跟上前台长）',
  Q: 'Q（留台找素材）',
});

export const PROOF_TEXT = Object.freeze({
  Pending: 'Pending（待盖章）',
  Issued: 'Issued（已生效）',
  Rejected: 'Rejected（仍无效）',
  Overissued: 'Overissued（有效但重复签发）',
  Unusual: 'Unusual（已生效但发生身份异常）',
});

export const PROOF_GROUP_TEXT = Object.freeze({
  valid: '可用普通证明（Issued / Overissued）',
  invalid: '未拿到可用普通证明（Rejected / Unusual）',
});

export const ROLL_TEXT = Object.freeze({
  D1: 'D1 · 1D100',
  D2: 'D2 · 1D10',
  D2E: 'D2E · 1D2',
  D3: 'D3 · 1D6',
  D4: 'D4 · 1D6',
  D5: 'D5 · 1D100',
});

export function labelOr(value, map, fallback = '—') {
  return value == null ? fallback : map[value] ?? value;
}
