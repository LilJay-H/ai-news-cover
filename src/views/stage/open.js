// 栏目与详情点击分流，兼管全局键盘辅助（Esc / ←→）与遮罩点击 450ms 防误触关闭。
// 简约版（含缩放 < 0.75 的强制简约版）走印纸风，详细版走居中卡片。
import { onTap } from '../../core/dom.js';
import { getMode } from './preset.js';
import * as paper from '../glance/paper-layer.js';
import * as card from '../full/card-panel.js';

const useGlance = () => getMode() === 'glance';
const pick = () => (useGlance() ? paper : card);

export const openDetail = (kind, id, from) => pick().openDetail(kind, id, from);
export const openList = (kind) => pick().openList(kind);
export const openDaily = (date, from) => pick().openDaily(date, from);

/** 切版式或进入暂停时，把两种风格的弹层都收掉。 */
export function closeAll() {
  paper.closeAll();
  card.close();
}

export const isAnyOpen = () => paper.isGlanceOpen() || card.isOpen();

// 刚弹出的 450ms 内不响应背景遮罩点击，避免“按下即弹出”的同一次点按误关弹层
onTap(paper.getGlanceScrim(), () => performance.now() - paper.getLayerOpenedAt() > 450 && paper.closeLayer());
onTap(card.getCardScrim(), () => performance.now() - card.getCardOpenedAt() > 450 && card.close());

// Esc、←→ 只作辅助（Lively 不转发键盘），两套风格统一由这一处分发
document.addEventListener('keydown', (e) => {
  if (useGlance()) paper.handleGlanceKey(e);
  else card.handleCardKey(e);
});
