// 随时间微变的纸色与窗光：清晨清透、正午基准米白、傍晚微暖琥珀、夜间静谧台灯感。
// 只在浅色模式（且非凌晨劝睡）下设置根元素 CSS 变量，每分钟更新一次，零动画开销。
import { isDarkTheme } from '../../host/theme.js';
import { now as getNow } from './clock-source.js';
import { reportBackground } from '../../host/bridge.js';

// 四个全天锚点：时刻（分钟）、纸色 RGB、卡片底色 RGB、窗光角度与光束/光晕 RGBA
const ANCHORS = [
  { at: 420, paper: [244, 239, 230], card: [252, 250, 245], deg: 108, beam: [255, 247, 228, 0.52], glow: [255, 238, 210, 0.4] }, // 07:00 清晨
  { at: 750, paper: [242, 237, 227], card: [251, 248, 242], deg: 118, beam: [255, 244, 214, 0.55], glow: [255, 232, 196, 0.45] }, // 12:30 正午（基准色）
  { at: 1080, paper: [239, 231, 218], card: [249, 244, 235], deg: 132, beam: [255, 228, 186, 0.58], glow: [255, 212, 162, 0.48] }, // 18:00 傍晚
  { at: 1350, paper: [236, 228, 214], card: [246, 240, 230], deg: 140, beam: [255, 232, 194, 0.36], glow: [255, 218, 172, 0.34] }, // 22:30 夜晚
];

const lerp = (a, b, t) => a + (b - a) * t;
const rgbHex = (a, b, t) =>
  '#' +
  [0, 1, 2]
    .map((i) => Math.round(lerp(a[i], b[i], t)).toString(16).padStart(2, '0'))
    .join('');
const rgbaStr = (a, b, t) =>
  `rgba(${Math.round(lerp(a[0], b[0], t))}, ${Math.round(lerp(a[1], b[1], t))}, ${Math.round(lerp(a[2], b[2], t))}, ${lerp(a[3], b[3], t).toFixed(3)})`;

let lastKey = '';

function clearOverrides() {
  if (!lastKey) return;
  lastKey = '';
  const st = document.documentElement.style;
  st.removeProperty('--paper');
  st.removeProperty('--card');
  st.removeProperty('--light');
}

export function updatePaperTint(d = getNow()) {
  applyTint(d);
  reportBackground(); // 纸色（含深浅色、劝睡切换）每次更新后都告诉宿主当前底色
}

function applyTint(d) {
  const root = document.documentElement;
  if (isDarkTheme() || root.classList.contains('night')) {
    clearOverrides();
    return;
  }
  const m = d.getHours() * 60 + d.getMinutes();
  const n = ANCHORS.length;
  let i0 = n - 1;
  let i1 = 0;
  for (let i = 0; i < n; i++) {
    if (m >= ANCHORS[i].at) {
      i0 = i;
      i1 = (i + 1) % n;
    }
  }
  const a = ANCHORS[i0];
  const b = ANCHORS[i1];
  const span = (b.at - a.at + 1440) % 1440 || 1440;
  const dist = (m - a.at + 1440) % 1440;
  const u = 0.5 - 0.5 * Math.cos(Math.PI * (dist / span)); // 余弦平滑插值

  const paper = rgbHex(a.paper, b.paper, u);
  const card = rgbHex(a.card, b.card, u);
  const deg = Math.round(lerp(a.deg, b.deg, u));
  const beam = rgbaStr(a.beam, b.beam, u);
  const glow = rgbaStr(a.glow, b.glow, u);
  const key = `${paper}|${card}|${deg}|${beam}|${glow}`;
  if (key === lastKey) return;
  lastKey = key;

  const st = root.style;
  st.setProperty('--paper', paper);
  st.setProperty('--card', card);
  st.setProperty(
    '--light',
    `linear-gradient(${deg}deg, rgba(0, 0, 0, 0) 6%, ${beam} 20%, rgba(0, 0, 0, 0) 38%), radial-gradient(circle at 0% 0%, ${glow}, rgba(0, 0, 0, 0) 42%)`
  );
}
