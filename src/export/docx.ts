// Word（docx）輸出器：版面規則與 PDF 一致（固定行高、固定欄寬、關閉寡行控制與中英自動間距、圖片段落用最小行高）。
// 字型用系統字型（見 src/fonts/word-fonts.ts），不內嵌。
// 多欄、標題區、摘要數字列、稱讚提示卡都用表格排版；Word 做不到的效果（圓角頁框、圓角底色）見 src/editor/word.ts 的標示。
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { wordFontFor } from '../fonts/word-fonts';
import { imageMime } from './image';
import { CELL_FILL, cellLineH, contentWidth, GEO, HERO_FILL, normalizeDoc, pageOf, PLAIN, TONES, type Block, type ColumnsBlock, type DocModel, BAR_LEGEND_H, BAR_MARK, KPI, kpiWidths, RUN, STACK, QUOTE, quoteCount, quoteRows, quoteText, inkOn, WINNER, SIGN, TAG, winnerRows, quoteRowEstimate } from './model';

const docxType = (b: Uint8Array): 'jpg' | 'png' => (imageMime(b) === 'image/jpeg' ? 'jpg' : 'png');

const tw = (pt: number) => Math.round(pt * 20);
const col = (h: string) => h.slice(1).toUpperCase();

/** Word 要在 settings.xml 開 displayBackgroundShape 才會顯示頁面背景色；docx 套件沒提供，打包後補上。 */
function enableBackground(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes);
  const f = files['word/settings.xml'];
  if (!f) return bytes;
  let xml = strFromU8(f);
  if (xml.includes('displayBackgroundShape')) return bytes;
  // schema 順序：displayBackgroundShape 在 zoom 之後、其他設定之前
  const m = /<w:zoom[^>]*\/>/.exec(xml);
  xml = m ? xml.replace(m[0], `${m[0]}<w:displayBackgroundShape/>`) : xml.replace(/(<w:settings[^>]*>)/, '$1<w:displayBackgroundShape/>');
  files['word/settings.xml'] = strToU8(xml);
  return zipSync(files);
}

export async function renderDocx(rawDoc: DocModel, opts: { fontName?: string } = {}): Promise<Uint8Array> {
  const doc = normalizeDoc(rawDoc);
  const D = await import('docx');
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, ImageRun, Footer, Header, AlignmentType, WidthType, LineRuleType, HeightRule, VerticalAlign, ShadingType, TableLayoutType, BorderStyle, PageNumber, LevelFormat, PageOrientation, PageBorderDisplay, PageBorderOffsetFrom, TabStopType } = D;
  const FONT = opts.fontName ?? wordFontFor('auto');
  const font = { name: FONT, eastAsia: FONT, ascii: FONT, hAnsi: FONT };
  const P = pageOf(doc);
  const landscape = P.w > P.h;
  const lineH = doc.lineH;
  const deco = doc.deco;
  const base = { widowControl: false, autoSpaceEastAsianText: false };
  type Node = InstanceType<typeof Paragraph> | InstanceType<typeof Table>;
  const children: Node[] = [];
  const aligns = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT };
  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const noBorders = { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder, insideHorizontal: noBorder, insideVertical: noBorder };
  const cellNoBorders = { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder };
  const emptyPara = (pt = 2) => new Paragraph({ ...base, spacing: { line: tw(pt), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: [new TextRun({ text: '', font, size: 2 })] });
  type RunProps = Omit<NonNullable<ConstructorParameters<typeof TextRun>[0]> & object, 'text' | 'break'>;
  /** 文字裡的換行要變成 Word 的換行（<w:br/>）；TextRun 直接塞 \n 會被 Word 當成空白（#292）。 */
  const runs = (text: string, props: RunProps) =>
    text
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((t, i) => new TextRun({ ...props, text: t, ...(i > 0 ? { break: 1 } : {}) }));
  /** 表格儲存格的最後一個元素必須是段落。 */
  const ensureEnd = (nodes: Node[]) => {
    if (nodes.length === 0 || nodes[nodes.length - 1] instanceof Table) nodes.push(emptyPara());
    return nodes;
  };
  const scaledW = (ws: number[], w: number) => {
    const sum = ws.reduce((a, c) => a + c, 0);
    return Math.abs(sum - w) < 0.5 || sum === 0 ? ws : ws.map((x) => (x * w) / sum);
  };
  const colWidths = (b: ColumnsBlock, w: number): number[] => {
    const n = b.cols.length;
    const gap = b.gap ?? GEO.colGap;
    const weights = b.widths && b.widths.length === n ? b.widths : b.cols.map(() => 1);
    const sum = weights.reduce((a, c) => a + c, 0) || 1;
    return weights.map((wt) => ((w - gap * (n - 1)) * wt) / sum);
  };
  /** 單格表格（標題區、提示卡）：底色＋可選左側色條。 */
  const boxTable = (w: number, fill: string, barColor: string | undefined, paras: Node[], padPt: number, cantSplit = true) =>
    new Table({
      width: { size: tw(w), type: WidthType.DXA },
      columnWidths: [tw(w)],
      layout: TableLayoutType.FIXED,
      borders: noBorders,
      rows: [
        new TableRow({
          cantSplit,
          children: [
            new TableCell({
              width: { size: tw(w), type: WidthType.DXA },
              shading: { type: ShadingType.CLEAR, fill: col(fill), color: 'auto' },
              margins: { top: tw(padPt), bottom: tw(padPt), left: tw(padPt), right: tw(padPt) },
              borders: barColor ? { ...cellNoBorders, left: { style: BorderStyle.SINGLE, size: GEO.calloutBar * 8, color: col(barColor) } } : cellNoBorders,
              children: ensureEnd(paras),
            }),
          ],
        }),
      ],
    });

  const blockNodes = (b: Block, w: number): Node[] => {
    const out: Node[] = [];
    const sp = (pt: number) => {
      if (pt > 0) out.push(emptyPara(pt));
    };
    if (b.type !== 'pagebreak') sp(b.before ?? 0);
    if (b.type === 'heading' || b.type === 'text') {
      const lh = b.type === 'heading' ? Math.round(b.size * 1.5) : lineH;
      out.push(
        new Paragraph({
          ...base,
          keepNext: b.type === 'heading' || !!b.keepNext, // 標題與下一段同頁，與 PDF 一致
          spacing: { line: tw(lh), lineRule: LineRuleType.EXACT, before: 0, after: tw(b.after ?? 0) },
          ...(b.bg ? { shading: { type: ShadingType.CLEAR, fill: col(b.bg), color: 'auto' }, indent: { left: tw(GEO.textPad), right: tw(GEO.textPad) } } : {}),
          children: runs(b.text, { font, size: b.size * 2, bold: b.type === 'heading', color: col(b.color ?? '#222222') }),
        }),
      );
    } else if (b.type === 'bullets') {
      b.items.forEach((item, i) =>
        out.push(
          new Paragraph({
            ...base,
            numbering: { reference: 'dot', level: 0 },
            spacing: { line: tw(lineH), lineRule: LineRuleType.EXACT, before: 0, after: tw(i === b.items.length - 1 ? (b.after ?? 0) : 3) },
            children: runs(item, { font, size: b.size * 2, color: '222222' }),
          }),
        ),
      );
    } else if (b.type === 'table') {
      const widths = scaledW(b.widths, w);
      const padX = b.padX ?? GEO.cellPadX;
      const rule = (size: number, c: string) => ({ style: BorderStyle.SINGLE, size, color: col(c) });
      const cell = (txt: string, i: number, fill: string, c: string, bld: boolean, isHeader: boolean) =>
        new TableCell({
          ...(b.plain ? { borders: { top: noBorder, left: noBorder, right: noBorder, bottom: isHeader ? rule(12, PLAIN.ink) : rule(4, PLAIN.rule) } } : {}),
          width: { size: tw(widths[i] ?? 0), type: WidthType.DXA },
          shading: { type: ShadingType.CLEAR, fill: col(fill), color: 'auto' },
          verticalAlign: VerticalAlign.CENTER,
          // Word 的列高另外加上下留白；素面表固定列高要和 PDF 一樣，上下留白歸零（文字靠垂直置中）
          margins: { top: b.plain ? 0 : tw(GEO.cellPadY), bottom: b.plain ? 0 : tw(GEO.cellPadY), left: tw(padX), right: tw(padX) },
          children: [
            new Paragraph({
              ...base,
              alignment: aligns[b.align?.[i] ?? (i === 0 ? 'left' : 'center')],
              // 儲存格內換行用與 PDF 相同的行高；列高改為「最小值」讓長題目、長姓名可以長高（#290）
              spacing: { line: tw(cellLineH(b.size)), lineRule: LineRuleType.EXACT, before: 0, after: 0 },
              children: runs(txt, { font, size: b.size * 2, bold: bld, color: col(c) }),
            }),
          ],
        });
      const row = (cells: string[], fill: string, c: string, bld: boolean, isHeader = false, ri = -1) =>
        new TableRow({
          height: { value: tw(b.rowH), rule: HeightRule.ATLEAST },
          cantSplit: true,
          tableHeader: isHeader,
          children: cells.map((t, i) => {
            const mark = b.marks?.[ri]?.[i];
            return cell(t, i, mark ? CELL_FILL[mark] : b.plain ? '#ffffff' : fill, b.plain ? (isHeader ? PLAIN.head : PLAIN.ink) : c, bld || mark === 'best', isHeader);
          }),
        });
      const bd = { style: BorderStyle.SINGLE, size: 4, color: 'C9D6E3' };
      out.push(
        new Table({
          width: { size: tw(widths.reduce((a, c) => a + c, 0)), type: WidthType.DXA },
          columnWidths: widths.map(tw),
          layout: TableLayoutType.FIXED,
          borders: b.plain ? noBorders : { top: bd, bottom: bd, left: bd, right: bd, insideHorizontal: bd, insideVertical: bd },
          rows: [
            row(b.header, '#1f4e79', '#ffffff', true, true), // 表頭跨頁重複
            ...b.rows.map((r, ri) => {
              const emph = b.emphasisRows?.includes(ri) ?? false;
              return row(r, emph ? '#dce8f4' : ri % 2 ? '#f2f6fa' : '#ffffff', '#222222', emph, false, ri);
            }),
          ],
        }),
      );
      sp(b.after ?? 0);
    } else if (b.type === 'pagebreak') {
      out.push(new Paragraph({ ...base, pageBreakBefore: true, spacing: { line: tw(2), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: [new TextRun({ text: '', font, size: 2 })] }));
    } else if (b.type === 'rule') {
      out.push(
        new Paragraph({
          ...base,
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: col(b.color ?? '#c9d6e3'), space: 0 } },
          spacing: { line: tw(2), lineRule: LineRuleType.EXACT, before: 0, after: tw(b.after ?? 0) },
          children: [new TextRun({ text: '', font, size: 2 })],
        }),
      );
    } else if (b.type === 'image') {
      const k = Math.min(1, w / b.w);
      out.push(
        new Paragraph({
          ...base,
          // 圖片段落不能用固定行高，Word 會把圖裁掉；改用最小行高
          spacing: { before: 0, after: 0, line: tw(b.h * k), lineRule: LineRuleType.AT_LEAST },
          children: [new ImageRun({ type: docxType(b.png), data: b.png, transformation: { width: (b.w * k) / 0.75, height: (b.h * k) / 0.75 } })],
        }),
      );
      sp(b.after ?? 0);
    } else if (b.type === 'hero') {
      const size = b.size ?? 22;
      const c = col(b.color ?? '#ffffff');
      const paras: Node[] = [
        new Paragraph({ ...base, spacing: { line: tw(Math.round(size * 1.5)), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: runs(b.title, { font, size: size * 2, bold: true, color: c }) }),
      ];
      if (b.subtitle)
        paras.push(new Paragraph({ ...base, spacing: { line: tw(GEO.heroSubLh), lineRule: LineRuleType.EXACT, before: tw(4), after: 0 }, children: runs(b.subtitle, { font, size: GEO.heroSubSize * 2, color: c }) }));
      out.push(boxTable(w, b.fill ?? HERO_FILL, undefined, paras, GEO.heroPad));
      sp(b.after ?? 0);
    } else if (b.type === 'stats') {
      const n = Math.max(1, b.cards.length);
      const cw = w / n;
      const gapB = { style: BorderStyle.SINGLE, size: GEO.statsGap * 4, color: 'FFFFFF' }; // 白色粗框線當欄距
      out.push(
        new Table({
          width: { size: tw(w), type: WidthType.DXA },
          columnWidths: b.cards.map(() => tw(cw)),
          layout: TableLayoutType.FIXED,
          borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder, insideHorizontal: noBorder, insideVertical: gapB },
          rows: [
            new TableRow({
              cantSplit: true,
              height: { value: tw(GEO.statsH), rule: HeightRule.EXACT },
              children: b.cards.map(
                (it) =>
                  new TableCell({
                    width: { size: tw(cw), type: WidthType.DXA },
                    shading: { type: ShadingType.CLEAR, fill: col(b.fill ?? '#fff1de'), color: 'auto' },
                    verticalAlign: VerticalAlign.CENTER,
                    children: [
                      new Paragraph({ ...base, alignment: AlignmentType.CENTER, spacing: { line: tw(32), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: [new TextRun({ text: it.value, font, size: GEO.statsValueSize * 2, bold: true, color: col(b.color ?? HERO_FILL) })] }),
                      new Paragraph({ ...base, alignment: AlignmentType.CENTER, spacing: { line: tw(18), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: [new TextRun({ text: it.label, font, size: GEO.statsLabelSize * 2, color: '66554A' })] }),
                    ],
                  }),
              ),
            }),
          ],
        }),
      );
      sp(b.after ?? 0);
    } else if (b.type === 'kpis') {
      // 一列表格：卡片與欄距交錯。Word 沒有圓角，改直角（5.6）
      const widths = kpiWidths(b.cards, w);
      const zero = { top: 0, bottom: 0, left: 0, right: 0 };
      const edge = { style: BorderStyle.SINGLE, size: 6, color: col('#ead9c3') };
      const line = (t: string, lh: number, size: number, ink: string, bld = false) =>
        new Paragraph({ ...base, spacing: { line: tw(lh), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: runs(t, { font, size: size * 2, bold: bld, color: col(ink) }) });
      const cells: InstanceType<typeof TableCell>[] = [];
      const grid: number[] = [];
      b.cards.forEach((c, i) => {
        const children = [line(c.label, KPI.labelLh, KPI.labelSize, RUN.color), line(c.value, KPI.valueLh, c.main ? KPI.mainSize : KPI.valueSize, c.main ? HERO_FILL : PLAIN.ink, true)];
        if (c.note) children.push(line(c.note, KPI.noteLh, KPI.noteSize, RUN.color));
        cells.push(
          new TableCell({
            width: { size: tw(widths[i]!), type: WidthType.DXA },
            margins: { top: tw(KPI.padY), bottom: tw(KPI.padY), left: tw(KPI.padX), right: tw(KPI.padX) },
            borders: c.main ? cellNoBorders : { top: edge, bottom: edge, left: edge, right: edge },
            shading: { type: ShadingType.CLEAR, fill: col(c.main ? '#ffecd2' : '#ffffff'), color: 'auto' },
            children,
          }),
        );
        grid.push(tw(widths[i]!));
        if (i < b.cards.length - 1) {
          cells.push(new TableCell({ width: { size: tw(KPI.gap), type: WidthType.DXA }, margins: zero, borders: cellNoBorders, children: [emptyPara()] }));
          grid.push(tw(KPI.gap));
        }
      });
      out.push(new Table({ width: { size: tw(w), type: WidthType.DXA }, columnWidths: grid, layout: TableLayoutType.FIXED, borders: noBorders, rows: [new TableRow({ cantSplit: true, children: cells })] }));
      sp(b.after ?? 0);
    } else if (b.type === 'stack') {
      out.push(
        new Paragraph({
          ...base,
          spacing: { line: tw(STACK.legendLh), lineRule: LineRuleType.EXACT, before: 0, after: tw(4) },
          keepNext: true,
          children: b.segments.flatMap((s) => [new TextRun({ text: '■ ', font, size: STACK.legendSize * 2, color: col(s.color) }), new TextRun({ text: `${s.label}\u3000`, font, size: STACK.legendSize * 2, color: col(RUN.color) })]),
        }),
      );
      const total = b.segments.reduce((a, s) => a + s.count, 0) || 1;
      const parts = b.segments.filter((s) => s.count > 0).map((s) => ({ ...s, w: (w * s.count) / total }));
      const zero = { top: 0, bottom: 0, left: 0, right: 0 };
      const gapB = { style: BorderStyle.SINGLE, size: STACK.gap * 8, color: 'FFFFFF' };
      if (parts.length)
        out.push(
          new Table({
            width: { size: tw(w), type: WidthType.DXA },
            columnWidths: parts.map((s) => tw(s.w)),
            layout: TableLayoutType.FIXED,
            borders: { ...noBorders, insideVertical: gapB },
            rows: [
              new TableRow({
                cantSplit: true,
                height: { value: tw(STACK.h), rule: HeightRule.EXACT },
                children: parts.map((s) => {
                  const label = `${Math.round((s.count / total) * 100)}%`;
                  // 段太窄就不寫字（百分比約 6.5pt 一個字）
                  const fits = label.length * STACK.size * 0.6 + 4 <= s.w;
                  return new TableCell({
                    width: { size: tw(s.w), type: WidthType.DXA },
                    margins: zero,
                    shading: { type: ShadingType.CLEAR, fill: col(s.color), color: 'auto' },
                    verticalAlign: VerticalAlign.CENTER,
                    children: [new Paragraph({ ...base, alignment: AlignmentType.CENTER, spacing: { line: tw(14), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: [new TextRun({ text: fits ? label : '', font, size: STACK.size * 2, bold: true, color: col(inkOn(s.color)) })] })],
                  });
                }),
              }),
            ],
          }),
        );
      sp(b.after ?? 0);
    } else if (b.type === 'winners') {
      const half = (w - WINNER.gap) / 2;
      const zero = { top: 0, bottom: 0, left: 0, right: 0 };
      const line = (t: string, lh: number, size: number, ink: string, bld = false) =>
        new Paragraph({ ...base, alignment: AlignmentType.CENTER, spacing: { line: tw(lh), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: runs(t, { font, size: size * 2, bold: bld, color: col(ink) }) });
      const card = (c: { label: string; name: string; note: string }, width: number) =>
        new TableCell({
          width: { size: tw(width), type: WidthType.DXA },
          margins: { top: tw(WINNER.padY), bottom: tw(WINNER.padY), left: tw(WINNER.padX), right: tw(WINNER.padX) },
          borders: cellNoBorders,
          shading: { type: ShadingType.CLEAR, fill: col(WINNER.fill), color: 'auto' },
          children: [line(c.label, WINNER.labelLh, WINNER.labelSize, RUN.color), line(c.name, WINNER.nameLh, WINNER.nameSize, HERO_FILL, true), line(c.note, WINNER.noteLh, WINNER.noteSize, RUN.color)],
        });
      const blank = (width: number) => new TableCell({ width: { size: tw(width), type: WidthType.DXA }, margins: zero, borders: cellNoBorders, children: [emptyPara()] });
      winnerRows(b.cards).forEach((row, ri) => {
        if (ri > 0) sp(WINNER.gap);
        const one = b.cards.length === 1;
        const cells = one ? [card(row[0]!, w)] : [card(row[0]!, half), blank(WINNER.gap), row[1] ? card(row[1], half) : blank(half)];
        const grid = one ? [w] : [half, WINNER.gap, half];
        out.push(new Table({ width: { size: tw(w), type: WidthType.DXA }, columnWidths: grid.map(tw), layout: TableLayoutType.FIXED, borders: noBorders, rows: [new TableRow({ cantSplit: true, children: cells })] }));
      });
      sp(b.after ?? 0);
    } else if (b.type === 'signatures') {
      const n = Math.max(1, b.labels.length);
      const cw = (w - SIGN.gap * (n - 1)) / n;
      const top = { style: BorderStyle.SINGLE, size: 6, color: col(PLAIN.ink) };
      const cells: InstanceType<typeof TableCell>[] = [];
      const grid: number[] = [];
      b.labels.forEach((t, i) => {
        cells.push(new TableCell({ width: { size: tw(cw), type: WidthType.DXA }, margins: { top: tw(SIGN.lineGap), bottom: 0, left: 0, right: 0 }, borders: { ...cellNoBorders, top }, children: [new Paragraph({ ...base, spacing: { line: tw(SIGN.lh), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: [new TextRun({ text: t, font, size: SIGN.size * 2, color: col(RUN.color) })] })] }));
        grid.push(tw(cw));
        if (i < n - 1) {
          cells.push(new TableCell({ width: { size: tw(SIGN.gap), type: WidthType.DXA }, borders: cellNoBorders, children: [emptyPara()] }));
          grid.push(tw(SIGN.gap));
        }
      });
      out.push(new Table({ width: { size: tw(w), type: WidthType.DXA }, columnWidths: grid, layout: TableLayoutType.FIXED, borders: noBorders, rows: [new TableRow({ cantSplit: true, children: cells })] }));
      sp(b.after ?? 0);
    } else if (b.type === 'quotes') {
      const half = (w - QUOTE.gap) / 2;
      const edge = { style: BorderStyle.SINGLE, size: 6, color: col(QUOTE.edge) };
      const box = { top: edge, bottom: edge, left: edge, right: edge };
      const cellOf = (it: { text: string; count: number }, width: number, span = 1) =>
        new TableCell({
          width: { size: tw(width), type: WidthType.DXA },
          columnSpan: span,
          margins: { top: tw(QUOTE.padY), bottom: tw(QUOTE.padY), left: tw(QUOTE.padX), right: tw(QUOTE.padX) },
          borders: box,
          shading: { type: ShadingType.CLEAR, fill: 'FFFFFF', color: 'auto' },
          children: [
            new Paragraph({
              ...base,
              spacing: { line: tw(QUOTE.lh), lineRule: LineRuleType.EXACT, before: 0, after: 0 },
              // 次數靠右對齊
              ...(it.count > 1 ? { tabStops: [{ type: TabStopType.RIGHT, position: tw(width - QUOTE.padX * 2) }] } : {}),
              children: [...runs(quoteText(it.text), { font, size: QUOTE.size * 2, color: col(PLAIN.ink) }), ...(it.count > 1 ? [new TextRun({ text: `\t${quoteCount(it.count)}`, font, size: QUOTE.size * 2, bold: true, color: col(HERO_FILL) })] : [])],
            }),
          ],
        });
      const gapCell = () => new TableCell({ width: { size: tw(QUOTE.gap), type: WidthType.DXA }, margins: { top: 0, bottom: 0, left: 0, right: 0 }, borders: cellNoBorders, children: [emptyPara()] });
      const isHalf = (it: { text: string; count: number }) => quoteRows([it, { text: '', count: 1 }], w).length === 1;
      // 每列自成一個表格，列與列之間用空段落當間距
      for (const row of quoteRows(b.quotes, w)) {
        const two = row.length === 2 || isHalf(row[0]!);
        const cells = two ? [cellOf(row[0]!, half), gapCell(), row[1] ? cellOf(row[1], half) : new TableCell({ width: { size: tw(half), type: WidthType.DXA }, borders: cellNoBorders, children: [emptyPara()] })] : [cellOf(row[0]!, w)];
        const grid = two ? [half, QUOTE.gap, half] : [w];
        out.push(new Table({ width: { size: tw(w), type: WidthType.DXA }, columnWidths: grid.map(tw), layout: TableLayoutType.FIXED, borders: noBorders, rows: [new TableRow({ cantSplit: quoteRowEstimate(row, w) <= P.h - P.mt - P.mb, children: cells })] }));
        sp(QUOTE.gap);
      }
      sp(b.after ?? 0);
    } else if (b.type === 'bars') {
      // 外層一列三欄（名稱｜橫條｜數值）；橫條是欄內的一列小表格，用兩格底色畫出比例
      const noteW = b.noteW ?? 0;
      const barW = w - b.labelW - b.valueW - noteW - GEO.barGap * 2;
      const zero = { top: 0, bottom: 0, left: 0, right: 0 };
      const para = (t: string, bld: boolean, ink: string = PLAIN.ink, tag?: string) => new Paragraph({ ...base, spacing: { line: tw(14), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: [new TextRun({ text: t, font, size: 21, bold: bld, color: col(ink) }), ...(tag ? [new TextRun({ text: ` ${tag}`, font, size: TAG.size * 2, bold: true, color: col(TAG.color) })] : [])] });
      const plainCell = (width: number, children: Node[]) => new TableCell({ width: { size: tw(width), type: WidthType.DXA }, margins: zero, borders: cellNoBorders, verticalAlign: VerticalAlign.CENTER, children: ensureEnd(children) });
      const bar = (ratio: number, fill: string, mark?: number) => {
        const clamp = (v: number) => barW * Math.max(0, Math.min(1, v));
        const fw = clamp(ratio);
        // 刻線是一格 2pt 寬的底色，插在條的對應位置，前後兩段照原本的底色切開
        const at = mark === undefined ? null : Math.max(0, Math.min(barW - 2, clamp(mark) - 1));
        const seg = (from: number, to: number) => [
          { w: Math.max(0, Math.min(to, fw) - from), fill },
          { w: Math.max(0, to - Math.max(from, fw)), fill: '#efe8dc' },
        ];
        const parts = (at === null ? seg(0, barW) : [...seg(0, at), { w: 2, fill: BAR_MARK }, ...seg(at + 2, barW)]).filter((s) => s.w >= 0.5);
        return new Table({
          width: { size: tw(barW), type: WidthType.DXA },
          columnWidths: parts.map((s) => tw(s.w)),
          layout: TableLayoutType.FIXED,
          borders: noBorders,
          rows: [
            new TableRow({
              height: { value: tw(GEO.barH), rule: HeightRule.EXACT },
              children: parts.map((s) => new TableCell({ width: { size: tw(s.w), type: WidthType.DXA }, margins: zero, borders: cellNoBorders, shading: { type: ShadingType.CLEAR, fill: col(s.fill), color: 'auto' }, children: [emptyPara(1)] })),
            }),
          ],
        });
      };
      const widths = [b.labelW + GEO.barGap, barW + GEO.barGap, b.valueW, ...(noteW ? [noteW] : [])];
      if (b.legend) out.push(new Paragraph({ ...base, spacing: { line: tw(BAR_LEGEND_H), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: [new TextRun({ text: b.legend, font, size: 18, color: col(PLAIN.head) })] }));
      out.push(
        new Table({
          width: { size: tw(w), type: WidthType.DXA },
          columnWidths: widths.map(tw),
          layout: TableLayoutType.FIXED,
          borders: noBorders,
          rows: b.rows.map(
            (r) => new TableRow({ cantSplit: true, height: { value: tw(GEO.barRow), rule: HeightRule.ATLEAST }, children: [plainCell(widths[0]!, [para(r.label, false, PLAIN.ink, r.tag)]), plainCell(widths[1]!, [bar(r.ratio, r.color ?? b.color, r.mark)]), plainCell(widths[2]!, [para(r.text, true)]), ...(noteW ? [plainCell(widths[3]!, [para(r.note ?? '', true, r.noteColor ?? PLAIN.head)])] : [])] }),
          ),
        }),
      );
      sp(b.after ?? 0);
    } else if (b.type === 'callout') {
      const t = TONES[b.tone];
      const paras: Node[] = [];
      if (b.title) paras.push(new Paragraph({ ...base, spacing: { line: tw(GEO.calloutTitleLh), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: runs(b.title, { font, size: GEO.calloutSize * 2, bold: true, color: col(t.ink) }) }));
      paras.push(new Paragraph({ ...base, spacing: { line: tw(lineH), lineRule: LineRuleType.EXACT, before: 0, after: 0 }, children: runs(b.text, { font, size: GEO.calloutSize * 2, color: '222222' }) }));
      // 估計的高度超過一頁時允許跨頁拆開（不然 Word 會把超出的部分裁掉），與 PDF 的分段畫法一致（#291）
      const iw = w - GEO.calloutBar - GEO.calloutPad * 2;
      const estLines = b.text.split('\n').reduce((a, para) => a + Math.max(1, Math.ceil([...para].reduce((x, ch) => x + (ch.charCodeAt(0) < 0x2e80 ? 0.55 : 1), 0) * GEO.calloutSize / iw)), 0);
      const estH = GEO.calloutPad * 2 + (b.title ? GEO.calloutTitleLh : 0) + estLines * lineH;
      out.push(boxTable(w, t.fill, t.bar, paras, GEO.calloutPad, estH <= P.h - P.mt - P.mb));
      sp(b.after ?? 0);
    } else {
      // 多欄：無框線的一列表格，欄與欄之間用空白欄當欄距
      const ws = colWidths(b, w);
      const gap = b.gap ?? GEO.colGap;
      const cells: InstanceType<typeof TableCell>[] = [];
      const grid: number[] = [];
      const zero = { top: 0, bottom: 0, left: 0, right: 0 };
      b.cols.forEach((c, i) => {
        const nodes = ensureEnd(c.flatMap((x) => blockNodes(x, ws[i]!)));
        cells.push(new TableCell({ width: { size: tw(ws[i]!), type: WidthType.DXA }, margins: zero, borders: cellNoBorders, children: nodes }));
        grid.push(tw(ws[i]!));
        if (i < b.cols.length - 1) {
          cells.push(new TableCell({ width: { size: tw(gap), type: WidthType.DXA }, margins: zero, borders: cellNoBorders, children: [emptyPara()] }));
          grid.push(tw(gap));
        }
      });
      out.push(new Table({ width: { size: tw(w), type: WidthType.DXA }, columnWidths: grid, layout: TableLayoutType.FIXED, borders: noBorders, rows: [new TableRow({ children: cells })] }));
      sp(b.after ?? 0);
    }
    return out;
  };

  for (const b of doc.blocks) children.push(...blockNodes(b, contentWidth(P)));

  const gray = '8A97A5';
  const footer = new Footer({
    children: [
      new Paragraph({
        ...base,
        spacing: { line: tw(14), lineRule: LineRuleType.EXACT, before: 0, after: 0 },
        children: [
          new TextRun({ text: `${doc.footerText}｜第 `, font, size: 18, color: gray }),
          new TextRun({ children: [PageNumber.CURRENT], font, size: 18, color: gray }),
          new TextRun({ text: ' 頁，共 ', font, size: 18, color: gray }),
          new TextRun({ children: [PageNumber.TOTAL_PAGES], font, size: 18, color: gray }),
          new TextRun({ text: ' 頁', font, size: 18, color: gray }),
        ],
      }),
    ],
  });

  // 頁首：左邊文字、右邊 Logo（Word 沒有逐頁固定位置的圖，所以放頁首，見 wordNotes）
  const headerRuns: InstanceType<typeof TextRun | typeof ImageRun>[] = [];
  if (deco?.headerText) headerRuns.push(new TextRun({ text: deco.headerText, font, size: 18, color: gray }));
  if (deco?.logo) {
    const hh = Math.min(deco.logo.h, P.mt - 24),
      ww = deco.logo.w * (hh / deco.logo.h);
    headerRuns.push(new TextRun({ text: '\t', font }), new ImageRun({ type: docxType(deco.logo.png), data: deco.logo.png, transformation: { width: ww / 0.75, height: hh / 0.75 } }));
  }
  // 頁首列（5.42 B）：無框兩欄表格加底線，左右太長各自換行
  const runHeader = () => {
    const cw = contentWidth(P);
    const right = [new TextRun({ text: deco!.headerRight!, font, size: RUN.size * 2, color: col(RUN.color) }), ...headerRuns.slice(deco!.headerText ? 1 : 0)];
    const cell = (width: number, align: (typeof AlignmentType)[keyof typeof AlignmentType], children: typeof headerRuns) =>
      new TableCell({
        width: { size: tw(width), type: WidthType.DXA },
        margins: { top: 0, bottom: tw(3), left: 0, right: 0 },
        verticalAlign: VerticalAlign.BOTTOM,
        borders: { ...cellNoBorders, bottom: { style: BorderStyle.SINGLE, size: 6, color: col(RUN.rule) } },
        children: [new Paragraph({ ...base, alignment: align, spacing: { line: tw(deco!.logo ? 14 : RUN.lh), lineRule: deco!.logo ? LineRuleType.AT_LEAST : LineRuleType.EXACT, before: 0, after: 0 }, children })],
      });
    return new Header({
      children: [
        new Table({
          width: { size: tw(cw), type: WidthType.DXA },
          columnWidths: [tw(cw * 0.55), tw(cw * 0.45)],
          layout: TableLayoutType.FIXED,
          borders: noBorders,
          rows: [new TableRow({ children: [cell(cw * 0.55, AlignmentType.LEFT, [new TextRun({ text: deco!.headerText ?? '', font, size: RUN.size * 2, color: col(RUN.color) })]), cell(cw * 0.45, AlignmentType.RIGHT, right)] })],
        }),
        emptyPara(2),
      ],
    });
  };
  const header = deco?.headerRight !== undefined ? runHeader() : headerRuns.length
    ? new Header({
        children: [
          new Paragraph({
            ...base,
            tabStops: [{ type: TabStopType.RIGHT, position: tw(contentWidth(P)) }],
            spacing: { line: tw(Math.max(14, Math.min(deco?.logo?.h ?? 0, P.mt - 24) + 2)), lineRule: LineRuleType.AT_LEAST, before: 0, after: 0 },
            children: headerRuns,
          }),
        ],
      })
    : undefined;

  const fr = deco?.frame;
  const pageBorder = fr ? { style: BorderStyle.SINGLE, size: Math.max(2, Math.min(96, Math.round(fr.width * 8))), color: col(fr.color), space: 18 } : undefined;

  const d = new Document({
    title: doc.title,
    creator: '問卷回饋小幫手',
    ...(deco?.background ? { background: { color: col(deco.background) } } : {}),
    styles: { default: { document: { run: { font, size: 22, language: { value: 'zh-TW', eastAsia: 'zh-TW' } }, paragraph: { spacing: { before: 0, after: 0 } } } } },
    numbering: {
      config: [
        {
          reference: 'dot',
          levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: tw(14), hanging: tw(14) } }, run: { font, color: '1F4E79' } } }],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            // docx 套件在橫式時會自行對調寬高，所以一律給直式尺寸
            size: { width: tw(Math.min(P.w, P.h)), height: tw(Math.max(P.w, P.h)), orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
            margin: { top: tw(P.mt), bottom: tw(P.mb), left: tw(P.mx), right: tw(P.mx), footer: tw(P.footerFromBottom), header: tw(deco?.headerRight !== undefined ? Math.max(14, P.mt - RUN.ruleGap - RUN.lh - 3) : deco?.logo ? 14 : P.mt * 0.4) },
            ...(pageBorder
              ? {
                  borders: {
                    pageBorders: { display: PageBorderDisplay.ALL_PAGES, offsetFrom: PageBorderOffsetFrom.PAGE },
                    pageBorderTop: pageBorder,
                    pageBorderBottom: pageBorder,
                    pageBorderLeft: pageBorder,
                    pageBorderRight: pageBorder,
                  },
                }
              : {}),
          },
        },
        ...(header ? { headers: { default: header } } : {}),
        footers: { default: footer },
        children,
      },
    ],
  });
  const bytes = new Uint8Array(await Packer.toArrayBuffer(d));
  return deco?.background ? enableBackground(bytes) : bytes;
}
