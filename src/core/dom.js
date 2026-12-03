// 极小的 DOM 构造器与统一鼠标点按反馈。接口返回的文字一律走 textContent，不拼 HTML。
import { prefersReducedMotion, springFrames, springMs } from './motion.js';

export { prefersReducedMotion };

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const k in props) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'onclick') onTap(el, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// 点按：按下的瞬间就触发，不等松开。
// 原因：壁纸宿主（Lively）转发鼠标时，一个“按下 + 松开”有时只有一半能送到页面，
// 等 click 的话，第一下经常没反应。
// 去重按“一次手势”算，不按元素：这次手势收到过左键 pointerdown，随后的 click 一律吞掉，
// 不管 click 落在谁身上（外链把浏览器弹到前台后，补来的松开可能落在别处，生成一次无关的 click）。
// 只有整个手势完全没收到 pointerdown 的 click 才走兜底（Lively 半截事件）。
// 标记在下一次 pointerdown 时重置，在 click 分发完之后清掉。
let gestureDown = false;
window.addEventListener('pointerdown', (e) => { gestureDown = e.button === 0; }, true);
// 代码里 el.click() 造出来的 click（isTrusted 为假）不算手势的结尾，也不吞
window.addEventListener('click', (e) => { if (e.isTrusted && gestureDown) setTimeout(() => { gestureDown = false; }, 0); }, true);
/** 这次 click 是不是已经在 pointerdown 时处理过的手势（是则应吞掉）。 */
const clickHandled = (e) => e.isTrusted && gestureDown;

export function onTap(el, fn) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    fn(e);
  });
  el.addEventListener('click', (e) => {
    if (clickHandled(e)) return;
    fn(e);
  });
}

/** 事件委托版：root 内所有匹配 selector 的元素。fn(el, event) */
export function onTapDelegate(root, selector, fn) {
  const pick = (e) => (e.target.closest ? e.target.closest(selector) : null);
  root.addEventListener('pointerdown', (e) => {
    const el = pick(e);
    if (!el || e.button !== 0) return;
    fn(el, e);
  });
  root.addEventListener('click', (e) => {
    const el = pick(e);
    if (!el) return;
    if (clickHandled(e)) {
      e.preventDefault();
      return;
    }
    fn(el, e);
  });
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** 受信任的静态 HTML（只用于写死在代码里的外壳，不用于接口数据）。 */
export function staticHTML(el, html) {
  el.innerHTML = html;
}

// ---------- 按下就有回应：所有可点的东西按下缩到 97%，松手弹回（复用 motion.js 的 press 弹簧） ----------
// 用独立的 scale 属性，不和悬停时的 transform 位移冲突。点击本身仍在按下时触发（见 onTap）。
let pressedEl = null;
let pressAnim = null;
const PRESSABLE = 'button, [data-href], .more, .g-link, .p-li, .item, nc-featured .expand, nc-hot .expand';
function pressDown(e) {
  if (e.button !== 0 || prefersReducedMotion()) return;
  const el = e.target.closest ? e.target.closest(PRESSABLE) : null;
  if (!el || el.disabled) return;
  if (document.documentElement.dataset.links === 'off' && el.hasAttribute('data-href') && !el.hasAttribute('data-idx') && !el.hasAttribute('data-id')) return;
  pressRelease();
  pressedEl = el;
  pressAnim = el.animate([{ scale: '1' }, { scale: '0.97' }], { duration: 90, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)', fill: 'forwards' });
}
function pressRelease() {
  const el = pressedEl;
  if (!el) return;
  pressedEl = null;
  const cur = getComputedStyle(el).scale;
  const from = cur && cur !== 'none' ? parseFloat(cur) || 0.97 : 0.97;
  if (pressAnim) pressAnim.cancel();
  const frames = springFrames('press', (p) => ({ scale: String(from + (1 - from) * p) }), { steps: 14 });
  const a = el.animate(frames, { duration: springMs('press'), fill: 'none' });
  a.finished.then(() => {}, () => {});
  pressAnim = null;
}
document.addEventListener('pointerdown', pressDown, true);
document.addEventListener('pointerup', pressRelease, true);
document.addEventListener('pointercancel', pressRelease, true);
window.addEventListener('blur', pressRelease);
