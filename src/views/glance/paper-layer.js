// 简约版印纸上层弹层：右侧印纸详情（.g-detail）与印纸日报全文（.g-daily）。
// 目标几何位置直接由挂载后的 DOM 元素动态测量（designRect），不写死像素坐标。
import { featured, hot, daily, loadDaily } from '../../domain/feeds.js';
import { selectFeatured, similarFeatured, fetchStoryModel } from '../../domain/view-model.js';
import { ensureDailyDates, adjacentDailyDates } from '../../domain/daily-pager.js';
import { ago, catLabel, hhmm, pad2, mdDot, weekdayOfIso, labelCat, titleWithHighlights } from '../../domain/format.js';
import { h, clear, prefersReducedMotion } from '../../core/dom.js';
import { designRect, boxFrames, riseIn, springMs, springFrames } from '../../core/motion.js';
import { scrollable } from '../../core/scrollable.js';
import { FEAT_MAX, getExpandMode, getExpandedFeaturedItems, openFeat, openHot, collapse } from './expand-swap.js';

const stage = document.getElementById('stage');
const scrim = h('div', { id: 'g-scrim' });
stage.append(scrim);

const CLOSE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';
const rectOf = (el) => designRect(el, stage);
const plateOf = (el, frames, ms, delay = 0) => el.animate(frames, { duration: ms, delay, fill: 'both', pseudoElement: '::before' });

function closeBtn() {
  const b = h('button', { class: 'g-btn', 'aria-label': '关闭', onclick: closeLayer });
  b.innerHTML = CLOSE_SVG;
  return b;
}

let layer = null; // { type: 'detail' | 'daily', el, ... }
let layerOpenedAt = 0;
let token = 0;
let dailyOrigin = null;
let dailyTitle = null;

export const getGlanceScrim = () => scrim;
export const getLayerOpenedAt = () => layerOpenedAt;
export const hasGlanceLayer = () => !!layer;
export const isGlanceOpen = () => !!layer || !!getExpandMode();

function mountLayer(el, scrimClass) {
  layerOpenedAt = performance.now();
  scrim.className = scrimClass;
  stage.append(el);
  requestAnimationFrame(() => scrim.classList.add('open'));
}

function titleOf(fromEl, pick) {
  const t = fromEl && (pick ? fromEl.querySelector(pick) : fromEl.querySelector('.tt, h2, .lead, .t'));
  if (!t) return null;
  return { rect: rectOf(t), size: parseFloat(getComputedStyle(t).fontSize) || 17 };
}

function playLayerOpen(el, from, titleEl, src, spring = 'mid') {
  const reduce = prefersReducedMotion();
  const inTitle = (c) => titleEl && c.contains(titleEl);
  const kids = [...el.children].filter((c) => c !== titleEl && !inTitle(c));
  if (reduce || !from) {
    riseIn([el], { dy: reduce ? 0 : 14 });
    return;
  }
  const to = rectOf(el);
  const ms = springMs(spring);
  plateOf(el, boxFrames(from, to, spring, { o0: 0.2 }), ms);
  if (titleEl && src) {
    const k = src.size / (parseFloat(getComputedStyle(titleEl).fontSize) || 34);
    const dst = rectOf(titleEl);
    titleEl.style.transformOrigin = '0 0';
    titleEl.animate(boxFrames({ x: src.rect.x, y: src.rect.y, w: dst.w * k, h: dst.h * k }, dst, spring), { duration: ms, fill: 'backwards' });
  }
  riseIn(kids, { delay: spring === 'big' ? 300 : 240, gap: 30, dy: 8 });
}

function unmountLayer(target) {
  const l = layer;
  if (!l) return;
  layer = null;
  token++;
  scrim.classList.remove('open');
  const done = () => {
    l.el.remove();
    if (l.lifted) l.lifted.classList.remove('g-lifted');
  };
  if (prefersReducedMotion()) {
    const a = l.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: 'forwards' });
    return void a.finished.then(done, done);
  }
  const to = rectOf(l.el);
  const from = target && target.rect;
  if (!from) {
    const a = l.el.animate(springFrames('back', (p) => ({ transform: `translateY(${14 * p}px) scale(${1 - 0.03 * p})`, opacity: Math.max(0, 1 - p) })), { duration: springMs('back'), fill: 'both' });
    return void a.finished.then(done, done);
  }
  [...l.el.children].forEach((c) => c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: 'forwards' }));
  const bm = springMs('back');
  const a = plateOf(l.el, boxFrames(from, to, 'back', { o0: 0.2, reverse: true }), bm, 50);
  if (target.title && l.titleEl) {
    const t = l.titleEl;
    const dst = rectOf(t);
    const k = target.title.size / (parseFloat(getComputedStyle(t).fontSize) || 34);
    t.style.transformOrigin = '0 0';
    t.animate(boxFrames({ x: target.title.rect.x, y: target.title.rect.y, w: dst.w * k, h: dst.h * k }, dst, 'back', { reverse: true, fadeOut: false }), { duration: bm, delay: 50, fill: 'forwards' });
  }
  a.finished.then(done, done);
}

function liveTarget(id, fallback) {
  const live = [...stage.querySelectorAll(`[data-id="${CSS.escape(String(id))}"]`)].find((e) => getComputedStyle(e).visibility !== 'hidden' || e.classList.contains('g-lifted'));
  if (!live) return { rect: fallback, title: null };
  return { rect: rectOf(live), title: titleOf(live) };
}

export function closeLayer() {
  if (!layer) return;
  if (layer.type === 'detail') {
    const { items, index, origin } = layer;
    unmountLayer(liveTarget(items[index].id, origin));
  } else {
    unmountLayer({ rect: dailyOrigin, title: dailyTitle });
  }
}

export function openList(kind) {
  if (layer) return;
  kind === 'hot' ? openHot() : openFeat();
}

// ---- 印纸详情 ----
function listFor(kind) {
  if (kind === 'hot') return (hot.state.data ? hot.state.data.items : []).slice(0, 10);
  const expanded = getExpandedFeaturedItems();
  if (expanded) return expanded;
  return selectFeatured(featured.state.data ? featured.state.data.list : [], { limit: FEAT_MAX }).items;
}

export function openDetail(kind, id, fromEl) {
  const items = listFor(kind);
  const index = items.findIndex((i) => i.id === id);
  if (index < 0 || layer) return;
  const origin = fromEl ? rectOf(fromEl) : null;
  const src = titleOf(fromEl);
  const el = h('article', { class: 'g-detail', 'aria-label': '新闻详情' });
  layer = { type: 'detail', kind, items, index, origin, el, lifted: fromEl || null };
  mountLayer(el, 'detail');
  renderDetail(false);
  if (fromEl) fromEl.classList.add('g-lifted');
  layer.titleEl = el.querySelector('.gd-title');
  playLayerOpen(el, origin, layer.titleEl, src, 'mid');
}

function stepDetail(d) {
  if (!layer || layer.type !== 'detail') return;
  const i = layer.index + d;
  if (i < 0 || i >= layer.items.length) return;
  layer.index = i;
  renderDetail(true);
}

const pillBtn = (text, enabled, fn) => h('button', { class: 'g-pill', disabled: !enabled, onclick: fn }, text);

function renderDetail(swap) {
  const l = layer;
  const { kind, items, index, el } = l;
  const it = items[index];
  const my = ++token;
  const isHot = kind === 'hot';
  const meta = isHot ? ['热点', '第 ' + it.rank + ' 名', it.sourceCount + ' 个来源', it.participantCount + ' 人参与'].join(' · ') : [catLabel(it.category), it.source, ago(it.publishedAt)].filter(Boolean).join(' · ');
  const body = h('div', { class: 'g-scroll gd-body' });
  const fill = () => {
    clear(el);
    el.append(
      h('div', { class: 'gd-rule1' }),
      h('div', { class: 'gd-rule2' }),
      h('div', { class: 'gd-top' }, h('span', { class: 'gd-meta' }, meta), closeBtn()),
      h('h2', { class: 'gd-title serif' }, it.title),
      scrollable(body),
      h(
        'footer',
        { class: 'gd-foot' },
        h('button', { class: 'g-link', 'data-href': isHot ? it.links.story || it.links.aihot : it.links.aihot }, '在 AIHOT 阅读原文 →'),
        h('span', { class: 'gd-navs' }, pillBtn('← 上一条', index > 0, () => stepDetail(-1)), pillBtn('下一条 →', index < items.length - 1, () => stepDetail(1)))
      )
    );
  };
  if (!isHot) {
    if (it.summary) body.append(h('p', { class: 'gd-sum' }, it.summary));
    if (it.reason) body.append(h('div', { class: 'gd-reason' }, h('b', null, '推荐理由'), '　' + it.reason));
    const peers = similarFeatured(featured.state.data ? featured.state.data.list : [], it, 3);
    if (peers.length) {
      const box = h('div', { class: 'gd-sec' }, h('div', { class: 'gd-h' }, '同类近期'));
      for (const o of peers) box.append(h('button', { class: 'gd-rel', 'data-href': o.links.aihot }, h('span', { class: 'tt serif clamp1' }, o.title), h('span', { class: 'when' }, ago(o.publishedAt))));
      body.append(box);
    }
  } else {
    for (const w of [92, 86, 60]) body.append(h('div', { class: 'skel', style: `height:18px;width:${w}%;margin-bottom:12px` }));
    fetchStoryModel(it)
      .then((s) => my === token && fillStory(body, s))
      .catch(() => my === token && fillStory(body, null));
  }
  if (swap) {
    el.classList.add('swapping');
    setTimeout(() => {
      if (my !== token) return;
      fill();
      l.titleEl = el.querySelector('.gd-title');
      el.classList.remove('swapping');
    }, 120);
  } else fill();
}

function fillStory(body, s) {
  clear(body);
  if (!s) {
    body.append(h('p', { class: 'gd-sum mute' }, '这条热点暂时没有更多综述，可以去 AIHOT 看看。'));
    return;
  }
  for (const para of s.paragraphs) body.append(h('p', { class: 'gd-sum' }, para));
  if (s.reports.length) {
    const tl = h('div', { class: 'gd-tl' });
    for (const r of s.reports) {
      const d = new Date(r.publishedAt);
      tl.append(
        h(
          'button',
          { class: 'gd-tr', 'data-href': r.links.aihot },
          h('span', { class: 'tm' }, hhmm(d.getTime()), s.multiDay ? h('small', null, pad2(d.getMonth() + 1) + '.' + pad2(d.getDate())) : null),
          h('span', { class: 'tx' }, r.title, r.source && r.source.name ? h('em', null, ' · ' + r.source.name) : null)
        )
      );
    }
    body.append(h('div', { class: 'gd-sec' }, h('div', { class: 'gd-h' }, '事件时间线'), tl));
  }
  if (s.related.length) {
    const box = h('div', { class: 'gd-sec' }, h('div', { class: 'gd-h' }, '相关报道'));
    for (const r of s.related) box.append(h('button', { class: 'gd-rel', 'data-href': r.links.aihot }, h('span', { class: 'tt serif clamp1' }, r.title)));
    body.append(box);
  }
}

// ---- 印纸日报全文 ----
export async function openDaily(date, fromEl) {
  const d0 = daily.state.data;
  if (!d0 && !date) return;
  const want = date || d0.date;
  let opening = false;
  if (layer && layer.type === 'daily') {
    layer.date = want;
  } else {
    if (layer) return;
    const src = fromEl || document.querySelector('nc-daily');
    dailyOrigin = rectOf(src);
    dailyTitle = titleOf(src, '.lead');
    const el = h('article', { class: 'g-daily', 'aria-label': 'AI 日报全文' });
    layer = { type: 'daily', el, date: want };
    mountLayer(el, 'daily');
    opening = true;
  }
  const my = ++token;
  renderDaily(want, undefined, opening);
  if (opening) {
    const pre = layer.el.querySelector('.gdl-pre');
    playLayerOpen(layer.el, dailyOrigin, pre, pre ? dailyTitle : null, 'big');
    const sc = layer.el.querySelector('.g-scroll');
    if (pre && sc) {
      sc.style.overflow = 'visible';
      setTimeout(() => ((sc.style.overflow = ''), sc.dispatchEvent(new Event('sc-sync'))), springMs('big') * 0.9);
    }
  }
  await ensureDailyDates();
  let rep;
  try {
    rep = await loadDaily(want);
  } catch {
    rep = undefined;
  }
  const flying = springMs('big') * 0.85 - (performance.now() - layerOpenedAt);
  if (opening && flying > 0) await new Promise((r) => setTimeout(r, flying));
  if (my === token && layer && layer.type === 'daily') {
    renderDaily(want, rep);
    const wait = performance.now() - layerOpenedAt;
    const els = [];
    for (const c of layer.el.children) {
      if (c.classList.contains('gdl-body') || c.querySelector('.gdl-lead')) els.push(...[...c.querySelectorAll('.gdl-lead > p, .gdl-grid')]);
      else els.push(c);
    }
    riseIn(els, { delay: Math.max(0, 300 - wait), gap: 30, dy: 6 });
  }
}

function renderDaily(date, rep, pre) {
  const el = layer.el;
  clear(el);
  const { prev, next } = adjacentDailyDates(date);
  const scroll = h('div', { class: 'g-scroll gdl-body' });
  let link = 'https://aihot.news/daily/' + date;
  if (rep === undefined && pre && daily.state.data && daily.state.data.date === date) {
    scroll.append(h('div', { class: 'gdl-lead' }, h('div', { class: 'gdl-l' }, h('span', { class: 'gdl-k' }, '头条'), h('h2', { class: 'serif gdl-pre' }, daily.state.data.lead))));
  } else if (rep === undefined) {
    scroll.append(h('div', { class: 'skel', style: 'height:34px;width:60%;margin-bottom:16px' }), h('div', { class: 'skel', style: 'height:16px;width:90%;margin-bottom:10px' }), h('div', { class: 'skel', style: 'height:16px;width:76%' }));
  } else if (rep === null) {
    scroll.append(h('p', { class: 'gd-sum mute' }, '这一天的日报还没有出刊。'));
  } else {
    link = (rep.links && rep.links.aihot) || link;
    const t = h('h2', { class: 'serif' }, ...titleWithHighlights(rep.lead.title));
    scroll.append(h('div', { class: 'gdl-lead' }, h('div', { class: 'gdl-l' }, h('span', { class: 'gdl-k' }, '头条'), t), rep.lead.leadParagraph ? h('p', null, rep.lead.leadParagraph) : null));
    const cols = [h('div', { class: 'gdl-col' }), h('div', { class: 'gdl-col' })];
    const grid = h('div', { class: 'gdl-grid' }, ...cols);
    let nSec = 0;
    const addSec = (label, items) => {
      if (!items.length) return;
      const c = labelCat(label);
      const color = c ? `var(--c-${c})` : 'var(--terra-text)';
      const sec = h('div', { class: 'gdl-sec' }, h('div', { class: 'gdl-lab', style: 'color:' + color }, h('i', { style: 'background:' + color }), label));
      items.forEach((it, n) => sec.append(h('button', { class: 'gdl-li', 'data-href': it.links.aihot }, h('span', { class: 'n fr' }, pad2(n + 1)), h('span', { class: 'tt serif' }, it.title))));
      cols[nSec++ % 2].append(sec);
    };
    for (const s of rep.sections) addSec(s.label, s.items);
    addSec('快讯', (rep.flashes || []).slice(0, 6));
    scroll.append(grid);
  }
  el.append(
    h('header', { class: 'gdl-head' }, h('div', { class: 'gdl-ti' }, h('span', { class: 'gdl-name serif' }, 'AI 日报'), h('span', { class: 'gdl-date' }, mdDot(date))), h('div', { class: 'gdl-r' }, h('span', { class: 'gdl-meta' }, weekdayOfIso(date)), closeBtn())),
    h('div', { class: 'gdl-rules' }, h('i'), h('i')),
    scrollable(scroll),
    h(
      'footer',
      { class: 'gdl-foot' },
      h('span', { class: 'gdl-navs' }, h('button', { class: 'g-nav', disabled: !prev, onclick: () => openDaily(prev) }, '← ' + (prev ? mdDot(prev) : '')), h('button', { class: 'g-nav', disabled: !next, onclick: () => openDaily(next) }, (next ? mdDot(next) : '') + ' →')),
      h('button', { class: 'g-link', 'data-href': link }, '在 AIHOT 阅读完整日报 ↗')
    )
  );
}

/** 供开机预热在屏外生成与印纸详情完全同构的排版探测节点。 */
export function buildDetailProbe(it, withBody) {
  const g = h('article', { class: 'g-detail', style: 'left:0;top:0;' }, h('h2', { class: 'gd-title serif' }, it.title));
  if (withBody && it.summary) g.append(h('p', { class: 'gd-sum' }, it.summary));
  if (withBody && it.reason) g.append(h('div', { class: 'gd-reason' }, it.reason));
  return g;
}

export function closeAll() {
  if (layer) {
    layer = null;
    token++;
    scrim.classList.remove('open');
    stage.querySelectorAll('.g-detail, .g-daily').forEach((e) => e.remove());
    stage.querySelectorAll('.g-lifted').forEach((e) => e.classList.remove('g-lifted'));
  }
  collapse(true);
}

export function handleGlanceKey(e) {
  if (e.key === 'Escape') {
    if (layer) closeLayer();
    else collapse();
  } else if (layer && layer.type === 'detail' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault();
    stepDetail(e.key === 'ArrowLeft' ? -1 : 1);
  } else if (layer && layer.type === 'daily') {
    const { prev, next } = adjacentDailyDates(layer.date);
    if (e.key === 'ArrowLeft' && prev) openDaily(prev);
    if (e.key === 'ArrowRight' && next) openDaily(next);
  }
}
