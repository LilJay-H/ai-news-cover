// 简约版铺开时的顶部小时钟与大时间飞行过渡。
import { h } from '../../core/dom.js';
import { designRect } from '../../core/motion.js';
import { pad2, cnDate } from '../../domain/format.js';
import { now as clockNow } from '../masthead/clock-source.js';
import { waterLevel } from '../masthead/water.js';

const stage = document.getElementById('stage');

const mini = h(
  'div',
  { class: 'g-mini' },
  h('div', { class: 'gm-time fr' }, h('span', { class: 'gm-out' }), h('span', { class: 'gm-in', 'aria-hidden': 'true' })),
  h('div', { class: 'gm-r' }, h('span', { class: 'gm-date serif' }), h('div', { class: 'gm-bar' }, h('i', { class: 'gm-track' }, h('b')), h('span', { class: 'gm-pct' })))
);
stage.append(mini);

const mTime = mini.querySelector('.gm-time');
const mOut = mini.querySelector('.gm-out');
const mIn = mini.querySelector('.gm-in');
const mDate = mini.querySelector('.gm-date');
const mFill = mini.querySelector('.gm-track b');
const mPct = mini.querySelector('.gm-pct');

let flight = null; // { tx, ty, s } 由 DOM 实时测量，兼容 Windows 与 Mac 镜像布局

/** 顶部小时钟：和大时钟同一个水位映射（按 64/196 缩小）。每分钟调一次，打开铺开时也调。 */
export function tickMini(d = clockNow()) {
  const text = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  const p = (d.getHours() * 60 + d.getMinutes()) / 1440;
  mOut.textContent = mIn.textContent = text;
  mIn.style.clipPath = `inset(${(waterLevel(p) * 64) / 196}px 0 0 0)`;
  mDate.textContent = cnDate(d);
  mFill.style.width = Math.round(p * 100) + '%';
  mPct.textContent = '今天走过了 ' + Math.round(p * 100) + '%';
}

/** 在大时间变形前记录起止几何差值，不再写死像素偏移。 */
export function captureTimeFlight() {
  const big = stage.querySelector('#center .time');
  if (!big) return;
  const saved = big.style.transform;
  big.style.transform = '';
  const br = designRect(big, stage);
  const mr = designRect(mTime, stage);
  big.style.transform = saved;
  flight = {
    tx: mr.x - br.x,
    ty: mr.y - br.y,
    s: br.h ? mr.h / br.h : 0.3265,
  };
}

/** 大时间飞向顶部小时钟：p 0→1。 */
export function timeFly(p, rm) {
  const time = stage.querySelector('#center .time');
  if (!time) return;
  if (!flight) captureTimeFlight();
  const late = (v, a, b) => Math.max(0, Math.min(1, (v - a) / (b - a)));
  if (rm) {
    time.style.opacity = String(1 - late(p, 0, 1));
    time.style.transform = '';
    return;
  }
  const q = Math.min(p, 1.02);
  const f = flight || { tx: 0, ty: -214, s: 0.3265 };
  time.style.transformOrigin = '0 0';
  time.style.transform = Math.abs(p) < 0.0005 ? '' : `translate(${f.tx * q}px, ${f.ty * q}px) scale(${1 + (f.s - 1) * q})`;
  time.style.opacity = String(1 - late(p, 0.62, 0.9));
}

export function timeReset() {
  const time = stage.querySelector('#center .time');
  if (time) time.style.transform = time.style.opacity = '';
  flight = null;
}

tickMini();
