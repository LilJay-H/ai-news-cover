// 简约版桌面三栏：<nc-featured>（精选 7 条 + 24h 热力图）、<nc-hot>（热点 TOP 5）、<nc-daily>（AI 日报）。
// 非简约版激活期间只缓存最新状态，待切回简约版或预热时再同步渲染，节省后台静置开销。
import { featured, hot, daily, FEATURED_COUNT } from '../../domain/feeds.js';
import { selectFeatured, renderHeatBars, deltaTag, HOUR } from '../../domain/view-model.js';
import { ago, catLabel, catColor, hhmm, mdDot, titleWithHighlights } from '../../domain/format.js';
import { h, clear, staticHTML, prefersReducedMotion, onTap } from '../../core/dom.js';
import { BOARD } from '../../host/opener.js';
import { isModeActive, onFlushViews } from '../stage/preset.js';
import { openDetail, openList, openDaily } from '../stage/open.js';
import { foldButton, requestFlip } from '../ambient/fold.js';

const EXPAND_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
const HOT_TOP = 5;

class NcFeatured extends HTMLElement {
  connectedCallback() {
    if (this.listEl) return;
    this.classList.add('col');
    staticHTML(
      this,
      `<div class="rule"></div><div class="tick"></div>
       <div class="head e" style="--d:300ms">
         <span class="t serif">精选</span>
         <div class="head-r">
           <div class="heat" title="近 24 小时更新量"></div>
           <span class="cnt"></span>
           <span class="offline-tag"><i></i><span class="off-text"></span></span>
           <button class="expand" aria-label="放大精选">${EXPAND_SVG}</button>
         </div>
       </div>
       <div class="items"></div>
       <div class="retry-box e" style="--d:760ms"><span>暂时连不上 AIHOT，<br>每 5 分钟自动重试一次。</span><button class="more retry">现在重试 →</button></div>
       <button class="more all e" style="--d:760ms" data-href="${BOARD.featured}">查看全部 →</button>`
    );
    this.listEl = this.querySelector('.items');
    this.heatEl = this.querySelector('.heat');
    this.cntEl = this.querySelector('.cnt');
    this.offText = this.querySelector('.off-text');
    onTap(this.querySelector('.retry'), () => featured.refresh());
    onTap(this.querySelector('.expand'), () => openList('featured'));
    this.shown = new Set();
    this.rows = [];
    this.pendingState = null;
    this.builtOnce = false;
    this.unflush = onFlushViews(() => this.flush());
    this.unsub = featured.subscribe((s) => {
      if (!isModeActive('glance') && this.builtOnce) {
        this.pendingState = s;
        return;
      }
      this.pendingState = null;
      this.render(s);
    });
  }

  disconnectedCallback() {
    this.unsub && this.unsub();
    this.unflush && this.unflush();
  }

  flush() {
    if (this.pendingState) {
      const s = this.pendingState;
      this.pendingState = null;
      this.render(s);
    }
  }

  render(state) {
    this.builtOnce = true;
    this.classList.toggle('is-offline', state.status === 'offline' && !!state.data);
    if (state.status === 'offline' && state.contentAt) {
      this.offText.textContent = '离线 · ' + hhmm(state.contentAt) + ' 的内容';
    }
    if (!state.data) return this.renderLoading(state.status === 'offline');
    this.draw(state.data.list);
  }

  renderLoading(failed) {
    this.classList.toggle('is-offline', false);
    clear(this.listEl);
    this.rows = [];
    if (failed) {
      this.offText.textContent = '离线';
      this.classList.add('is-offline');
      this.listEl.style.opacity = '0';
      return;
    }
    this.listEl.style.opacity = '';
    for (let i = 0; i < 5; i++) this.listEl.append(h('div', { class: 'skel-row' }, h('div', { class: 'skel' }), h('div', { class: 'skel' }), h('div', { class: 'skel' })));
    this.listEl.append(h('div', { class: 'loading-note' }, '正在取今天的新闻…'));
  }

  draw(list) {
    this.listEl.style.opacity = '';
    clear(this.listEl);
    this.rows = [];
    const now = Date.now();
    const { items: top } = selectFeatured(list, { now, limit: FEATURED_COUNT });
    top.forEach((it, i) => {
      const isNew = now - it.publishedAt < HOUR;
      const lab = h('span', { class: 'lab' });
      const time = document.createTextNode('');
      lab.append(h('span', { class: 'dot', style: 'background:' + catColor(it.category) }), catLabel(it.category) + ' · ', time);
      if (isNew) lab.append(h('span', { class: 'new' }, h('i'), 'NEW'));
      const tt = h('p', { class: 'tt serif clamp2', title: it.title });
      if (i === 0) tt.append(...titleWithHighlights(it.title));
      else tt.append(it.title);
      const fresh = !this.shown.has(it.id);
      const row = h(
        'button',
        { class: 'item feat-row' + (i === 0 ? ' hero' : '') + (fresh ? ' e' : ''), style: '--d:' + (420 + i * 40) + 'ms', 'data-id': it.id, onclick: (e) => openDetail('featured', it.id, e.currentTarget) },
        lab,
        tt
      );
      this.listEl.append(row);
      this.rows.push({ time, at: it.publishedAt });
      this.shown.add(it.id);
    });
    this.updateTimes(true);
    const total = renderHeatBars(this.heatEl, list, now);
    this.cntEl.textContent = '近 24 小时 · ' + total + ' 条';
  }

  /** 每分钟刷新“N 分钟前”，不重建节点。 */
  updateTimes(force = false) {
    if (!force && !isModeActive('glance')) return;
    const now = Date.now();
    for (const r of this.rows) r.time.nodeValue = ago(r.at, now);
  }
}
customElements.define('nc-featured', NcFeatured);

class NcHot extends HTMLElement {
  connectedCallback() {
    if (this.listEl) return;
    this.classList.add('col');
    staticHTML(
      this,
      `<div class="rule"></div><div class="tick"></div>
       <div class="head e" style="--d:360ms"><span class="t serif">热点</span><div class="head-r"><span class="top5">TOP 5</span><button class="expand" aria-label="放大热点">${EXPAND_SVG}</button></div></div>
       <div class="hot-list"></div>
       <button class="more e" style="--d:760ms" data-href="${BOARD.hot}">查看全部 →</button>`
    );
    this.listEl = this.querySelector('.hot-list');
    onTap(this.querySelector('.expand'), () => openList('hot'));
    this.shown = null;
    this.pendingState = null;
    this.builtOnce = false;
    this.unflush = onFlushViews(() => this.flush());
    this.unsub = hot.subscribe((s) => {
      if (!isModeActive('glance') && this.builtOnce) {
        this.pendingState = s;
        return;
      }
      this.pendingState = null;
      this.render(s);
    });
  }

  disconnectedCallback() {
    this.unsub && this.unsub();
    this.unflush && this.unflush();
  }

  flush() {
    if (this.pendingState) {
      const s = this.pendingState;
      this.pendingState = null;
      this.render(s);
    }
  }

  render(state) {
    this.builtOnce = true;
    this.classList.toggle('is-offline', state.status === 'offline' && !!state.data);
    clear(this.listEl);
    if (!state.data) {
      const sk = h('div', { class: 'hot-skel' });
      for (let i = 0; i < HOT_TOP; i++) sk.append(h('div', { class: 'skel' }));
      this.listEl.append(sk);
      return;
    }
    const items = state.data.items.slice(0, HOT_TOP);
    const prev = this.shown;
    const rows = items.map((it, i) => {
      const isNewcomer = prev && prev.size > 0 && !prev.has(it.id);
      const cls = 'item hot-row' + (!prev ? ' e' : '') + (isNewcomer ? ' newin flash' : '');
      return h(
        'button',
        { class: cls, style: !prev ? '--d:' + (480 + i * 40) + 'ms' : null, 'data-id': it.id, onclick: (e) => openDetail('hot', it.id, e.currentTarget) },
        h('span', { class: 'rk fr' + (i > 2 ? ' g' : '') }, String(i + 1)),
        h('span', { class: 'tt serif clamp2', title: it.title }, it.title),
        deltaTag(it.delta)
      );
    });
    this.listEl.append(...rows);
    if (prev && prev.size > 0 && !prefersReducedMotion() && rows.some((r) => r.classList.contains('newin'))) {
      rows.filter((r) => !r.classList.contains('newin')).forEach((r) => {
        r.animate([{ transform: 'translateY(-60px)' }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.9,.25,1.08)' });
      });
    }
    this.shown = new Set(items.map((i) => i.id));
  }
}
customElements.define('nc-hot', NcHot);

class NcDaily extends HTMLElement {
  connectedCallback() {
    if (this.bodyEl) return;
    this.classList.add('col');
    staticHTML(
      this,
      `<div class="rule"></div><div class="tick"></div>
       <div class="dh e" style="--d:600ms"><span class="t serif">AI 日报</span><span class="d"></span></div>
       <button class="body item"></button>
       <button class="more e" style="--d:740ms">查看全部 →</button>`
    );
    this.append(foldButton('front', '翻到一个月前的今天', requestFlip));
    this.dateEl = this.querySelector('.d');
    this.moreEl = this.querySelector('.more');
    this.bodyEl = this.querySelector('.body');
    onTap(this.bodyEl, () => openDaily(undefined, this));
    this.pendingState = null;
    this.builtOnce = false;
    this.unflush = onFlushViews(() => this.flush());
    this.unsub = daily.subscribe((s) => {
      if (!isModeActive('glance') && this.builtOnce) {
        this.pendingState = s;
        return;
      }
      this.pendingState = null;
      this.render(s);
    });
  }

  disconnectedCallback() {
    this.unsub && this.unsub();
    this.unflush && this.unflush();
  }

  flush() {
    if (this.pendingState) {
      const s = this.pendingState;
      this.pendingState = null;
      this.render(s);
    }
  }

  render(state) {
    this.builtOnce = true;
    this.classList.toggle('is-offline', state.status === 'offline' && !!state.data);
    clear(this.bodyEl);
    if (!state.data) {
      this.dateEl.textContent = '';
      this.bodyEl.append(h('div', { class: 'skel', style: 'height:22px;width:92%' }), h('div', { class: 'skel', style: 'height:22px;width:70%' }), h('div', { class: 'skel', style: 'height:13px;width:80%;margin-top:6px' }));
      return;
    }
    const d = state.data;
    if (d.link) this.moreEl.dataset.href = d.link;
    this.dateEl.textContent = mdDot(d.date);
    this.bodyEl.append(h('p', { class: 'lead clamp3 e', style: '--d:660ms', title: d.lead }, d.lead));
    if (d.others.length) {
      this.bodyEl.append(h('p', { class: 'also clamp2 e', style: '--d:700ms' }, '另有 ' + d.others.join('、') + (d.others.length > 2 ? ' 等' : '')));
    }
  }
}
customElements.define('nc-daily', NcDaily);
