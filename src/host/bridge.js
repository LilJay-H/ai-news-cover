// 宿主属性与暂停事件桥接：统一接入自带桌面宿主、Lively Wallpaper、Wallpaper Engine。
// 保持 window.livelyPropertyListener 与 window.wallpaperPropertyListener 完全兼容，确保远程热更新无缝衔接旧版桌面程序。

import { HOST } from './env.js';

const THEMES = ['auto', 'light', 'dark'];

// 网页 → 自带桌面宿主：告诉宿主当前纸面底色（WebView2 自带的 postMessage，不走本机端口）。
// 宿主用它设置 WebView2 的默认底色，休眠醒来、网页还没画出第一帧时露出来的颜色和纸色一致。
// 旧版宿主没有接收方，消息会被忽略；Lively / WE 里不发。
// body 的底色有 1.5 秒过渡（换深浅色、劝睡），立刻读到的是过渡起点，所以过渡结束时再报一次终值。
let lastBg = '';
let watching = false;
export function reportBackground() {
  if (!HOST.isDesktopHost) return;
  const wv = window.chrome && window.chrome.webview;
  if (!wv || !document.body) return;
  if (!watching) {
    watching = true;
    document.body.addEventListener('transitionend', (e) => {
      if (e.target === document.body && e.propertyName === 'background-color') reportBackground();
    });
  }
  const bg = getComputedStyle(document.body).backgroundColor;
  if (!bg || bg === lastBg) return;
  lastBg = bg;
  try {
    wv.postMessage('bg:' + bg);
  } catch {
    /* 宿主不收就算了 */
  }
}

export function mountHostBridge({ presets, onPreset, onTheme, onDev, onPause }) {
  const applyAccent = (hex) => {
    if (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex)) {
      document.documentElement.style.setProperty('--accent', hex);
    }
  };

  // Lively 与自带桌面宿主共用接口
  window.livelyPropertyListener = function (name, val) {
    if (name === 'preset' && presets[val]) onPreset(presets[val].id);
    if (name === 'theme') onTheme(THEMES[val] || 'auto');
    if (name === 'dev') onDev(!!val);
    if (name === 'accent') applyAccent(val);
  };

  window.livelyWallpaperPlaybackChanged = function (data) {
    try {
      const d = typeof data === 'string' ? JSON.parse(data) : data;
      onPause(!!d.IsPaused);
    } catch {
      /* 忽略格式错误 */
    }
  };

  // Wallpaper Engine 属性面板与暂停事件
  window.wallpaperPropertyListener = {
    applyUserProperties(p) {
      if (p.preset && presets[+p.preset.value]) onPreset(presets[+p.preset.value].id);
      if (p.theme) onTheme(THEMES[+p.theme.value] || 'auto');
      if (p.dev) onDev(!!p.dev.value);
      if (p.accent && typeof p.accent.value === 'string') {
        const c = p.accent.value.split(' ').map((x) => Math.round(Math.min(1, Math.max(0, parseFloat(x))) * 255));
        if (c.length === 3 && c.every((n) => Number.isFinite(n))) {
          applyAccent('#' + c.map((n) => n.toString(16).padStart(2, '0')).join(''));
        }
      }
    },
    setPaused(isPaused) {
      onPause(!!isPaused);
    },
  };
}
