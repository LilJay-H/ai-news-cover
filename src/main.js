import './styles.css';
import './install.css';
import { HOST, IS_WEB } from './host/env.js';
import { mountHostBridge } from './host/bridge.js';
import { openExternal, pingHelper } from './host/opener.js';
import { setThemePref, refreshTheme, onThemeChange } from './host/theme.js';
import { mountScale } from './core/scale.js';
import { onTapDelegate } from './core/dom.js';
import { startFeeds, pauseFeeds, resumeFeeds } from './domain/feeds.js';
import './views/masthead/clock.js';
import { now } from './views/masthead/clock-source.js';
import { updatePaperTint } from './views/masthead/paper-tint.js';
import './views/glance/columns.js';
import { tickMini } from './views/glance/mini-clock.js';
import './views/full/full-view.js';
import { PRESETS, setPreset, refreshMode, onModeChange, getMode } from './views/stage/preset.js';
import { closeAll } from './views/stage/open.js';
import { morphMode } from './views/stage/morph.js';
import { warmFonts, warmLayout } from './views/stage/warm.js';
import { initFun } from './views/ambient/fun.js';
import { createGlanceFun } from './views/ambient/glance-fun.js';
import { mountDev, setDevVisible } from './views/ambient/dev.js';
import { mountInstall, registerSW } from './views/ambient/install.js';

const stage = document.getElementById('stage');
const clock = document.querySelector('nc-clock');
const quote = document.querySelector('nc-quote');
const featuredEl = document.querySelector('nc-featured');
const full = document.querySelector('nc-full');

mountScale([stage, document.getElementById('overlay')], {
  centered: HOST.centeredStage,
  onChange: () => refreshMode(),
});

// 外链：所有带 data-href 的元素点了都交给 openExternal（创意工坊模式由 HOST.canOpenLink 与 CSS 统一禁用）
onTapDelegate(document, '[data-href]', (el, e) => {
  e.preventDefault();
  if (!HOST.canOpenLink) return;
  openExternal(el.dataset.href);
});

onThemeChange(() => updatePaperTint(now()));
updatePaperTint(now());

const fun = initFun(full, createGlanceFun());

// 切版式：两种风格的弹层都收掉；详细版里不显示的时钟停掉涨水动画（静置不耗 CPU）
let paused = false;
onModeChange((mode, animate) => {
  closeAll();
  if (mode === 'full') {
    clock.pause();
    full.onShown();
  } else if (!paused) {
    if (animate) clock.fill(240);
    else clock.resume();
  }
  if (animate) {
    stage.classList.add('booted');
    morphMode(mode);
  }
});

// ---- 每分钟：时间、水位、晨昏纸色、“N 分钟前”、名言 ----
let minuteTimer = 0;
let lastTick = Date.now();
function tick() {
  if (Date.now() - lastTick > 3 * 60000) resumeFeeds();
  lastTick = Date.now();
  const t = now();
  clock.update(t);
  quote.update(true);
  full.update(t);
  fun.tick();
  tickMini(t);
  refreshTheme();
  updatePaperTint(t);
  pingHelper();
  featuredEl.updateTimes();
  minuteTimer = setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
}

// ---- 暂停 / 恢复（全屏应用遮挡、屏幕关闭） ----
function setPaused(p) {
  if (p === paused) return;
  paused = p;
  if (p) {
    pauseFeeds();
    clock.pause();
    clearTimeout(minuteTimer);
    stage.classList.add('paused');
  } else {
    stage.classList.remove('paused');
    lastTick = Date.now();
    resumeFeeds();
    if (getMode() === 'glance') clock.resume();
    fun.resume();
    tick();
  }
}

document.addEventListener('visibilitychange', () => setPaused(document.hidden));
addEventListener('online', () => !paused && resumeFeeds());

mountHostBridge({
  presets: PRESETS,
  onPreset: (id) => setPreset(id),
  onTheme: (t) => setThemePref(t),
  onDev: (on) => setDevVisible(on),
  onPause: setPaused,
});

// ---- 开机 ----
async function boot() {
  try {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
  } catch {
    /* 字体 API 不可用就直接开 */
  }
  full.fitQuote();
  startFeeds();
  warmFonts();
  warmLayout();
  requestAnimationFrame(() => {
    stage.classList.add('on');
    clock.fill(500);
    if (getMode() === 'full') {
      clock.pause();
      full.playBoot();
    }
    minuteTimer = setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
    // 进场只播一次：最后一个 .e 的 --d 加上 rise 的 0.6s 之后加 booted，
    // 之后元素因为重新显示（休眠唤醒、切版式、display 切换）也不会再从下往上浮一遍
    setTimeout(() => stage.classList.add('booted'), lastRiseDelay() + 600);
  });
}

function lastRiseDelay() {
  let max = 1000;
  for (const el of stage.querySelectorAll('.e')) {
    const d = parseFloat(getComputedStyle(el).getPropertyValue('--d'));
    if (d > max) max = d;
  }
  return max;
}

mountDev({
  clock,
  quote,
  full,
  fun,
  replay() {
    stage.classList.remove('on', 'booted');
    void stage.offsetWidth;
    requestAnimationFrame(() => {
      stage.classList.add('on');
      clock.fill(500);
      if (getMode() === 'full') {
        clock.pause();
        full.playBoot();
      }
    });
  },
});

if (IS_WEB) {
  mountInstall();
  registerSW();
}
pingHelper();
boot();
