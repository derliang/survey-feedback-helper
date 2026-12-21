/** 長清單分頁（#338）：超過 threshold 列才分頁，每頁 size 列；頁碼超出範圍會夾回去。 */
export interface PageSlice {
  paged: boolean;
  page: number;
  pages: number;
  from: number;
  to: number;
}

export function pageSlice(total: number, page: number, size = 100, threshold = 200): PageSlice {
  if (total <= threshold) return { paged: false, page: 0, pages: 1, from: 0, to: total };
  const pages = Math.ceil(total / size);
  const p = Math.min(Math.max(0, page), pages - 1);
  return { paged: true, page: p, pages, from: p * size, to: Math.min(total, (p + 1) * size) };
}
