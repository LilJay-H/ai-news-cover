// 领域视图模型：两套版式共用的精选选拔排序、24 小时热力图、升降标签、同类近期与热点故事详情规整。
import { h, clear } from '../core/dom.js';
import { loadStory } from './feeds.js';

export const HOUR = 3600000;

/**
 * 统一的精选选拔与排序：
 * 近 24 小时内不少于 6 条时优先取近 24 小时池，否则取全部池；
 * 统一按分数（score）从高到低、同分按发布时间从新到旧排序，保证两套版式的头条永远一致。
 */
export function selectFeatured(list, { now = Date.now(), category = '', limit } = {}) {
  const all = list || [];
  const recent = all.filter((it) => now - it.publishedAt < 24 * HOUR && now - it.publishedAt > -HOUR);
  const base = recent.length >= 6 ? recent : all;
  const pool = base.slice().sort((a, b) => (b.score || 0) - (a.score || 0) || b.publishedAt - a.publishedAt);
  const filtered = category ? pool.filter((it) => it.category === category) : pool;
  const items = limit ? filtered.slice(0, limit) : filtered;
  return { items, pool, recentCount: recent.length };
}

/** 绘制近 24 小时热力柱状图，并返回近 24 小时总条数。 */
export function renderHeatBars(box, list, now = Date.now()) {
  const buckets = new Array(24).fill(0);
  let total = 0;
  for (const it of list || []) {
    const age = now - it.publishedAt;
    if (age < 0 || age >= 24 * HOUR) continue;
    buckets[23 - Math.floor(age / HOUR)]++;
    total++;
  }
  const max = Math.max(1, ...buckets);
  clear(box);
  buckets.forEach((c, i) => {
    const bar = h('span', { class: i >= 20 ? 'hi' : '' });
    bar.style.height = Math.round(2 + (c / max) * 14) + 'px';
    box.append(bar);
  });
  return total;
}

/** 热点名次变化标签：↑ 绿 / 新 橙 / ↓ 与持平 灰。 */
export function deltaTag(d) {
  if (d == null) return null;
  if (d === 'new') return h('span', { class: 'dl nw' }, '新');
  if (d > 0) return h('span', { class: 'dl up' }, '↑' + d);
  if (d < 0) return h('span', { class: 'dl' }, '↓' + -d);
  return h('span', { class: 'dl' }, '—');
}

/** 精选详情底部的「同类近期」（同分类的其他最新 3 条）。 */
export function similarFeatured(list, current, limit = 3) {
  return (list || [])
    .filter((x) => x.id !== current.id && x.category === current.category)
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, limit);
}

/** 加载并规整某条热点的事件综述、按时间正序排列的时间线与相关报道。没有事件数据时返回 null。 */
export async function fetchStoryModel(item) {
  const m = /\/story\/([^/?#]+)/.exec((item.links && item.links.story) || '');
  if (!m) return null;
  const s = await loadStory(m[1]);
  if (!s) return null;
  const paragraphs = (s.digest || '').split(/\n{2,}/).filter(Boolean);
  const reports = (s.reports || []).slice().sort((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt));
  const multiDay = new Set(reports.map((r) => new Date(r.publishedAt).toDateString())).size > 1;
  const related = s.related || [];
  return { paragraphs, reports, multiDay, related };
}
