// 开发诊断用的小记录：只存在内存里，最多留最近 20 条，开发预览条里显示。
// 名言区每次播「换句」淡出淡入动画时记一行原因，方便查「为什么名言闪了一下」。

const swaps = [];

/** where: 'glance' | 'full'；why: '换句' | '劝睡开' | '劝睡关' */
export function logSwap(where, why) {
  const d = new Date();
  const t = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
  swaps.push(t + ' ' + (where === 'full' ? '详细' : '简约') + '·' + why);
  if (swaps.length > 20) swaps.shift();
}

export const recentSwaps = (n = 3) => swaps.slice(-n);
