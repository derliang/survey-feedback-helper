import { extra } from '../strings-extra';
import type { PageSlice } from '../paging';

/** 長清單的換頁列（#338）：沒超過門檻就什麼都不顯示。 */
export function Pager({ pg, total, onPage, testId }: { pg: PageSlice; total: number; onPage: (page: number) => void; testId: string }) {
  if (!pg.paged) return null;
  return (
    <div class="btn-row" data-testid={testId}>
      <button class="btn secondary small" type="button" disabled={pg.page === 0} onClick={() => onPage(pg.page - 1)}>
        {extra().roster.prevPage}
      </button>
      <span class="hint" aria-live="polite">
        {extra().roster.pageInfo(pg.from + 1, pg.to, total)}
      </span>
      <button class="btn secondary small" type="button" disabled={pg.page >= pg.pages - 1} onClick={() => onPage(pg.page + 1)}>
        {extra().roster.nextPage}
      </button>
    </div>
  );
}
