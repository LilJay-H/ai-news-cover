// 外链与本机服务桥接：必须真正用系统默认浏览器打开，并且拉到前台。
// 1) 本机服务在线：请求 127.0.0.1（只放行 https://aihot.news/）
// 2) 不在线：在点击当下同步调用 window.open（不能放在 await 之后，否则会被浏览器当弹窗拦截）
import { HOST } from './env.js';
import { isAllowedLink } from '../domain/format.js';

let helperUp = false;
let pinging = false;

export const helperIsUp = () => helperUp;

export async function pingHelper() {
  if (!HOST.useLocalHelper) return false;
  if (pinging) return helperUp;
  pinging = true;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 1500);
    await fetch(HOST.helperBase + '/ping', { mode: 'no-cors', signal: ctl.signal });
    clearTimeout(timer);
    helperUp = true;
  } catch {
    helperUp = false;
  } finally {
    pinging = false;
  }
  return helperUp;
}

/** 向本机服务查询系统应用模式：'dark' | 'light'；不在线返回 null。
 *  传入 wait（当前主题）时是长轮询：系统主题一变立刻返回，最多挂 25 秒。 */
export async function helperTheme(wait) {
  if (!HOST.useLocalHelper || !helperUp) return null;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30000);
    const r = await fetch(HOST.helperBase + '/theme' + (wait ? '?wait=' + wait : ''), { signal: ctl.signal });
    clearTimeout(timer);
    const t = (await r.text()).trim();
    return t === 'dark' || t === 'light' ? t : null;
  } catch {
    return null;
  }
}

// 全局节流：800ms 内的第二次打开直接忽略（不论网址），防止一次点按开出两个标签
let lastOpenAt = -Infinity;

export function openExternal(url) {
  if (!HOST.canOpenLink) return false;
  if (!isAllowedLink(url)) return false;
  const now = performance.now();
  if (now - lastOpenAt < 800) return false;
  lastOpenAt = now;
  if (HOST.isPlash) {
    // 普通的 <a target=_blank>：在点击的同一瞬间同步触发，由 Plash 接手
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.append(a);
    a.click();
    a.remove();
    return true;
  }
  if (!helperUp) {
    const w = window.open(url, '_blank'); // 同步调用，保住“用户点击”条件
    if (w) w.opener = null;
    pingHelper(); // 顺便重新探测，刚启动的话下次就走本机服务
    return true;
  }
  // 用 cors 模式带上 Origin（服务端要求 /open 必带来源）；失败不置 helperUp=false，只重新探测一次
  fetch(HOST.helperBase + '/open?url=' + encodeURIComponent(url)).catch(() => {
    pingHelper();
  });
  return true;
}

/** 各板块在 AIHOT 网站上的地址。 */
export const BOARD = {
  featured: 'https://aihot.news/',
  hot: 'https://aihot.news/hot',
};
