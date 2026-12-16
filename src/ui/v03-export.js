/**
 * 把一局已经发生的正文与骰点记录导出为纯文本，供策划收集试玩反馈。
 * 只读取状态和剧本数据，不改变本局。
 */
import {
  BOSS_TEXT,
  MOOD_TEXT,
  PATH_TEXT,
  PROOF_TEXT,
  ROLL_TEXT,
  labelOr,
} from './v03-labels.js';

function lineOfSegment(segment) {
  const lines = [segment.text];
  if (segment.source === 'lookup' && segment.fact) lines.push(`[${segment.fact}]`);
  return lines.join('\n');
}

export function buildTranscript(story, state, { mode = 'normal' } = {}) {
  const lines = [];
  lines.push(`《${story.meta.title}》${story.meta.version} · 测试篇《${story.meta.episode}》`);
  lines.push(`模式：${mode === 'test' ? '开发测试' : '正常'}`);
  lines.push('');

  for (const entry of state.feed) {
    if (entry.kind === 'scene') {
      if (entry.title) lines.push(`【${entry.title}】`);
      for (const segment of entry.segments) {
        if (segment.title && segment.title !== entry.title) lines.push(`【${segment.title}】`);
        lines.push(lineOfSegment(segment));
      }
      lines.push('');
    } else if (entry.kind === 'roll') {
      const cells = entry.cells?.join(' / ') ?? entry.label;
      lines.push(
        `[骰点] ${entry.title} · ${ROLL_TEXT[entry.rollKey] ?? `1D${entry.die}`} → ${entry.value}（命中 ${entry.min}～${entry.max}：${cells}）`,
      );
      lines.push('');
    } else if (entry.kind === 'choice') {
      lines.push(`[选择] ${entry.title} → ${entry.label}`);
      lines.push('');
    }
  }

  lines.push('—— 本局状态 ——');
  lines.push(`情绪：${labelOr(state.mood, MOOD_TEXT)}`);
  lines.push(`负责人：${labelOr(state.boss, BOSS_TEXT)}`);
  lines.push(`路线：${labelOr(state.path, PATH_TEXT)}`);
  lines.push(`事件：${state.eventId ?? '—'}`);
  lines.push(
    `素材：${state.material ? `${state.material} · ${story.materials[state.material]?.title ?? ''}` : '—'}`,
  );
  lines.push(
    `末场事件：${state.ending ? `${state.ending}《${story.endings[state.ending]?.title ?? ''}》` : '—'}`,
  );
  lines.push(`实习证明：${labelOr(state.proof, PROOF_TEXT)}`);
  lines.push('');
  lines.push('本局事实：');
  if (state.facts.length === 0) lines.push('（暂无）');
  else state.facts.forEach((fact) => lines.push(`- ${fact}`));
  lines.push('');
  return lines.join('\n');
}
