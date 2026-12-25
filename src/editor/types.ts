// 編輯器的範本模型：可編輯、可序列化、含條件與欄位；輸出前由 compile 轉成輸出器讀的 DocModel。
// 長度單位 pt，顏色 #rrggbb。純函式模組，不碰瀏覽器 API（lint 會擋）。

export type ReportVersion = 'teacher' | 'student' | 'parent';

/** 條件顯示：葉節點看變數或版本；not／all／any 組合。 */
export type Condition =
  | { kind: 'version'; is: ReportVersion[] }
  | { kind: 'var'; name: string; op: 'nonEmpty' | 'empty' | 'eq' | 'neq' | 'gt' | 'lt'; value?: string | number }
  | { kind: 'not'; cond: Condition }
  | { kind: 'all' | 'any'; conds: Condition[] };

interface Base {
  id: string;
  /** 編輯器清單上顯示的名稱（沒有就用類型名）。 */
  label?: string;
  /** 沒有條件就一律顯示。 */
  when?: Condition;
  before?: number;
  after?: number;
}
export interface HeadingEB extends Base {
  kind: 'heading';
  text: string;
  size: number;
  color?: string;
}
export interface TextEB extends Base {
  kind: 'text';
  text: string;
  size: number;
  color?: string;
  /** 底色（編輯器與 PDF 用；Word 見 wordNotes）。 */
  bg?: string;
}
export interface BulletsEB extends Base {
  kind: 'bullets';
  /** 資料來源槽（例如 praise），由應用層提供項目；沒有槽就用 items。 */
  slot?: string;
  items: string[];
  size: number;
}
/** 由統計資料填入的區塊：表格、圖表、留言區、老師評語。slot 決定資料，props 傳給應用層的槽解析函式。 */
export interface DataEB extends Base {
  kind: 'data';
  slot: string;
  dataKind: 'table' | 'chart' | 'comments' | 'teacherComment';
  chartType?: string;
  /** 圖表顏色；空 = 用設計系統預設。 */
  colors?: string[];
  /** 比較線（例如班級平均）。 */
  compareLine?: boolean;
}
export interface ImageEB extends Base {
  kind: 'image';
  /** 圖片參照（資料夾內檔名或 asset id）；位元組由應用層提供。 */
  src: string;
  w: number;
  h: number;
  /** Logo 另標，方便頁面設定一次換。 */
  isLogo?: boolean;
}
export interface DividerEB extends Base {
  kind: 'divider';
}
export interface PageBreakEB extends Base {
  kind: 'pageBreak';
}
export interface ColumnsEB extends Base {
  kind: 'columns';
  cols: EBlock[][];
}
/** 進階區塊：標題區（色塊＋大標＋副標）。 */
export interface HeroEB extends Base {
  kind: 'hero';
  title: string;
  subtitle: string;
  fill?: string;
}
/** 摘要數字列可選的數字；rank（全班名次）在學生版與家長版自動隱藏。 */
export type StatKey = 'mine' | 'classMean' | 'rank' | 'count' | 'median' | 'sd';
export const STAT_KEYS: Record<StatKey, { label: string; varName: string }> = {
  mine: { label: '我的平均', varName: '平均分' },
  classMean: { label: '班級平均', varName: '班級平均' },
  rank: { label: '全班名次', varName: '全班名次' },
  count: { label: '回收份數', varName: '回收份數' },
  median: { label: '中位數', varName: '中位數' },
  sd: { label: '標準差（母體）', varName: '標準差' },
};
/** 進階區塊：摘要數字列。數字由統計結果帶入，變數沒有值的格子略過。 */
export interface StatsEB extends Base {
  kind: 'stats';
  items: StatKey[];
  /** 每列幾格。 */
  perRow: number;
  fill?: string;
}
/** 進階區塊：稱讚或提示卡片（左側色條）；有 slot 時內容由統計帶入。 */
export interface CalloutEB extends Base {
  kind: 'callout';
  tone: 'praise' | 'hint' | 'quote' | 'teacher' | 'next';
  title: string;
  text: string;
  slot?: string;
}
/** 進階區塊：自評對照表（他評與自評的落差），由統計帶入；沒有自評資料就略過。 */
export interface CompareEB extends Base {
  kind: 'compare';
}
export type EBlock = HeadingEB | TextEB | BulletsEB | DataEB | ImageEB | DividerEB | PageBreakEB | ColumnsEB | HeroEB | StatsEB | CalloutEB | CompareEB;
export type EBlockKind = EBlock['kind'];
/**
 * 全部區塊種類的單一來源（#289）：由 `Record<EBlockKind, …>` 推導，新增種類時漏列會直接編譯失敗。
 * 範本清理（library.ts）、加入面板等處都從這裡取，不要各自另列清單。
 */
const KIND_SET: Record<EBlockKind, true> = {
  heading: true,
  text: true,
  bullets: true,
  data: true,
  image: true,
  divider: true,
  pageBreak: true,
  columns: true,
  hero: true,
  stats: true,
  callout: true,
  compare: true,
};
export const BLOCK_KINDS: readonly EBlockKind[] = Object.keys(KIND_SET) as EBlockKind[];
export const isBlockKind = (v: unknown): v is EBlockKind => typeof v === 'string' && Object.hasOwn(KIND_SET, v);
/** 進階區塊的種類（加入面板分「基本」「進階」兩組）。 */
export const ADVANCED_KINDS: EBlockKind[] = ['hero', 'stats', 'callout', 'compare'];
/** 顏色欄位一律 #rrggbb（匯入的範本與覆寫都要驗證，避免奇怪的值流進 HTML／Word 輸出）。 */
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

export interface PageSpec {
  size: 'A4' | 'A5' | 'Letter';
  orientation: 'portrait' | 'landscape';
  /** 邊界（pt）：左右、上、下。 */
  mx: number;
  mt: number;
  mb: number;
  /** 頁面背景色；undefined = 白。 */
  background?: string;
  /** 頁框；undefined = 無。 */
  frame?: { color: string; width: number; rounded: boolean };
  headerText?: string;
  /** 有填就把頁首改成左右兩端＋細線（個人回饋單的頁首列）。 */
  headerRight?: string;
  footerText: string;
  logoSrc?: string;
}

export interface EditorTemplate {
  id: string;
  name: string;
  /** 內建範本不可改；第一次修改時複製成「我的範本」。 */
  builtin: boolean;
  /** 複製自哪一份內建範本（恢復預設用）。 */
  basedOn?: string;
  /** 套用的問卷類型（範本庫分類用）。 */
  forKind: 'feedback' | 'opinion' | 'vote';
  page: PageSpec;
  lineH: number;
  blocks: EBlock[];
}

export const PAGE_SIZES: Record<PageSpec['size'], { w: number; h: number }> = {
  A4: { w: 595.28, h: 841.89 },
  A5: { w: 419.53, h: 595.28 },
  Letter: { w: 612, h: 792 },
};

/** 區塊的顯示名稱。 */
export const KIND_NAMES: Record<EBlockKind, string> = {
  heading: '標題',
  text: '文字',
  bullets: '條列',
  data: '統計資料',
  image: '圖片',
  divider: '分隔線',
  pageBreak: '分頁',
  columns: '多欄',
  hero: '標題區',
  stats: '摘要數字列',
  callout: '稱讚提示',
  compare: '自評對照表',
};

/** 圖表類型：長條、對照條、分布、堆疊。沒設定或不認得就是對照條（原本一律的畫法）。 */
export type ChartKind = 'bar' | 'compare' | 'dist' | 'stacked';
export const CHART_KINDS: readonly ChartKind[] = ['bar', 'compare', 'dist', 'stacked'];
export const asChartKind = (t: string | undefined): ChartKind => ((CHART_KINDS as readonly string[]).includes(t ?? '') ? (t as ChartKind) : 'compare');
/** 一張圖的辨識鍵（類型、參考線、顏色）：同一位學生同一組設定只畫一次，編譯時用同一把鍵取圖。 */
export const chartKey = (b: { chartType?: string | undefined; compareLine?: boolean | undefined; colors?: string[] | undefined }): string =>
  `${asChartKind(b.chartType)}|${b.compareLine ? 1 : 0}|${(b.colors ?? []).join(',')}`;
