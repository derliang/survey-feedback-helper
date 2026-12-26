import { strings as S } from '../strings';

/** 雲端檔最後更新時間（台北時間）；不是今年才加年份，時間不明回空字串。 */
export function whenLong(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  // sv-SE 的格式固定是 2026-12-24 17:40
  const taipei = (x: Date) => x.toLocaleString('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'short' });
  const [day, time] = taipei(d).split(' ') as [string, string];
  const [y, m, dd] = day.split('-').map(Number) as [number, number, number];
  return S.cloud.guardWhen(taipei(new Date()).startsWith(String(y)) ? null : y, m, dd, time);
}
