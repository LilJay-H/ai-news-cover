// 趣味组件：留言条、深夜劝睡、一个月前的今天。两种版式共用同一套触发规则，切版式时无缝迁移。
import { store } from '../../core/storage.js';
import { featured, hot, daily, whenFeedsFresh } from '../../domain/feeds.js';
import { findRecentIssue } from '../../domain/daily-pager.js';
import { HOUR } from '../../domain/view-model.js';
import { pad2, dayKey } from '../../domain/format.js';
import { now as getNow } from '../masthead/clock-source.js';
import { getMode, onModeChange } from '../stage/preset.js';

export const NIGHT_LINES = [
  '凌晨{h}点{m}。\n今天的新闻，明天还在。\n去睡吧。',
  '模型不睡觉，\n但你需要。',
  '剩下的热点，\n交给明天的你。',
  '今晚的 AI 圈，\n我替你守着。',
  '最好的推理，\n发生在睡醒以后。',
  '明天的日报八点出刊，\n你九点看也不迟。',
  '合上屏幕吧，\n梦里没有上下文窗口。',
  '再看一条就睡——\n这句话今晚你说过几次了？',
];

const CN_NUM = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
export function cnClock(d) {
  const hh = d.getHours();
  const mm = d.getMinutes();
  const h = hh === 2 ? '两' : CN_NUM[hh] || String(hh);
  let m;
  if (mm === 0) m = '整';
  else if (mm < 10) m = '零' + CN_NUM[mm];
  else if (mm < 20) m = '十' + (mm % 10 ? CN_NUM[mm % 10] : '');
  else m = CN_NUM[Math.floor(mm / 10)] + '十' + (mm % 10 ? CN_NUM[mm % 10] : '');
  return { h, m };
}

export function fillNight(line, d) {
  const { h, m } = cnClock(d);
  return line.replace('{h}', h).replace('{m}', m);
}

/** 一个月前的同一天（月底取该月最后一天）。 */
function monthAgo(d) {
  const last = new Date(d.getFullYear(), d.getMonth(), 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() - 1, Math.min(d.getDate(), last));
}

export function initFun(full, glance) {
  const host = () => (getMode() === 'full' ? full : glance);
  let evaluated = false;
  let monthTimer = 0;
  let monthBusy = false;

  const seenNow = () => ({ at: Date.now(), daily: daily.state.data ? daily.state.data.date : null, hotTop: hot.state.data && hot.state.data.items[0] ? hot.state.data.items[0].id : null });
  const markSeen = () => {
    if (!evaluated) return;
    const prev = store.get('seen') || {};
    const cur = seenNow();
    store.set('seen', { at: cur.at, daily: cur.daily || prev.daily || null, hotTop: cur.hotTop || prev.hotTop || null });
  };

  // ---------- 留言条 ----------
  function buildNote(seen) {
    const away = Date.now() - seen.at;
    const lines = [];
    const fl = featured.state.data ? featured.state.data.list.filter((it) => it.publishedAt > seen.at) : [];
    fl.slice().sort((a, b) => (b.score || 0) - (a.score || 0) || b.publishedAt - a.publishedAt).slice(0, 2).forEach((it) => lines.push(it.title));
    const hd = hot.state.data;
    if (lines.length < 2 && hd && hd.items[0] && seen.hotTop && hd.items[0].id !== seen.hotTop) lines.push('热点榜首换成了「' + hd.items[0].title + '」');
    if (!lines.length) return null;
    const n = Math.max(1, Math.round(away / HOUR));
    const hrSeen = new Date(seen.at).getHours();
    const hrNow = getNow().getHours();
    const slept = away >= 4 * HOUR && (hrSeen >= 21 || hrSeen < 4) && hrNow >= 4 && hrNow < 13;
    const span = n >= 48 ? Math.round(n / 24) + ' 天' : n + ' 个小时';
    return { head: (slept ? '你睡着的 ' : '你离开的 ') + span + '里——', lines: lines.slice(0, 2), tail: slept ? '早安' : '欢迎回来' };
  }

  async function checkReturn() {
    evaluated = false;
    const t0 = Date.now();
    const seen = store.get('seen');
    if (!seen || t0 - seen.at < HOUR) {
      evaluated = true;
      markSeen();
      return;
    }
    await whenFeedsFresh(t0);
    if (!host().noteShown) {
      const note = buildNote(seen);
      if (note) host().showNote(note);
    }
    evaluated = true;
    markSeen();
  }

  // ---------- 深夜劝睡 ----------
  function nightLine() {
    const last = store.get('night:last');
    let i;
    do i = Math.floor(Math.random() * NIGHT_LINES.length);
    while (i === last && NIGHT_LINES.length > 1);
    store.set('night:last', i);
    return fillNight(NIGHT_LINES[i], getNow());
  }

  function checkNight() {
    const d = getNow();
    const inWindow = d.getHours() >= 1 && d.getHours() < 4;
    if (!inWindow && host().nightOn) return host().setNight(false);
    if (inWindow && !host().nightOn) {
      const key = 'night:' + dayKey(d);
      if (store.get(key)) return;
      store.set(key, true);
      host().setNight(true, nightLine());
    }
  }

  // ---------- 一个月前的今天 ----------
  function planFor(day) {
    let plan = store.get('month:plan');
    if (!plan || plan.day !== day) {
      plan = { day, at: 9 * 60 + Math.floor(Math.random() * 13 * 60) };
      store.set('month:plan', plan);
    }
    return plan;
  }

  async function flipMonth(manual = false, force = false) {
    if (monthBusy) return;
    if (host().monthShown) return manual ? host().showMonth(false) : undefined;
    monthBusy = true;
    const d = getNow();
    const agoDate = monthAgo(d);
    const md = (x) => pad2(x.getMonth() + 1) + '.' + pad2(x.getDate());
    try {
      const found = await findRecentIssue(agoDate, 7);
      if (found) host().showMonth(true, { date: md(found.d), iso: found.iso, title: found.rep.lead.title, missed: found.missed });
      else if (manual) host().showMonth(true, { date: md(agoDate), title: '', none: true });
      if (found || manual) {
        clearTimeout(monthTimer);
        if (!manual) monthTimer = setTimeout(() => host().showMonth(false), 30000);
      }
    } catch {
      if (manual) host().showMonth(true, { date: md(agoDate), title: '', none: true });
    } finally {
      monthBusy = false;
    }
    if (!manual && !force) store.set('month:done', dayKey(d));
  }

  full.onMonthBack = glance.onMonthBack = () => clearTimeout(monthTimer);
  document.addEventListener('nc:fold', () => flipMonth(true));

  function checkMonth() {
    const d = getNow();
    const day = dayKey(d);
    if (store.get('month:done') === day) return;
    const plan = planFor(day);
    if (d.getHours() * 60 + d.getMinutes() < plan.at) return;
    if (host().nightOn || host().monthShown) return;
    flipMonth(false);
  }

  onModeChange((mode) => {
    const from = mode === 'full' ? glance : full;
    const to = host();
    if (from.noteShown) {
      const n = from.noteData;
      from.hideNote(true);
      to.showNote(n, true);
    }
    if (from.nightOn) {
      const t = from.nightText;
      from.setNight(false, '', true);
      to.setNight(true, t, true);
    }
    if (from.monthShown) {
      const info = from.monthInfo;
      from.showMonth(false, undefined, true);
      to.showMonth(true, info, true);
    }
    if (mode === 'full') full.onShown();
    checkNight();
  });

  checkReturn();
  checkNight();

  return {
    tick() {
      markSeen();
      checkNight();
      checkMonth();
    },
    resume() {
      if (host().monthShown) host().showMonth(false, undefined, true);
      checkReturn();
      checkNight();
    },
    force: {
      note() {
        if (host().noteShown) return host().hideNote();
        const list = featured.state.data ? featured.state.data.list : [];
        const lines = list.slice(0, 2).map((it) => it.title);
        host().showNote({ head: '你睡着的 9 个小时里——', lines: lines.length ? lines : ['OpenAI 发了 GPT-6 Cyber', 'Google 发布 Omni 1.2 Flash'], tail: '早安' });
      },
      night() {
        if (host().nightOn) host().setNight(false);
        else host().setNight(true, nightLine());
      },
      month() {
        if (host().monthShown) host().showMonth(false);
        else flipMonth(false, true);
      },
    },
  };
}
