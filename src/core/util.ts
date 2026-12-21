/** 小工具：不屬於任何統計主題的共用函式。 */

/** 把 value 加到 map 裡 key 對應的陣列尾端（沒有就先建立）；原地修改，不複製陣列。 */
export function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
