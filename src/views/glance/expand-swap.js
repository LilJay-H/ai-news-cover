// 简约版桌面原地铺开与双向连续互换：
//   精选铺开（.g-feat）、热点铺开（.g-hot + .g-fmini）以及两者之间的弹簧连续互换（startSwap）。
// 动画几何统一由 designRect 动态测量 DOM 实际位置，不在 JS 中硬编码像素坐标。
import { featured, hot } from '../../domain/feeds.js';
import { selectFeatured, renderHeatBars, deltaTag, HOUR } from '../../domain/view-model.js';
import { ago, catLabel, catColor, CAT_ORDER, hhmm, pad2, titleWithHighlights } from '../../domain/format.js';
import { BOARD } from '../../host/opener.js';
import { h, clear, onTap } from '../../core/dom.js';
import { designRect, createSpringValue } from '../../core/motion.js';
import { tickMini, captureTimeFlight, timeFly, timeReset } from './mini-clock.js';
import { openDetail } from '../stage/open.js';

const stage = document.getElementById('stage');
export const FEAT_MAX = 11; // 铺开后：1 条头条 + 10 条
const FEAT_MINI = 5; // 热点铺开时，精选缩到右侧显示的条数

const ICON = {
  collapse: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>',
  expand: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>',
};

function iconBtn(cls, label, svg, fn) {
  const b = h('button', { class: cls, 'aria-label': label, onclick: fn });
  b.innerHTML = svg;
  return b;
}

const rectOf = (el) => designRect(el, stage);
const ruleNodes = () => [h('div', { class: 'rule' }), h('div', { class: 'tick' })];
const updatedAt = (state) => (state.contentAt ? hhmm(state.contentAt) + ' 更新' : '');
const late = (p, a, b) => Math.max(0, Math.min(1, (p - a) / (b - a)));
const ease3 = (u) => 1 - Math.pow(1 - u, 3);

function stagger(root, sel, base = 90, gap = 40) {
  root.querySelectorAll(sel).forEach((el, i) => {
    el.classList.add('g-in');
    el.style.setProperty('--d', base + i * gap + 'ms');
  });
}

function lab(it, withNew) {
  const el = h('span', { class: 'lab' }, h('span', { class: 'dot', style: 'background:' + catColor(it.category) }), catLabel(it.category) + ' · ' + ago(it.publishedAt));
  if (withNew && Date.now() - it.publishedAt < HOUR) el.append(h('span', { class: 'new' }, h('i'), 'NEW'));
  return el;
}

function rise(el, u, dy, rm) {
  if (!el) return;
  if (u >= 0.999) {
    el.style.opacity = '';
    el.style.transform = '';
    return;
  }
  el.style.opacity = String(Math.max(0, u));
  el.style.transform = rm ? '' : `translateY(${(1 - u) * dy}px)`;
}

function moveFrom(el, from, to, p, rm) {
  if (rm || Math.abs(p - 1) < 0.0005) return void (el.style.transform = '');
  el.style.transform = `translate(${(from.x - to.x) * (1 - p)}px, ${(from.y - to.y) * (1 - p)}px)`;
}

function ruleFrom(el, from, to, p, rm) {
  if (rm || Math.abs(p - 1) < 0.0005) return void (el.style.transform = '');
  el.style.transformOrigin = '0 0';
  el.style.transform = `translate(${(from.x - to.x) * (1 - p)}px, 0) scaleX(${from.w / to.w + (1 - from.w / to.w) * p})`;
}

function sourceRects(sel) {
  const m = new Map();
  stage.querySelectorAll(sel).forEach((el) => m.set(String(el.dataset.id), rectOf(el)));
  return m;
}

function measureRule(sel) {
  const e = stage.querySelector(sel);
  return e ? rectOf(e) : { x: 0, y: 0, w: 1, h: 1 };
}

// 点外部收回的接球层
const catcher = h('div', { id: 'g-catch' });
stage.prepend(catcher);

let mode = ''; // '' | 'feat' | 'hot'
let fx = null;
let hx = null;
let sw = null;
let closingNow = null;
let closingObj = null;

function setMode(m) {
  mode = m;
  stage.dataset.g = m;
  catcher.classList.toggle('on', !!m);
}

function finishClosing() {
  if (closingNow) closingNow();
}

export const getExpandMode = () => mode;
export const getExpandedFeaturedItems = () => (mode === 'feat' && fx && fx.shown.length ? fx.shown : null);

// ---- 精选铺开 ----
function buildFeat() {
  const o = { cat: '', shown: [], scroll: null, el: null, firstPaint: true };
  const chips = h('div', { class: 'gf-chips' });
  const heat = h('div', { class: 'gf-heat' });
  const cnt = h('span', { class: 'gf-24' }, '近 24 小时');
  const scroll = h('div', { class: 'g-scroll' });
  const upd = h('span', { class: 'gf-upd' });
  o.chips = chips;
  o.heat = heat;
  o.scroll = scroll;
  o.upd = upd;
  o.el = h(
    'section',
    { class: 'g-feat', 'aria-label': '精选（展开）' },
    ...ruleNodes(),
    h('div', { class: 'gf-head' }, h('div', { class: 'gf-l' }, h('span', { class: 'gf-t serif' }, '精选'), chips), h('div', { class: 'gf-r' }, heat, cnt, iconBtn('g-btn', '收起精选', ICON.collapse, () => collapse()))),
    h('div', { class: 'g-scroll-w g-fit' }, scroll),
    h('div', { class: 'gf-foot' }, h('button', { class: 'more', 'data-href': BOARD.featured }, '查看近 7 天全部 →'), upd)
  );
  return o;
}

function renderFeat(animate) {
  const state = featured.state;
  if (!fx || !state.data) return;
  const all = state.data.list;
  const { pool } = selectFeatured(all);
  const cats = CAT_ORDER.filter((c) => pool.some((it) => it.category === c));
  if (fx.cat && !cats.includes(fx.cat)) fx.cat = '';
  fx.shown = (fx.cat ? pool.filter((it) => it.category === fx.cat) : pool).slice(0, FEAT_MAX);

  clear(fx.chips);
  const chip = (id, content, cls) => h('button', { class: 'gf-chip' + (fx.cat === id ? ' on' : '') + (cls || ''), onclick: () => ((fx.cat = id), renderFeat(true)) }, content);
  fx.chips.append(chip('', ['全部 ', h('i', null, String(pool.length))]));
  for (const c of cats) fx.chips.append(chip(c, [h('span', { class: 'dot', style: 'background:' + catColor(c) }), catLabel(c)]));
  renderHeatBars(fx.heat, all);
  fx.upd.textContent = updatedAt(state);

  clear(fx.scroll);
  const [top, ...rest] = fx.shown;
  if (top) {
    const tt = h('h2', { class: 'serif' }, ...titleWithHighlights(top.title));
    fx.scroll.append(
      h(
        'button',
        { class: 'gf-hero', 'data-id': top.id, onclick: (e) => openDetail('featured', top.id, e.currentTarget) },
        h('span', { class: 'gf-no fr' }, '01'),
        h('span', { class: 'gf-mid' }, h('span', { class: 'lab hl-lab' }, h('span', { class: 'dot', style: 'background:' + catColor(top.category) }), [catLabel(top.category), top.source, ago(top.publishedAt)].filter(Boolean).join(' · ')), tt),
        h('span', { class: 'gf-side' }, top.summary ? h('span', { class: 'gf-sum clamp3' }, top.summary) : null)
      )
    );
  }
  const grid = h('div', { class: 'gf-grid' });
  rest.forEach((it, i) => {
    grid.append(
      h(
        'button',
        { class: 'gf-row', 'data-id': it.id, onclick: (e) => openDetail('featured', it.id, e.currentTarget) },
        h('span', { class: 'n fr' }, pad2(i + 2)),
        h('span', { class: 'b' }, lab(it, true), h('span', { class: 'tt serif clamp1', title: it.title }, it.title), it.summary ? h('span', { class: 'sm clamp1' }, it.summary) : null),
        h('span', { class: 'arr', 'aria-hidden': 'true' }, '→')
      )
    );
  });
  fx.scroll.append(grid);
  if (!fx.shown.length) fx.scroll.append(h('p', { class: 'g-empty' }, '这一类近期没有新闻。'));
  if (animate) stagger(fx.scroll, '.gf-hero, .gf-row', fx.firstPaint ? 380 : 0, 30);
  fx.firstPaint = false;
}

function featApply(o, p, rm) {
  if (o.closing && !o.revealed && p < 0.3) {
    o.revealed = true;
    stage.dataset.g = mode;
  }
  const el = o.el;
  const settled = rm || Math.abs(p - 1) < 0.0005;
  ruleFrom(el.querySelector('.rule'), o.srcRule, o.dstRule, p, rm);
  el.querySelector('.tick').style.transform = settled ? '' : `translateX(${(o.srcRule.x - o.dstRule.x) * (1 - p)}px)`;
  const head = el.querySelector('.gf-head');
  rise(head.querySelector('.gf-t'), late(p, 0.3, 0.65), 10, rm);
  rise(head.querySelector('.gf-r'), late(p, 0.34, 0.7), 10, rm);
  rise(o.chips, late(p, 0.62, 0.95), 8, rm);
  rise(el.querySelector('.gf-foot'), late(p, 0.4, 0.75), 8, rm);
  rise(o.scroll.parentElement, late(p, 0.3, 0.6), 0, rm);
  timeFly(p, rm);
  if (!o.moved) return;
  o.moved.forEach((m, i) => {
    if (m.from) {
      moveFrom(m.el, m.from, m.to, p, rm);
      m.el.style.opacity = p >= 0.999 ? '' : String(Math.min(1, p * 8));
      m.extra.forEach((x) => rise(x, late(p, 0.55, 0.9), 0, rm));
    } else {
      rise(m.el, ease3(late(p, 0.3 + i * 0.012, 0.75 + i * 0.012)), 14, rm);
    }
  });
}

function makeFeat(p0) {
  const src = sourceRects('nc-featured .items [data-id]');
  const srcRule = measureRule('nc-featured .rule');
  const o = buildFeat();
  o.kind = 'feat';
  o.srcRule = srcRule;
  fx = o;
  stage.append(o.el);
  o.dstRule = rectOf(o.el.querySelector('.rule'));
  let first = true;
  o.unsub = featured.subscribe(() => {
    renderFeat(false);
    if (!first) o.moved = null;
    first = false;
  });
  o.moved = [];
  o.el.querySelectorAll('[data-id]').forEach((el) => {
    const from = src.get(String(el.dataset.id));
    const extra = [...el.querySelectorAll('.sm, .arr, .gf-side, .gf-no')];
    o.moved.push({ el, from: from || null, to: from ? rectOf(el) : null, extra: from ? extra : [] });
  });
  o.sp = createSpringValue(p0, (p, rm) => featApply(o, p, rm));
  o.sp.set(p0);
  return o;
}

export function openFeat() {
  if (!featured.state.data) return;
  if (sw) return void (sw.target !== 'feat' && startSwap('feat'));
  if (mode === 'feat') return;
  if (mode === 'hot') return startSwap('feat');
  if (closingObj && closingObj.kind === 'feat') {
    const o = closingObj;
    closingObj = closingNow = null;
    fx = o;
    o.closing = false;
    setMode('feat');
    stage.classList.add('g-mini-on');
    o.el.classList.remove('g-leaving');
    o.el.classList.add('g-anim');
    o.sp.to(1, 'big', () => o.el.classList.remove('g-anim'));
    return;
  }
  finishClosing();
  captureTimeFlight();
  stage.classList.add('booted');
  setMode('feat');
  stage.classList.add('g-mini-on');
  tickMini();
  const o = makeFeat(0);
  o.el.classList.add('g-anim');
  o.sp.to(1, 'big', () => o.el.classList.remove('g-anim'));
}

function closeFeat(instant) {
  const o = fx;
  if (!o) return;
  fx = null;
  o.unsub && o.unsub();
  setMode('');
  stage.classList.remove('g-mini-on');
  const done = () => {
    o.sp.stop();
    closingNow = closingObj = null;
    o.el.remove();
    timeReset();
    stage.dataset.g = mode;
  };
  if (instant) return done();
  o.closing = true;
  o.revealed = false;
  stage.dataset.g = 'feat';
  o.el.classList.add('g-leaving', 'g-anim');
  closingObj = o;
  closingNow = done;
  o.sp.to(0, 'back', done);
}

// ---- 热点铺开 ----
function buildHot() {
  const list = h('div', { class: 'gh-list' });
  const upd = h('span', { class: 'gh-upd' });
  const hotEl = h(
    'section',
    { class: 'g-hot', 'aria-label': '热点（铺开）' },
    ...ruleNodes(),
    h('div', { class: 'gh-head' }, h('div', { class: 'gh-l' }, h('span', { class: 'gh-t serif' }, '热点'), h('span', { class: 'gh-top' }, 'TOP 10'), upd), iconBtn('g-btn', '收起热点', ICON.collapse, () => collapse())),
    list,
    h('button', { class: 'more', 'data-href': BOARD.hot }, '在 AIHOT 查看完整热榜 →')
  );
  const miniList = h('div', { class: 'gm-list' });
  const miniEl = h(
    'section',
    { class: 'g-fmini', 'aria-label': '精选（收起）' },
    ...ruleNodes(),
    h('div', { class: 'gx-head' }, h('span', { class: 'gx-t serif' }, '精选'), iconBtn('g-btn s', '放大精选', ICON.expand, () => openFeat())),
    miniList,
    h('button', { class: 'more', 'data-href': BOARD.featured }, '查看全部 →')
  );
  return { hotEl, miniEl, list, upd, miniList };
}

const srcLine = (it) => [it.sourceCount ? it.sourceCount + ' 个来源' : '', it.sourceNames && it.sourceNames.length ? it.sourceNames.slice(0, 3).join('、') : '', it.latestAt ? ago(it.latestAt) : ''].filter(Boolean).join(' · ');

function renderHot() {
  if (!hx) return;
  const hs = hot.state;
  if (hs.data) {
    hx.upd.textContent = updatedAt(hs);
    clear(hx.list);
    const items = hs.data.items.slice(0, 10);
    const top = Math.max(1, items[0] ? items[0].signalCount : 1);
    items.forEach((it, i) => {
      const ratio = it.signalCount ? it.signalCount / top : 1 - i * 0.075;
      const w = Math.max(0.12, Math.min(1, ratio)) * 100;
      hx.list.append(
        h(
          'button',
          { class: 'gh-row' + (i > 2 ? ' lo' : ''), 'data-id': it.id, style: '--w:' + w.toFixed(1) + '%', onclick: (e) => openDetail('hot', it.id, e.currentTarget) },
          h('i', { class: 'gh-bar' }),
          h('i', { class: 'gh-line' }),
          h('span', { class: 'rk fr' }, String(i + 1)),
          h('span', { class: 'gh-mid' }, h('span', { class: 'tt serif', title: it.title }, it.title), h('span', { class: 'gh-sub' }, srcLine(it))),
          deltaTag(it.delta)
        )
      );
    });
  }
  const fs = featured.state;
  if (fs.data) {
    clear(hx.miniList);
    const { items } = selectFeatured(fs.data.list, { limit: FEAT_MINI });
    items.forEach((it, i) => {
      hx.miniList.append(
        h(
          'button',
          { class: 'gm-row' + (i === 0 ? ' top' : ''), 'data-id': it.id, onclick: (e) => openDetail('featured', it.id, e.currentTarget) },
          h('span', { class: 'lab' }, h('span', { class: 'dot', style: 'background:' + catColor(it.category) }), catLabel(it.category) + ' · ' + ago(it.publishedAt)),
          h('span', { class: 'tt serif clamp2', title: it.title }, it.title)
        )
      );
    });
  }
}

function hotApply(o, p, rm) {
  if (o.closing && !o.revealed && p < 0.3) {
    o.revealed = true;
    stage.dataset.g = mode;
  }
  const hotEl = o.hotEl;
  const miniEl = o.miniEl;
  const settled = rm || Math.abs(p - 1) < 0.0005;
  ruleFrom(hotEl.querySelector('.rule'), o.srcHotRule, o.dstHotRule, p, rm);
  hotEl.querySelector('.tick').style.transform = settled ? '' : `translateX(${(o.srcHotRule.x - o.dstHotRule.x) * (1 - p)}px)`;
  ruleFrom(miniEl.querySelector('.rule'), o.srcFeatRule, o.dstMiniRule, p, rm);
  miniEl.querySelector('.tick').style.transform = settled ? '' : `translateX(${(o.srcFeatRule.x - o.dstMiniRule.x) * (1 - p)}px)`;
  const head = hotEl.querySelector('.gh-head');
  rise(head.querySelector('.gh-l'), late(p, 0.3, 0.65), 8, rm);
  rise(head.querySelector('.g-btn'), late(p, 0.34, 0.7), 8, rm);
  rise(hotEl.querySelector('.more'), late(p, 0.55, 0.9), 8, rm);
  rise(miniEl.querySelector('.gx-head'), late(p, 0.3, 0.65), 8, rm);
  rise(miniEl.querySelector('.more'), late(p, 0.45, 0.8), 8, rm);
  timeFly(p, rm);
  if (!o.rows) return;
  o.rows.forEach((m, i) => {
    if (m.from) {
      moveFrom(m.el, m.from, m.to, p, rm);
      m.el.style.opacity = p >= 0.999 ? '' : String(Math.min(1, p * 8));
      if (m.rk) m.rk.style.transform = rm || p >= 0.999 ? '' : `scale(${0.65 + 0.35 * Math.min(p, 1)})`;
      m.hide.forEach((x) => rise(x, late(p, 0.5, 0.85), 0, rm));
    } else {
      rise(m.el, ease3(late(p, 0.3 + (i - 5) * 0.05, 0.62 + (i - 5) * 0.05)), 14, rm);
    }
    const u = ease3(late(p, 0.62 + i * 0.015, Math.min(0.99, 0.98 + i * 0.01)));
    m.bars.forEach((b) => {
      b.style.transform = u >= 0.999 ? '' : `scaleX(${u})`;
      b.style.opacity = u >= 0.999 ? '' : String(Math.min(1, u * 4));
    });
  });
  o.mini.forEach((m) => {
    if (m.from) {
      moveFrom(m.el, m.from, m.to, p, rm);
      m.el.style.opacity = p >= 0.999 ? '' : String(Math.min(1, p * 8));
    } else rise(m.el, late(p, 0.4, 0.8), 8, rm);
  });
}

function makeHot(p0) {
  const srcHot = sourceRects('nc-hot .hot-list [data-id]');
  const srcFeat = sourceRects('nc-featured .items [data-id]');
  const srcHotRule = measureRule('nc-hot .rule');
  const srcFeatRule = measureRule('nc-featured .rule');
  const o = buildHot();
  o.kind = 'hot';
  o.srcHotRule = srcHotRule;
  o.srcFeatRule = srcFeatRule;
  hx = o;
  stage.append(o.hotEl, o.miniEl);
  o.dstHotRule = rectOf(o.hotEl.querySelector('.rule'));
  o.dstMiniRule = rectOf(o.miniEl.querySelector('.rule'));
  renderHot();
  o.unsubs = [hot.subscribe(renderHot), featured.subscribe(renderHot)];
  o.rows = [...o.list.children].map((el) => {
    const from = srcHot.get(String(el.dataset.id)) || null;
    return { el, from, to: from ? rectOf(el) : null, rk: el.querySelector('.rk'), hide: from ? [...el.querySelectorAll('.gh-sub')] : [], bars: [...el.querySelectorAll('.gh-bar, .gh-line')] };
  });
  o.mini = [...o.miniList.children].map((el) => {
    const from = srcFeat.get(String(el.dataset.id)) || null;
    return { el, from, to: from ? rectOf(el) : null };
  });
  o.sp = createSpringValue(p0, (p, rm) => hotApply(o, p, rm));
  o.sp.set(p0);
  return o;
}

export function openHot() {
  if (!hot.state.data) return;
  if (sw) return void (sw.target !== 'hot' && startSwap('hot'));
  if (mode === 'hot') return;
  if (mode === 'feat') return startSwap('hot');
  if (closingObj && closingObj.kind === 'hot') {
    const o = closingObj;
    closingObj = closingNow = null;
    hx = o;
    o.closing = false;
    setMode('hot');
    stage.classList.add('g-mini-on');
    o.hotEl.classList.add('g-anim');
    o.miniEl.classList.add('g-anim');
    o.sp.to(1, 'big', () => (o.hotEl.classList.remove('g-anim'), o.miniEl.classList.remove('g-anim')));
    return;
  }
  finishClosing();
  captureTimeFlight();
  stage.classList.add('booted');
  setMode('hot');
  stage.classList.add('g-mini-on');
  tickMini();
  const o = makeHot(0);
  o.hotEl.classList.add('g-anim');
  o.miniEl.classList.add('g-anim');
  o.sp.to(1, 'big', () => (o.hotEl.classList.remove('g-anim'), o.miniEl.classList.remove('g-anim')));
}

function closeHot(instant) {
  const o = hx;
  if (!o) return;
  hx = null;
  o.unsubs.forEach((u) => u());
  setMode('');
  stage.classList.remove('g-mini-on');
  const done = () => {
    o.sp.stop();
    closingNow = closingObj = null;
    o.hotEl.remove();
    o.miniEl.remove();
    timeReset();
    stage.dataset.g = mode;
  };
  if (instant) return done();
  o.closing = true;
  o.revealed = false;
  stage.dataset.g = 'hot';
  o.hotEl.classList.add('g-anim');
  o.miniEl.classList.add('g-anim');
  closingObj = o;
  closingNow = done;
  o.sp.to(0, 'back', done);
}

// ---- 精选铺开 ⇄ 热点铺开：连续互换 ----
function startSwap(target) {
  if (sw) {
    if (sw.target === target) return;
    sw.target = target;
    setMode(target);
    stage.dataset.g = 'swap';
    sw.sp.to(target === 'hot' ? 1 : 0, 'big', endSwap);
    return;
  }
  const from = target === 'hot' ? 'feat' : 'hot';
  const cur = from === 'feat' ? fx : hx;
  if (!cur) return;
  finishClosing();
  if (cur.sp.running) cur.sp.set(1);
  setMode(target);
  stage.dataset.g = 'swap';
  stage.classList.add('g-swapping');
  if (target === 'hot') makeHot(1);
  else makeFeat(1);
  const fo = fx;
  const ho = hx;
  const hotCol = stage.querySelector('nc-hot');
  const idMap = (els) => new Map([...els].map((e) => [String(e.dataset.id), e]));
  const s = { target, fo, ho, hotCol, touched: new Set(), pairs: [], featOnly: [], miniOnly: [], hotOnly: [], colOnly: [], hotRows: [] };

  const miniBy = idMap(ho.miniList.children);
  fo.el.querySelectorAll('[data-id]').forEach((a) => {
    const b = miniBy.get(String(a.dataset.id));
    if (!b) return void s.featOnly.push(a);
    miniBy.delete(String(a.dataset.id));
    s.pairs.push({ kind: 'feat', hero: a.classList.contains('gf-hero'), a, b, A: rectOf(a), B: rectOf(b), subs: [...a.querySelectorAll('.sm, .arr, .n, .gf-side, .gf-no')] });
  });
  s.miniOnly = [...miniBy.values()];

  const hotBy = idMap(ho.list.children);
  [...stage.querySelectorAll('nc-hot .hot-list [data-id]')].forEach((a) => {
    const b = hotBy.get(String(a.dataset.id));
    if (!b) return void s.colOnly.push(a);
    hotBy.delete(String(a.dataset.id));
    s.pairs.push({ kind: 'hot', a, b, A: rectOf(a), B: rectOf(b) });
  });
  s.hotOnly = [...hotBy.values()];
  s.hotRows = [...ho.list.children];
  sw = s;
  [fo.el, ho.hotEl, ho.miniEl, hotCol].forEach((e) => e && e.classList.add('g-anim'));
  const p0 = target === 'hot' ? 0 : 1;
  s.sp = createSpringValue(p0, swapApply);
  s.sp.set(p0);
  s.sp.to(target === 'hot' ? 1 : 0, 'big', endSwap);
}

function swapApply(P, rm) {
  const p = P;
  const s = sw;
  if (!s) return;
  const { fo, ho, hotCol } = s;
  const setO = (el, v) => {
    if (!el) return;
    s.touched.add(el);
    el.style.opacity = v >= 0.999 ? '' : String(Math.max(0, v));
  };
  const setT = (el, v) => {
    if (!el) return;
    s.touched.add(el);
    el.style.transform = v;
  };
  const rise2 = (el, u, dy) => {
    setO(el, u);
    setT(el, rm || u >= 0.999 ? '' : `translateY(${(1 - u) * dy}px)`);
  };
  const L = (a, b) => late(p, a, b);
  const fe = fo.el;
  const he = ho.hotEl;
  const me = ho.miniEl;

  rise2(fe.querySelector('.gf-t'), 1 - L(0, 0.3), -8);
  setO(fo.chips, 1 - L(0, 0.25));
  setO(fe.querySelector('.gf-r'), 1 - L(0, 0.25));
  setO(fe.querySelector('.gf-foot'), 1 - L(0, 0.25));
  rise2(he.querySelector('.gh-l'), L(0.3, 0.65), 8);
  setO(he.querySelector('.gh-head .g-btn'), L(0.2, 0.5));
  setO(he.querySelector(':scope > .more'), L(0.55, 0.9));
  rise2(hotCol.querySelector('.head .t'), 1 - L(0, 0.3), -8);
  setO(hotCol.querySelector('.head-r'), 1 - L(0, 0.25));
  setO(hotCol.querySelector('.more'), 1 - L(0, 0.25));
  rise2(me.querySelector('.gx-t'), L(0.3, 0.65), 8);
  setO(me.querySelector('.gx-head .g-btn'), L(0.2, 0.5));
  setO(me.querySelector('.more'), L(0.45, 0.8));

  s.pairs.forEach((m, idx) => {
    const lp = late(P, Math.min(idx, 8) * 0.03, 1);
    const cf = (v) => Math.min(1, v * 5);
    const Lp = (a, b) => late(lp, a, b);
    const dx = m.B.x - m.A.x;
    const dy = m.B.y - m.A.y;
    const bt = rm ? '' : `translate(${-dx * (1 - lp)}px, ${-dy * (1 - lp)}px)`;
    const at = rm ? '' : `translate(${dx * lp}px, ${dy * lp}px)`;
    if (m.kind === 'hot') {
      setT(m.a, at);
      setO(m.a, 1 - cf(lp));
      setT(m.b, bt);
      setO(m.b, cf(lp));
    } else if (m.hero) {
      m.a.style.transformOrigin = '0 0';
      setT(m.a, rm ? '' : `${at} scale(${1 + (m.B.w / m.A.w - 1) * lp}, ${1 + (m.B.h / m.A.h - 1) * lp})`);
      setO(m.a, 1 - Lp(0.05, 0.5));
      m.subs.forEach((x) => setO(x, 1 - Lp(0, 0.2)));
      setT(m.b, bt);
      setO(m.b, Lp(0.2, 0.5));
    } else {
      setT(m.a, at);
      setO(m.a, 1 - Lp(0.08, 0.3));
      m.subs.forEach((x) => setO(x, 1 - Lp(0, 0.14)));
      setT(m.b, bt);
      setO(m.b, Lp(0.08, 0.3));
    }
  });
  s.featOnly.forEach((a) => {
    setO(a, 1 - L(0, 0.3));
    setT(a, rm ? '' : `translateY(${14 * L(0, 0.5)}px)`);
  });
  s.colOnly.forEach((a) => setO(a, 1 - L(0, 0.3)));
  s.miniOnly.forEach((a) => rise2(a, L(0.4, 0.8), 8));
  s.hotRows.forEach((el, i) => {
    const paired = !s.hotOnly.includes(el);
    if (!paired) rise2(el, ease3(L(0.3 + (i - 5) * 0.05, 0.62 + (i - 5) * 0.05)), 14);
    if (paired) {
      setT(el.querySelector('.rk'), rm || p >= 0.999 ? '' : `scale(${0.65 + 0.35 * Math.min(p, 1)})`);
      el.querySelectorAll('.gh-sub').forEach((x) => setO(x, L(0.5, 0.85)));
    }
    const u = ease3(L(0.62 + i * 0.015, Math.min(0.99, 0.98 + i * 0.01)));
    el.querySelectorAll('.gh-bar, .gh-line').forEach((b) => {
      setT(b, u >= 0.999 ? '' : `scaleX(${u})`);
      setO(b, Math.min(1, u * 4));
    });
  });
}

function endSwap(instant = false) {
  const s = sw;
  if (!s) return;
  if (instant === true) s.sp.set(s.target === 'hot' ? 1 : 0);
  sw = null;
  s.sp.stop();
  s.touched.forEach((el) => {
    el.style.opacity = '';
    el.style.transform = '';
  });
  s.pairs.forEach((m) => m.hero && (m.a.style.transformOrigin = ''));
  if (s.target === 'hot') {
    const o = fx;
    fx = null;
    o.unsub && o.unsub();
    o.sp.stop();
    o.el.remove();
  } else {
    const o = hx;
    hx = null;
    o.unsubs.forEach((u) => u());
    o.sp.stop();
    o.hotEl.remove();
    o.miniEl.remove();
  }
  const keep = s.target === 'hot' ? hx : fx;
  [keep.el, keep.hotEl, keep.miniEl, s.hotCol].forEach((e) => e && e.classList.remove('g-anim'));
  stage.classList.remove('g-swapping');
  stage.dataset.g = mode;
}

export function collapse(instant = false) {
  if (sw) endSwap(true);
  if (mode === 'feat') closeFeat(instant);
  else if (mode === 'hot') closeHot(instant);
}

/** 供空闲预热同步排一遍两套铺开结构（同一同步任务内立刻还原，不画帧）。 */
export function warmGlanceExpand() {
  openFeat();
  void stage.offsetHeight;
  collapse(true);
  openHot();
  void stage.offsetHeight;
  collapse(true);
}

onTap(catcher, () => collapse());
