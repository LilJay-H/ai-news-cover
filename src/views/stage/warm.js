// 开机空闲预热：分小批提前加载与排版中文字体分片，并在屏外用真实详情/卡片样板节点预排，消除首次点开卡顿。
import { featured, hot, daily } from '../../domain/feeds.js';
import quotes from '../../../assets/quotes.json';
import { NIGHT_LINES } from '../ambient/fun.js';
import { warmGlanceExpand } from '../glance/expand-swap.js';
import { buildDetailProbe } from '../glance/paper-layer.js';
import { buildCardProbe } from '../full/card-panel.js';
import { getMode, flushAllViews } from './preset.js';
import { isAnyOpen } from './open.js';

const FONTS = ['600 20px "Noto Serif SC Variable"', '400 14px "Noto Sans SC Variable"'];
const COMMON =
  '的一是不了人我在有他这中大来上国个到说们为子和你地出道也时年得就那要下以生会自着去之过家学对可她里后小么心多天而能好都然没日于起还发成事只作当想看文无开手十用主行方又如前所本见经头面公同三已老从动两长知民样现分将外但身些与高意进把法此实回二理美点月明其种声全工话儿者向情部正名定女问力机给等几很第相体物者比间被应使其被次什入安新平化最重产业公司技术数据模型智能开发布推出使用能力研究团队平台用户服务企业市场投资融资发表报告系统功能产品更新版本支持已经目前同时表示认为可以通过进行包括提供实现提升降低增长达到约万亿元美国中国日本欧洲开源闭源训练推理评测基准性能参数规模成本价格免费订阅接口应用场景工具代码程序软件硬件芯片算力显卡服务器云端本地部署集成生态伙伴合作收购上市估值轮融资亿美元人民币百分之倍增降低安全隐私监管政策法规合规风险漏洞攻击防护事件调查声明回应报道消息来源官方网站社区论坛视频图像语音文本生成理解搜索助手智能体代理编程写作翻译设计创意教育医疗金融制造汽车机器人自动驾驶科学数学物理生物化学论文实验结果方法问题解决方案优化改进创新突破挑战机会趋势未来今天昨天明天早上晚上凌晨小时分钟秒周月年季度';
const done = new Set();
let pending = [];
let timer = 0;

const WEIGHTS = [400, 500, 600, 700];
const FAMS = ['Noto Serif SC Variable', 'Noto Sans SC Variable'];
function shapeOnce(chunk) {
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;left:-99999px;top:0;width:2000px;visibility:hidden;pointer-events:none;contain:layout style;';
  for (const fam of FAMS)
    for (const w of WEIGHTS) {
      const sp = document.createElement('span');
      sp.style.cssText = `font-family:"${fam}";font-weight:${w};font-size:18px;`;
      sp.textContent = chunk;
      box.append(sp);
    }
  document.body.append(box);
  void box.offsetHeight;
  box.remove();
}

function pump() {
  timer = 0;
  const chunk = pending.splice(0, 24).join('');
  if (chunk) {
    Promise.all(FONTS.map((f) => document.fonts.load(f, chunk)))
      .then(() => shapeOnce(chunk))
      .catch(() => {});
  }
  if (pending.length) schedule();
}
function schedule() {
  if (timer) return;
  timer = setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(pump, { timeout: 800 }) : pump()), 60);
}
export function warmText(text) {
  if (!document.fonts || !document.fonts.load) return;
  for (const ch of String(text)) {
    if (ch.codePointAt(0) > 0x2e7f && !done.has(ch)) {
      done.add(ch);
      pending.push(ch);
    }
  }
  if (pending.length) schedule();
}

export const warmLeft = () => pending.length + (timer ? 1 : 0);

export function warmFonts() {
  window.__ncWarmLeft = warmLeft;
  warmText(JSON.stringify(quotes.quotes));
  warmText(NIGHT_LINES.join(''));
  for (const f of [featured, hot, daily]) f.subscribe((s) => s.data && warmText(JSON.stringify(s.data)));
  warmText(COMMON);
}

const stage = document.getElementById('stage');
const shaped = new Set();
const jobs = [];
let jobTimer = 0;

function busy() {
  return isAnyOpen() || stage.classList.contains('morph') || stage.classList.contains('paused') || document.hidden;
}
function runJob() {
  jobTimer = 0;
  if (busy()) return void (jobs.length && scheduleJob(1500));
  const job = jobs.shift();
  try {
    job && job();
  } catch {
    /* 预热失败不影响使用 */
  }
  if (jobs.length) scheduleJob(120);
}
function scheduleJob(ms = 120) {
  if (jobTimer) return;
  jobTimer = setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(runJob, { timeout: 2500 }) : runJob()), ms);
}

/** 同步把另一种版式与简约版铺开排一遍再立刻还原，中间不画任何一帧。 */
function layoutPass() {
  flushAllViews();
  const cur = stage.dataset.mode;
  const other = cur === 'full' ? 'glance' : 'full';
  stage.dataset.mode = other;
  void stage.offsetHeight;
  stage.dataset.mode = cur;
  void stage.offsetHeight;
  if (getMode() === 'glance') {
    warmGlanceExpand();
  }
}

function probeItem(it, withBody) {
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;left:-99999px;top:0;visibility:hidden;pointer-events:none;contain:layout style;';
  box.append(buildDetailProbe(it, withBody), buildCardProbe(it, withBody));
  document.body.append(box);
  void box.offsetHeight;
  box.remove();
}

function queueItems() {
  for (const it of featured.state.data ? featured.state.data.list : []) {
    if (shaped.has('f' + it.id)) continue;
    shaped.add('f' + it.id);
    jobs.push(() => probeItem(it, true));
  }
  for (const it of hot.state.data ? hot.state.data.items : []) {
    if (shaped.has('h' + it.id)) continue;
    shaped.add('h' + it.id);
    jobs.push(() => probeItem(it, false));
  }
  if (jobs.length) scheduleJob(400);
}

export function warmLayout() {
  setTimeout(() => {
    jobs.push(layoutPass);
    queueItems();
    scheduleJob(300);
  }, 2500);
  featured.subscribe(() => jobs.length < 200 && queueItems());
  hot.subscribe(() => jobs.length < 200 && queueItems());
}
