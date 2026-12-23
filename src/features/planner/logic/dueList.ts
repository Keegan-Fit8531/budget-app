import type { ISODate } from '../../../core/dates';
import { byDay } from '../../../core/order';
import type { Due } from '../../../engine/plan';

/** The payments due by day. With `least`: the first days only, whole ones, until there are that many payments, so a day's total is always all of its payments. */
export function dueDays(dues: readonly Due[], least = Infinity): [ISODate, Due[]][] {
  let n = 0;
  return byDay(dues).filter(([, day]) => { const show = n < least; n += day.length; return show; });
}
