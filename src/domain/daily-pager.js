// 日报日期索引与翻页查表：简约版印纸日报、详细版卡片日报与「一个月前的今天」共用。
import { loadDailyIndex, loadDaily } from './feeds.js';
import { dayKey } from './format.js';

let cachedDates = null;

/** 获取近 30 期出刊日期列表（失败时不抛错，返回已有缓存或空数组）。 */
export async function ensureDailyDates() {
  if (cachedDates) return cachedDates;
  try {
    cachedDates = await loadDailyIndex();
  } catch {
    return [];
  }
  return cachedDates;
}

/** 根据当前已缓存的出刊日期列表，计算 date 的前一期（更早）与后一期（更新）。 */
export function adjacentDailyDates(date) {
  const dates = cachedDates || [];
  const i = dates.indexOf(date);
  return {
    prev: i >= 0 && i < dates.length - 1 ? dates[i + 1] : null,
    next: i > 0 ? dates[i - 1] : null,
  };
}

/**
 * 查找 targetDate 当天或往前最多 maxLookbackDays 天内最近一期的日报。
 * 优先用出刊日期索引本地查表，命中后只发 1 次日报请求，避免连撞 8 次 404。
 */
export async function findRecentIssue(targetDate, maxLookbackDays = 7) {
  const targetIso = dayKey(targetDate);
  const minDate = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate() - maxLookbackDays);
  const minIso = dayKey(minDate);

  const dates = await ensureDailyDates();
  if (dates.length > 0) {
    const oldest = dates[dates.length - 1];
    const hit = dates.find((d) => d <= targetIso && d >= minIso);
    if (hit) {
      const rep = await loadDaily(hit);
      if (rep && rep.lead && rep.lead.title) {
        const dt = new Date(+hit.slice(0, 4), +hit.slice(5, 7) - 1, +hit.slice(8, 10));
        return { d: dt, iso: hit, rep, missed: hit !== targetIso };
      }
    }
    // 索引已经覆盖到查找下界之外且没有命中：这几天确实没出刊，无需再逐天试探
    if (oldest <= minIso) return null;
  }

  // 兜底（例如整月满勤 31 期导致近 30 期索引差 1 天，或索引接口临时未拿到）
  for (let i = 0; i <= maxLookbackDays; i++) {
    const d = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate() - i);
    const iso = dayKey(d);
    const rep = await loadDaily(iso);
    if (rep && rep.lead && rep.lead.title) return { d, iso, rep, missed: i > 0 };
  }
  return null;
}
