// 亮 / 暗主题：默认跟随系统（prefers-color-scheme），也可在宿主设置里手动指定。
// Lively 的内置网页引擎不会实时推送系统深浅色变化，有本机服务时挂长轮询实时同步。
import { HOST } from './env.js';
import { helperTheme, pingHelper } from './opener.js';

const mq = matchMedia('(prefers-color-scheme: dark)');
let pref = 'auto'; // auto | light | dark
let sys = null; // 本机服务查到的系统深浅色；无服务时为 null，退回 matchMedia
const listeners = new Set();

function apply() {
  const dark = pref === 'dark' || (pref === 'auto' && (sys ? sys === 'dark' : mq.matches));
  const next = dark ? 'dark' : 'light';
  const changed = document.documentElement.dataset.theme !== next;
  document.documentElement.dataset.theme = next;
  if (changed) listeners.forEach((fn) => fn(next));
}

mq.addEventListener?.('change', () => apply());

export function setThemePref(p) {
  pref = p;
  apply();
}

/** 每分钟补查一次，防止宿主没有触发 change 事件。 */
export function refreshTheme() {
  apply();
}

export const systemIsDark = () => (sys ? sys === 'dark' : mq.matches);
export const isDarkTheme = () => document.documentElement.dataset.theme === 'dark';
export const onThemeChange = (fn) => listeners.add(fn);

async function watchSys() {
  for (;;) {
    const t = await helperTheme(sys);
    if (t) {
      if (t !== sys) {
        sys = t;
        apply();
      }
    } else {
      await new Promise((r) => setTimeout(r, 5000));
      pingHelper();
    }
  }
}

if (HOST.useLocalHelper) setTimeout(watchSys, 1500);
