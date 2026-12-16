import v02 from './v0.2.data.js';
import v03 from './v0.3.data.js';

/**
 * 剧本注册表。后续增加新集时，在这里登记即可；
 * 游戏引擎不依赖具体剧情，只依赖剧本对象的结构。
 */
export const stories = Object.freeze({
  'v0.2': v02,
  'v0.3': v03,
});

export function getStory(id = 'v0.2') {
  const story = stories[id];
  if (!story) throw new Error(`找不到剧本：${id}`);
  return story;
}

export const defaultStory = v02;
export default v02;
