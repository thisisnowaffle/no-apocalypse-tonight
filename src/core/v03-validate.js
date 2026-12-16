/**
 * V0.3 数据与流程的自检。
 *
 * 运行时不读取 Markdown；这个模块只检查已经生成好的剧本对象：
 * 骰表是否完整、流程引用是否有效、所有素材与结局是否齐全、是否存在不可达步骤。
 */
import { validateTable } from './dice.js';

export const V03_ROLL_SIDES = Object.freeze({
  D1: 100,
  D2: 10,
  D2E: 2,
  D3: 6,
  D4: 6,
  D5: 100,
});

export const V03_ROLL_KEYS = Object.freeze(Object.keys(V03_ROLL_SIDES));

const PROOFS = new Set(['Pending', 'Issued', 'Rejected', 'Overissued', 'Unusual']);
const MOODS = ['Mild', 'Angry', 'Desperate'];
const BOSSES = ['Sponsor', 'Intern', 'Chair', 'Viewer'];
const MATERIAL_IDS = Array.from({ length: 12 }, (_, index) => `M${String(index + 1).padStart(2, '0')}`);
const FORBIDDEN_STORY_MARKERS = [
  'proof=',
  'material =',
  'boss =',
  '【结束事实】',
  '此处插入',
  '这里插入',
  '根据 material',
];

export function validateV03Story(story) {
  const problems = [];
  const add = (message) => problems.push(message);

  if (!story || typeof story !== 'object') {
    return ['剧本对象不存在'];
  }
  if (story.id !== 'v0.3') add(`story.id 应为 v0.3，实际为 ${story.id}`);
  const steps = story.flow?.steps;
  if (!steps || typeof steps !== 'object') {
    return [...problems, '缺少 flow.steps'];
  }
  if (!steps[story.flow.start]) add(`flow.start 指向不存在的步骤：${story.flow.start}`);

  // ---------- 节点与条件表 ----------
  for (const [id, node] of Object.entries(story.nodes ?? {})) {
    if (!node || typeof node.text !== 'string' || !node.text.trim()) add(`节点 ${id} 缺少正文`);
    if (node?.text) {
      for (const marker of FORBIDDEN_STORY_MARKERS) {
        if (node.text.includes(marker)) add(`节点 ${id} 混入了状态/执行标记：${marker}`);
      }
    }
  }
  for (const [lookupName, map] of Object.entries(story.lookups ?? {})) {
    if (!map || typeof map !== 'object') {
      add(`条件表 ${lookupName} 不存在`);
      continue;
    }
    for (const [key, entry] of Object.entries(map)) {
      if (!entry || typeof entry.text !== 'string' || !entry.text.trim()) {
        add(`条件表 ${lookupName}/${key} 缺少正文`);
        continue;
      }
      for (const marker of FORBIDDEN_STORY_MARKERS) {
        if (entry.text.includes(marker)) add(`条件表 ${lookupName}/${key} 混入了执行标记：${marker}`);
      }
    }
  }

  // ---------- 骰表 ----------
  for (const [tableId, table] of Object.entries(story.tables ?? {})) {
    if (!table || !Number.isInteger(table.die) || table.die < 2) {
      add(`骰表 ${tableId} 的面数无效`);
      continue;
    }
    if (!Array.isArray(table.rows)) {
      add(`骰表 ${tableId} 缺少 rows`);
      continue;
    }
    for (const error of validateTable(table.rows, table.die)) {
      add(`骰表 ${tableId}：${error}`);
    }
    for (const row of table.rows) {
      if (!row || typeof row.ref !== 'string') {
        add(`骰表 ${tableId} 存在没有引用的行`);
      } else if (!steps[row.ref]) {
        add(`骰表 ${tableId} 的 ${row.ref} 没有对应流程步骤`);
      }
      if (!row || !Array.isArray(row.cells) || row.cells.length === 0) {
        add(`骰表 ${tableId} 存在没有显示内容的行`);
      }
    }
  }

  // ---------- 流程图 ----------
  for (const [stepId, step] of Object.entries(steps)) {
    if (!step || typeof step !== 'object') {
      add(`流程步骤 ${stepId} 无效`);
      continue;
    }
    if (step.kind === 'scene') {
      if (!step.next || !steps[step.next]) add(`场景 ${stepId} 的下一节点不存在：${step.next}`);
      if (!Array.isArray(step.items) || step.items.length === 0) {
        add(`场景 ${stepId} 没有任何内容`);
        continue;
      }
      for (const item of step.items) {
        if (item.node) {
          if (!story.nodes?.[item.node]) add(`场景 ${stepId} 引用了不存在的节点：${item.node}`);
        } else if (item.lookup) {
          if (!story.lookups?.[item.lookup]) add(`场景 ${stepId} 引用了不存在的条件表：${item.lookup}`);
        } else {
          add(`场景 ${stepId} 存在无法识别的条目`);
        }
      }
    } else if (step.kind === 'roll') {
      if (!V03_ROLL_SIDES[step.rollKey]) add(`骰子步骤 ${stepId} 的 rollKey 无效：${step.rollKey}`);
      const table = story.tables?.[step.table];
      if (!table) {
        add(`骰子步骤 ${stepId} 的骰表不存在：${step.table}`);
      } else {
        const expected = V03_ROLL_SIDES[step.rollKey];
        if (expected && table.die !== expected) {
          add(`骰子步骤 ${stepId} 需要 1D${expected}，骰表 ${step.table} 是 1D${table.die}`);
        }
        for (const row of table.rows ?? []) {
          if (!steps[row.ref]) add(`骰表 ${step.table} 的结果 ${row.ref} 没有对应步骤`);
        }
      }
    } else if (step.kind === 'choice') {
      const choice = story.choices?.[step.choiceId];
      if (!choice) {
        add(`选择步骤 ${stepId} 缺少选项定义：${step.choiceId}`);
        continue;
      }
      for (const option of choice.options ?? []) {
        if (!choice.next?.[option.id]) add(`选择 ${step.choiceId} 的选项 ${option.id} 没有下一节点`);
        else if (!steps[choice.next[option.id]]) {
          add(`选择 ${step.choiceId} 的下一节点不存在：${choice.next[option.id]}`);
        }
      }
      for (const [optionId, nextStep] of Object.entries(choice.next ?? {})) {
        if (!choice.options?.some((option) => option.id === optionId)) {
          add(`选择 ${step.choiceId} 的 next 多余选项：${optionId}`);
        }
        if (!steps[nextStep]) add(`选择 ${step.choiceId} 的下一节点不存在：${nextStep}`);
      }
    } else if (step.kind === 'end') {
      // 结束步骤没有额外字段。
    } else {
      add(`流程步骤 ${stepId} 类型未知：${step.kind}`);
    }
  }

  // ---------- 结局与素材 ----------
  for (const endingId of ['FA1', 'FA2', 'FA3', 'FA4', 'FB1', 'FB2', 'FB3', 'FB4']) {
    const ending = story.endings?.[endingId];
    if (!ending) {
      add(`缺少结局 ${endingId}`);
      continue;
    }
    if (!PROOFS.has(ending.proof)) add(`结局 ${endingId} 的证明状态无效：${ending.proof}`);
    if (!Array.isArray(ending.facts) || ending.facts.length === 0) {
      add(`结局 ${endingId} 缺少结束事实`);
    }
    if (!steps[endingId]) add(`结局 ${endingId} 没有对应流程步骤`);
    if (ending.insert && ending.insert !== 'call' && ending.insert !== 'residue') {
      add(`结局 ${endingId} 的插入类型无效：${ending.insert}`);
    }
  }
  if (story.endings?.FA1?.insert) add('FA1 不应插入素材来电或残留');
  if (story.endings?.FA2?.insert !== 'call') add('FA2 应插入素材来电');
  if (story.endings?.FA3?.insert !== 'residue') add('FA3 应插入素材残留');
  if (story.endings?.FA4?.insert !== 'call') add('FA4 应插入素材来电');
  for (const endingId of ['FB1', 'FB2', 'FB3', 'FB4']) {
    if (story.endings?.[endingId]?.insert) add(`${endingId} 不应插入 F-A 条件素材`);
  }

  for (const materialId of MATERIAL_IDS) {
    const material = story.materials?.[materialId];
    if (!material) {
      add(`缺少素材 ${materialId}`);
      continue;
    }
    if (story.nodes?.[material.nodeId]?.material !== materialId) {
      add(`素材 ${materialId} 与获取节点不一致`);
    }
    if (!material.fact || typeof material.fact !== 'string') add(`素材 ${materialId} 缺少获得事实`);
  }
  for (const lookupName of [
    'materialEntry',
    'materialBroadcast',
    'materialRetention',
    'materialCall',
    'materialResidue',
  ]) {
    for (const materialId of MATERIAL_IDS) {
      if (!story.lookups?.[lookupName]?.[materialId]) add(`条件表 ${lookupName} 缺少 ${materialId}`);
    }
  }
  for (const boss of BOSSES) {
    if (!story.lookups?.bossEntry?.[boss]) add(`负责人入场表缺少 ${boss}`);
    if (!story.lookups?.bossClosing?.[boss]) add(`负责人末场表缺少 ${boss}`);
  }
  for (const mood of MOODS) {
    for (const group of ['valid', 'invalid']) {
      if (!story.lookups?.moodClosing?.[`${mood}|${group}`]) {
        add(`情绪末场表缺少 ${mood}|${group}`);
      }
    }
  }

  // ---------- 可达性 ----------
  if (story.flow?.start && steps[story.flow.start]) {
    const reachable = new Set();
    const queue = [story.flow.start];
    while (queue.length > 0) {
      const stepId = queue.shift();
      if (!stepId || reachable.has(stepId)) continue;
      reachable.add(stepId);
      const step = steps[stepId];
      if (!step) continue;
      if (step.kind === 'scene') {
        queue.push(step.next);
      } else if (step.kind === 'roll') {
        for (const row of story.tables?.[step.table]?.rows ?? []) queue.push(row.ref);
      } else if (step.kind === 'choice') {
        for (const nextStep of Object.values(story.choices?.[step.choiceId]?.next ?? {})) {
          queue.push(nextStep);
        }
      }
    }
    for (const stepId of Object.keys(steps)) {
      if (!reachable.has(stepId)) add(`流程步骤不可达：${stepId}`);
    }
  }

  return problems;
}
