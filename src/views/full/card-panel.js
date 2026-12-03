// 详细版居中大卡片：同一张卡片承载三种内容（detail 详情 / list 放大列表及卡片内展开 / daily 日报全文）。
// 卡片几何直接由挂载后的 #panel 动态测量（designRect），不硬编码像素坐标。
import { featured, hot, daily, loadDaily } from '../../domain/feeds.js';
import { selectFeatured, deltaTag, similarFeatured, fetchStoryModel, HOUR } from '../../domain/view-model.js';
import { ensureDailyDates, adjacentDailyDates } from '../../domain/daily-pager.js';
import { BOARD } from '../../host/opener.js';
import { h, clear, prefersReducedMotion } from '../../core/dom.js';
import { ago, catLabel, catColor, hhmm, pad2, mdDot } from '../../domain/format.js';
import { scrollable } from '../../core/scrollable.js';
import { designRect, boxFrames, riseIn, springMs } from '../../core/motion.js';

const root = document.getElementById('panel');
const scrim = document.getElementById('scrim');
const stageEl = document.getElementById('stage');
const overlayEl = document.getElementById('overlay');

let state = null;
let token = 0;
let closeTimer = 0;
let openedAt = 0;
let origin = { sel: null, rect: null };
let live = [];

const CLOSE_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

export const getCardScrim = () => scrim;
export const getCardOpenedAt = () => openedAt;
export const isOpen = () => !!state;

function closeBtn() {
  const b = h('button', { class: 'p-x', 'aria-label': '关闭', onclick: close });
  b.innerHTML = CLOSE_ICON;
  return b;
}

const track = (a) => (live.push(a), a);
function cancelLive() {
  live.forEach((a) => a.cancel());
  live = [];
}

/** 卡片本身在 1920×1080 舞台坐标里的位置（直接由 CSS 布局读出）。 */
const cardRect = () => designRect(root, overlayEl);

function show(cls, rect, sel) {
  clearTimeout(closeTimer);
  cancelLive();
  openedAt = performance.now();
  origin = { sel: sel || null, rect: rect || null };
  root.className = 'p-card ' + cls + ' open';
  scrim.classList.add('open');
  document.documentElement.classList.add('panel-open');
  stageEl.classList.add('recede');
}

const liveRect = (sel) => {
  const el = sel && document.querySelector(sel);
  return el && el.offsetParent ? designRect(el, stageEl) : null;
};
const fallbackFrom = (to) => ({ x: to.x + to.w * 0.04, y: to.y + 28, w: to.w * 0.92, h: to.h * 0.92 });

function playOpen() {
  if (prefersReducedMotion()) {
    track(root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: 'backwards' }));
    return;
  }
  const to = cardRect();
  const from = origin.rect || fallbackFrom(to);
  track(root.animate(boxFrames(from, to, 'big', { o0: 0.35 }), { duration: springMs('big'), fill: 'both', pseudoElement: '::before' }));
  riseIn(root.children, { delay: 200, gap: 40 }).forEach(track);
}

export function close() {
  if (!state) return;
  const cur = state;
  state = null;
  token++;
  scrim.classList.remove('open');
  stageEl.classList.remove('recede');
  document.documentElement.classList.remove('panel-open');
  cancelLive();
  const done = () => {
    cancelLive();
    root.classList.remove('open');
    clear(root);
  };
  if (prefersReducedMotion()) {
    track(root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: 'forwards' })).finished.then(done, () => {});
    return;
  }
  const to = cardRect();
  let rect = null;
  if (cur.mode === 'detail') rect = liveRect(originFor(cur.kind, cur.items[cur.index].id));
  const from = rect || origin.rect || fallbackFrom(to);
  [...root.children].forEach((c) => track(c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' })));
  const a = track(root.animate(boxFrames(from, to, 'back', { o0: 0.35, reverse: true }), { duration: springMs('back'), delay: 80, fill: 'both', pseudoElement: '::before' }));
  a.finished.then(done, () => {});
  closeTimer = setTimeout(done, springMs('back') + 160);
}

const originFor = (kind, id) => `nc-full ${kind === 'hot' ? '.fhot' : '.ff'} [data-id="${CSS.escape(String(id))}"]`;

function linkRow(href, cls, ...kids) {
  return h('button', { class: 'item ' + cls, 'data-href': href }, ...kids);
}
function navBtn(label, enabled, fn) {
  return h('button', { class: 'p-nav', disabled: !enabled, onclick: fn }, label);
}
function readLink(text, href) {
  return h('button', { class: 'p-link', 'data-href': href }, text);
}
function lab(it, withTime = true) {
  const parts = [catLabel(it.category)];
  if (it.source) parts.push(it.source);
  if (withTime) parts.push(ago(it.publishedAt));
  return h('span', { class: 'lab' }, h('span', { class: 'dot', style: 'background:' + catColor(it.category) }), parts.join(' · '));
}

// ---------- 详情 ----------
export function openDetail(kind, id, fromEl) {
  const feed = kind === 'hot' ? hot : featured;
  const data = feed.state.data;
  if (!data) return;
  const items = kind === 'hot' ? data.items.slice(0, 10) : selectFeatured(data.list, { limit: 30 }).items;
  const index = Math.max(0, items.findIndex((i) => i.id === id));
  const rect = fromEl ? designRect(fromEl, stageEl) : null;
  state = { mode: 'detail', kind, items, index };
  show('detail', rect, originFor(kind, id));
  fillRoot(buildDetail());
  playOpen();
}

function fillRoot(nodes) {
  clear(root);
  root.append(...nodes);
}

function openFromList(index, rowEl) {
  if (!state || state.mode !== 'list') return;
  const prev = state;
  const next = { mode: 'detail', kind: prev.kind, items: prev.items, index, fromList: true, listScroll: prev.scrollEl ? prev.scrollEl.scrollTop : 0 };
  if (prefersReducedMotion() || !rowEl) {
    state = next;
    fillRoot(buildDetail());
    riseIn(root.children, {}).forEach(track);
    return;
  }
  const c = cardRect();
  const r = designRect(rowEl, overlayEl);
  sheetSwap(
    { x: r.x - c.x, y: r.y - c.y, w: r.w, h: r.h },
    { x: 0, y: 0, w: c.w, h: c.h },
    () => {
      state = next;
      return buildDetail();
    },
    false
  );
}

function sheetSwap(from, to, makeNodes, shrinking) {
  const sheet = h('i', { class: 'p-sheet', 'aria-hidden': 'true' });
  root.append(sheet);
  const mine = ++token;
  const swapAt = shrinking ? 130 : 230;
  if (shrinking) {
    track(sheet.animate([{ opacity: 0 }, { opacity: 1 }], { duration: swapAt, fill: 'both' }));
  } else {
    track(sheet.animate(boxFrames(from, to, 'mid', { o0: 0.9 }), { duration: springMs('mid'), fill: 'both' }));
  }
  setTimeout(() => {
    if (!root.contains(sheet) || mine !== token) return;
    const nodes = makeNodes();
    fillRoot(nodes);
    root.append(sheet);
    riseIn(nodes, { delay: 30, gap: 30 }).forEach(track);
    if (shrinking) {
      const rowEl = state && state.scrollEl && state.scrollEl.querySelector(`[data-idx="${state.focusIdx}"]`);
      const c = cardRect();
      const r = rowEl ? designRect(rowEl, overlayEl) : null;
      const target = r ? { x: r.x - c.x, y: r.y - c.y, w: r.w, h: r.h } : { x: to.w / 2 - 120, y: to.h / 2 - 40, w: 240, h: 80 };
      const a = track(sheet.animate(boxFrames(target, { x: 0, y: 0, w: to.w, h: to.h }, 'back', { o0: 0, reverse: true }), { duration: springMs('back'), fill: 'both' }));
      a.finished.then(() => sheet.remove(), () => {});
    } else {
      const a = track(sheet.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' }));
      a.finished.then(() => sheet.remove(), () => {});
    }
  }, swapAt);
}

function backToList() {
  if (!state || !state.fromList) return;
  const kind = state.kind;
  const scroll = state.listScroll || 0;
  const idx = state.index;
  if (prefersReducedMotion()) {
    renderList(kind, scroll);
    riseIn(root.children, {}).forEach(track);
    return;
  }
  const c = cardRect();
  sheetSwap(null, { x: 0, y: 0, w: c.w, h: c.h }, () => buildList(kind, scroll, idx), true);
}

function step(d) {
  if (!state || state.mode !== 'detail') return;
  const i = state.index + d;
  if (i < 0 || i >= state.items.length) return;
  state.index = i;
  fillRoot(buildDetail());
  riseIn(root.children, { gap: 20, dy: 6 }).forEach(track);
}

function buildDetail() {
  const { kind, items, index } = state;
  const it = items[index];
  const my = ++token;

  const isHot = kind === 'hot';
  const pill = isHot
    ? ['热点', '第 ' + it.rank + ' 名', it.sourceCount + ' 个来源', it.participantCount + ' 人参与'].join(' · ')
    : [catLabel(it.category), it.source, ago(it.publishedAt)].filter(Boolean).join(' · ');

  const main = h('div', { class: 'p-main' });
  const side = h('aside', { class: 'p-side' });
  const body = h('div', { class: 'p-body' + (isHot ? ' two' : '') }, scrollable(main), isHot ? scrollable(side) : null);

  if (!isHot) {
    if (it.summary) main.append(h('p', { class: 'p-sum' }, it.summary));
    if (it.reason) main.append(h('div', { class: 'p-reason' }, h('b', null, '推荐理由'), it.reason));
    const sim = similarFeatured(items, it, 3);
    if (sim.length) {
      main.append(h('div', { class: 'p-h p-simh' }, '同类近期 · ' + catLabel(it.category)));
      for (const x of sim) main.append(linkRow(x.links.aihot, 'p-sim', h('span', { class: 'sim-t' }, ago(x.publishedAt)), h('span', { class: 'tt serif' }, x.title), h('span', { class: 'sim-a' }, '→')));
    }
  } else {
    main.append(h('div', { class: 'skel', style: 'height:18px;width:92%' }), h('div', { class: 'skel', style: 'height:18px;width:86%' }), h('div', { class: 'skel', style: 'height:18px;width:60%' }));
    fetchStoryModel(it)
      .then((s) => my === token && fillStory(main, side, s))
      .catch(() => my === token && fillStory(main, side, null));
  }

  const href = isHot ? it.links.story || it.links.aihot : it.links.aihot;
  const back = state.fromList ? h('button', { class: 'p-back', onclick: backToList }, '‹ 返回列表') : null;
  return [
    h('header', { class: 'p-top' }, back, h('span', { class: 'pill' }, pill), closeBtn()),
    h('h2', { class: 'p-title serif' }, it.title),
    body,
    h('footer', { class: 'p-foot' }, h('span', { class: 'p-navs' }, navBtn('← 上一条', index > 0, () => step(-1)), navBtn('下一条 →', index < items.length - 1, () => step(1)), h('span', { class: 'p-count' }, index + 1 + ' / ' + items.length)), readLink('在 AIHOT 阅读原文 →', href)),
  ];
}

function fillStory(main, side, s) {
  clear(main);
  clear(side);
  if (!s) {
    main.append(h('p', { class: 'p-sum mute' }, '这条热点暂时没有更多综述，可以去 AIHOT 看看。'));
    side.closest('.sc').remove();
    return;
  }
  for (const para of s.paragraphs) main.append(h('p', { class: 'p-sum' }, para));
  if (s.reports.length) {
    side.append(h('div', { class: 'p-h' }, '事件时间线 · 共 ' + s.reports.length + ' 条'));
    for (const r of s.reports) {
      const d = new Date(r.publishedAt);
      side.append(
        linkRow(
          r.links.aihot,
          'tl-row',
          h('i', { class: 'tl-t fr' }, h('b', null, pad2(d.getMonth() + 1) + '.' + pad2(d.getDate())), h('small', null, hhmm(d.getTime()))),
          h('span', { class: 'tl-x' }, h('span', { class: 'tt' }, r.title), h('em', null, r.source && r.source.name))
        )
      );
    }
  }
  if (s.related.length) {
    side.append(h('div', { class: 'p-h', style: 'margin-top:18px' }, '相关报道'));
    for (const r of s.related) side.append(linkRow(r.links.aihot, 'rel-row', h('span', { class: 'tt serif' }, r.title)));
  }
}

// ---------- 放大列表 ----------
export function openList(kind) {
  const data = (kind === 'hot' ? hot : featured).state.data;
  if (!data) return;
  const sel = 'nc-full ' + (kind === 'hot' ? '.fhot' : '.ff');
  show('list', liveRect(sel), sel);
  renderList(kind, 0);
  playOpen();
}

function renderList(kind, scrollTop) {
  const nodes = buildList(kind, scrollTop);
  if (nodes) fillRoot(nodes);
}

function buildList(kind, scrollTop, focusIdx) {
  const isHot = kind === 'hot';
  const data = (isHot ? hot : featured).state.data;
  if (!data) return void close();
  const items = isHot ? data.items.slice(0, 10) : selectFeatured(data.list, { limit: 30 }).items;
  const sc = h('div', { class: 'p-scroll' });
  state = { mode: 'list', kind, items, scrollEl: sc, focusIdx };
  const grid = h('div', { class: 'p-grid' });
  if (isHot) {
    items.forEach((it, i) => {
      grid.append(
        h(
          'button',
          { class: 'item p-hotrow', 'data-idx': i, onclick: (e) => openFromList(i, e.currentTarget) },
          h('span', { class: 'rk fr' + (i > 2 ? ' g' : '') }, String(i + 1)),
          h('span', { class: 'p-hx' }, h('span', { class: 'tt serif clamp2' }, it.title), h('em', null, it.sourceCount + ' 个来源 · ' + it.participantCount + ' 人参与')),
          deltaTag(it.delta)
        )
      );
    });
  } else {
    items.forEach((it, i) => {
      grid.append(h('button', { class: 'item p-featrow', 'data-idx': i, onclick: (e) => openFromList(i, e.currentTarget) }, lab(it), h('span', { class: 'tt serif clamp2' }, it.title), it.summary ? h('span', { class: 'sm clamp2' }, it.summary) : null));
    });
  }
  sc.append(grid);
  const nodes = [
    h('header', { class: 'p-top' }, h('span', { class: 'p-name serif' }, isHot ? '热点' : '精选'), h('span', { class: 'p-sub' }, isHot ? 'TOP 10' : (items.every((x) => Date.now() - x.publishedAt < 24 * HOUR) ? '近 24 小时' : '近期') + ' · 共 ' + items.length + ' 条'), closeBtn()),
    scrollable(sc),
    h('footer', { class: 'p-foot' }, h('span'), readLink('查看全部 →', isHot ? BOARD.hot : BOARD.featured)),
  ];
  if (scrollTop) requestAnimationFrame(() => (sc.scrollTop = scrollTop));
  return nodes;
}

// ---------- 日报全文 ----------
export async function openDaily(date, fromEl) {
  const d0 = daily.state.data;
  if (!d0 && !date) return;
  const want = date || d0.date;
  const again = state && state.mode === 'daily';
  state = { mode: 'daily', date: want };
  const my = ++token;
  if (!again) {
    const sel = 'nc-full .fd-face.front';
    show('daily', fromEl ? designRect(fromEl, stageEl) : liveRect(sel), sel);
  }
  renderDaily(want, undefined);
  if (!again) playOpen();
  else riseIn(root.children, { gap: 20, dy: 6 }).forEach(track);
  await ensureDailyDates();
  let rep;
  try {
    rep = await loadDaily(want);
  } catch {
    rep = undefined;
  }
  if (my === token) {
    renderDaily(want, rep);
    riseIn(root.querySelectorAll('.p-scroll, .p-foot'), { dy: 6 }).forEach(track);
  }
}

function renderDaily(date, rep) {
  clear(root);
  const { prev, next } = adjacentDailyDates(date);
  const scroll = h('div', { class: 'p-scroll' });
  let link = 'https://aihot.news/daily/' + date;

  if (rep === undefined) {
    scroll.append(h('div', { class: 'skel', style: 'height:30px;width:70%;margin-bottom:14px' }), h('div', { class: 'skel', style: 'height:16px;width:95%;margin-bottom:8px' }), h('div', { class: 'skel', style: 'height:16px;width:80%' }));
  } else if (rep === null) {
    scroll.append(h('p', { class: 'p-sum mute' }, '这一天的日报还没有出刊。'));
  } else {
    link = (rep.links && rep.links.aihot) || link;
    scroll.append(
      h('div', { class: 'p-h' }, '头条'),
      h('h2', { class: 'p-title serif sm' }, rep.lead.title),
      h('p', { class: 'p-sum' }, rep.lead.leadParagraph),
      h('div', { class: 'p-rule' })
    );
    const cols = h('div', { class: 'p-cols' });
    for (const s of rep.sections) {
      const ul = h('div', { class: 'p-sec' }, h('div', { class: 'p-h' }, s.label));
      for (const it of s.items) ul.append(linkRow(it.links.aihot, 'p-li', h('span', { class: 'tt serif' }, it.title)));
      cols.append(ul);
    }
    if (rep.flashes && rep.flashes.length) {
      const ul = h('div', { class: 'p-sec' }, h('div', { class: 'p-h' }, '快讯'));
      for (const it of rep.flashes.slice(0, 6)) ul.append(linkRow(it.links.aihot, 'p-li', h('span', { class: 'tt serif' }, it.title)));
      cols.append(ul);
    }
    scroll.append(cols);
  }

  root.append(
    h('header', { class: 'p-top' }, h('span', { class: 'p-name serif', style: 'color:var(--terra-text)' }, 'AI 日报'), h('span', { class: 'p-date' }, mdDot(date)), closeBtn()),
    scrollable(scroll),
    h('footer', { class: 'p-foot' }, h('span', { class: 'p-navs' }, navBtn('← ' + (prev ? mdDot(prev) : ''), !!prev, () => openDaily(prev)), navBtn((next ? mdDot(next) : '') + ' →', !!next, () => openDaily(next))), readLink('在 AIHOT 阅读完整日报 →', link))
  );
}

/** 供开机预热在屏外生成与居中卡片详情同构的排版探测节点。 */
export function buildCardProbe(it, withBody) {
  const c = h('div', { class: 'p-card' }, h('h2', { class: 'p-title serif' }, it.title));
  if (withBody && it.summary) c.append(h('p', { class: 'p-sum' }, it.summary));
  if (withBody && it.reason) c.append(h('div', { class: 'p-reason' }, it.reason));
  return c;
}

export function handleCardKey(e) {
  if (!state) return;
  if (e.key === 'Escape') close();
  else if (state.mode === 'detail' && e.key === 'ArrowLeft') (e.preventDefault(), step(-1));
  else if (state.mode === 'detail' && e.key === 'ArrowRight') (e.preventDefault(), step(1));
  else if (state.mode === 'daily') {
    const { prev, next } = adjacentDailyDates(state.date);
    if (e.key === 'ArrowLeft' && prev) openDaily(prev);
    if (e.key === 'ArrowRight' && next) openDaily(next);
  }
}
