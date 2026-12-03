// 简约版的趣味组件显示位置：留言条、深夜劝睡、一个月前的今天。
import { h, onTap, prefersReducedMotion } from '../../core/dom.js';
import { createSpringValue } from '../../core/motion.js';
import { updatePaperTint } from '../masthead/paper-tint.js';
import { openDaily } from '../stage/open.js';
import { foldButton } from './fold.js';

const stage = document.getElementById('stage');

export function createGlanceFun() {
  const quote = () => document.querySelector('nc-quote');
  const daily = () => document.querySelector('nc-daily');
  const glow = h('div', { class: 'g-night-glow', 'aria-hidden': 'true' });
  stage.append(glow);

  const host = {
    nightOn: false,
    nightText: '',
    noteEl: null,
    noteData: null,
    monthInfo: null,
    onMonthBack: null,
    monthEl: null,

    showNote(note, instant = false) {
      this.hideNote(true);
      const el = h(
        'div',
        { class: 'gn', 'aria-label': '留言条，点一下收起', role: 'button' },
        h(
          'div',
          { class: 'gn-sway' },
          h('div', { class: 'gn-lift', 'aria-hidden': 'true' }),
          h(
            'div',
            { class: 'gn-paper' },
            h('div', { class: 'gn-head' }, note.head.replace(/——$/, ''), /——$/.test(note.head) ? h('span', { class: 'n-dash' }, '——') : ''),
            h('div', { class: 'gn-lines' }, ...note.lines.map((l) => h('div', { class: 'clamp2 gn-item' }, '· ' + l))),
            h('div', { class: 'gn-tail' }, note.tail)
          )
        ),
        h('i', { class: 'gn-tape', 'aria-hidden': 'true' })
      );
      onTap(el, () => this.hideNote());
      stage.append(el);
      this.noteEl = el;
      this.noteData = note;
      if (instant) {
        el.style.transition = 'none';
        el.classList.add('show');
        return;
      }
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
    },
    hideNote(instant = false) {
      const el = this.noteEl;
      if (!el) return;
      this.noteEl = null;
      this.noteData = null;
      if (instant || prefersReducedMotion()) return el.remove();
      el.classList.add('crumple');
      setTimeout(() => el.remove(), 520);
    },
    get noteShown() {
      return !!this.noteEl;
    },

    setNight(on, text, instant = false) {
      this.nightOn = on;
      this.nightText = on ? text : '';
      stage.classList.toggle('night', on);
      document.documentElement.classList.toggle('night', on);
      updatePaperTint();
      const q = quote();
      if (q && q.setNight) q.setNight(on, text, instant || prefersReducedMotion());
    },

    showMonth(on, info, instant = false) {
      if (on) {
        if (!info) return;
        this.monthInfo = info;
        if (!this.monthEl) {
          this.monthEl = h(
            'article',
            { class: 'g-month', 'aria-label': '一个月前的今天' },
            foldButton('back', '翻回今天', () => this.showMonth(false)),
            h('div', { class: 'gmo-h' }, h('span', { class: 'gmo-t serif' }, '一个月前的今天'), h('span', { class: 'gmo-d' })),
            h('p', { class: 'gmo-lead serif clamp3' }),
            h('p', { class: 'gmo-sub' }),
            h('button', { class: 'gmo-back' }, '翻回今天 →')
          );
          onTap(this.monthEl.querySelector('.gmo-back'), () => this.showMonth(false));
          onTap(this.monthEl, (e) => {
            if (e.target.closest && e.target.closest('.dfold, .gmo-back')) return;
            if (this.monthInfo && this.monthInfo.iso) openDaily(this.monthInfo.iso, this.monthEl);
          });
          stage.append(this.monthEl);
        }
        this.monthEl.querySelector('.gmo-d').textContent = info.date;
        this.monthEl.querySelector('.gmo-lead').textContent = info.title || '';
        this.monthEl.querySelector('.gmo-sub').textContent = info.none ? '那天没有出刊' : info.missed ? '那天没有出刊，这是最近的一期' : '那时，它是头条。';
        this.flip(true, instant);
      } else {
        if (!this.monthEl) return;
        this.monthInfo = null;
        this.flip(false, instant);
        if (this.onMonthBack) this.onMonthBack();
      }
    },

    flip(toBack, instant) {
      const m = this.monthEl;
      stage.classList.toggle('month-on', toBack);
      if (!this.flipSp) {
        this.flipSp = createSpringValue(0, (p) => {
          const d = daily();
          const mm = this.monthEl;
          if (!d || !mm) return;
          const deg = 180 * p;
          d.style.transform = `perspective(1200px) rotateY(${deg}deg)`;
          d.style.visibility = deg < 90 ? '' : 'hidden';
          mm.style.transform = `perspective(1200px) rotateY(${deg - 180}deg)`;
          mm.style.visibility = deg < 90 ? 'hidden' : '';
        });
      }
      const sp = this.flipSp;
      const clearFront = () => {
        const d = daily();
        if (d) d.style.transform = d.style.visibility = '';
      };
      const finish = (back) => {
        sp.stop();
        if (back) {
          const d = daily();
          if (d) d.style.visibility = 'hidden';
          if (m) m.style.transform = m.style.visibility = '';
        } else {
          clearFront();
          if (m) m.remove();
          if (this.monthEl === m) this.monthEl = null;
        }
      };
      m.style.display = 'flex';
      if (instant || prefersReducedMotion()) {
        sp.set(toBack ? 1 : 0);
        finish(toBack);
        if (!instant) (toBack ? m : daily()).animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
        return;
      }
      if (!sp.running) sp.set(sp.value);
      sp.to(toBack ? 1 : 0, 'mid', () => finish(toBack));
    },

    get monthShown() {
      return !!this.monthEl && this.monthInfo != null;
    },
  };
  return host;
}
