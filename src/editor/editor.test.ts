import { describe, expect, it } from 'vitest';
import { builtinTemplates, SLOTS } from './builtin';
import { compile, type CompileContext } from './compile';
import { describeCondition, evalCondition } from './condition';
import { canRedo, canUndo, commit, createHistory, redo, undo } from './history';
import { ensureEditable, exportTemplate, importTemplate, referencedImages, resetToBuiltin, TemplateImportError } from './library';
import { blankBlock, dropBlock, duplicateBlock, findBlock, insertBlock, moveBlock, removeBlock, setColumnCount, setPage, updateBlock, walk } from './ops';
import { applyOverrides, countOverrides, listOverrides, setBlockOverride, setVarOverride, withoutBlockPart } from './overrides';
import { bundleBackup, EditorDataError, emptyEditorData, parseEditorData, serializeEditorData, unbundleBackup } from './project';
import { emptyLayers, resolveSettings, settingSources } from './settings';
import type { Condition, EBlock, EditorTemplate } from './types';
import { wordNotes } from './word';

let n = 0;
const gen = () => `t${++n}`;
const personal = (): EditorTemplate => builtinTemplates()[0]!;
const ids = (t: EditorTemplate) => t.blocks.map((b) => b.id);

const ctx = (extra: Partial<CompileContext> = {}): CompileContext => ({
  version: 'teacher',
  vars: { 姓名: '王小明', 事項: '分組報告', 班級: '301', 座號: 5, 平均分: '4.2', 班級平均: '3.9', 滿分: 5, 學校: '', 有各題: '1' },
  slot: () => [],
  ...extra,
});

describe('區塊操作', () => {
  it('插入、刪除、上下移不改原範本', () => {
    const t = personal();
    const before = ids(t);
    const b = blankBlock('text', 'new1');
    const t2 = insertBlock(t, b, 'p-title');
    expect(ids(t2)[2]).toBe('new1');
    expect(ids(t)).toEqual(before);
    expect(ids(insertBlock(t, b, null))[0]).toBe('new1');
    expect(ids(insertBlock(t, b)).at(-1)).toBe('new1');
    expect(ids(removeBlock(t2, 'new1'))).toEqual(before);
    expect(ids(moveBlock(t, 'p-sub', -1))[1]).toBe('p-sub');
    expect(moveBlock(t, 'p-kicker', -1)).toBe(t); // 邊界原樣回傳
    expect(moveBlock(t, 'nope', 1)).toBe(t);
  });
  it('拖曳排序放前或放後', () => {
    const t = personal();
    expect(ids(dropBlock(t, 'p-teacher', 'p-title', true))[1]).toBe('p-teacher');
    expect(ids(dropBlock(t, 'p-title', 'p-sub', false))[2]).toBe('p-title');
    expect(dropBlock(t, 'p-title', 'p-title', true)).toBe(t);
  });
  it('複製會換新 id，含多欄子區塊', () => {
    let t = personal();
    t = insertBlock(t, blankBlock('columns', 'col1'));
    t = insertBlock(t, blankBlock('text', 'in1'), undefined, { columnsId: 'col1', col: 1 });
    const d = duplicateBlock(t, 'col1', gen);
    const all: string[] = [];
    walk(d.blocks, (b) => all.push(b.id));
    expect(new Set(all).size).toBe(all.length);
    const copy = d.blocks.find((b) => b.kind === 'columns' && b.id !== 'col1');
    expect(copy && copy.kind === 'columns' && copy.cols[1]!.length).toBe(1);
  });
  it('多欄：欄數增減、內容併入最後一欄；不能把多欄拖進自己；區塊可搬進欄', () => {
    let t = insertBlock(personal(), blankBlock('columns', 'c'));
    t = insertBlock(t, blankBlock('text', 'a'), undefined, { columnsId: 'c', col: 0 });
    t = setColumnCount(t, 'c', 3);
    const c3 = findBlock(t, 'c');
    expect(c3?.kind === 'columns' && c3.cols.length).toBe(3);
    t = insertBlock(t, blankBlock('text', 'b'), undefined, { columnsId: 'c', col: 2 });
    t = setColumnCount(t, 'c', 2);
    const c2 = findBlock(t, 'c');
    expect(c2?.kind === 'columns' && c2.cols.map((x) => x.length)).toEqual([1, 1]);
    expect(dropBlock(t, 'c', 'a', true)).toBe(t);
    const moved = dropBlock(t, 'p-title', 'a', true);
    expect(findBlock(moved, 'p-title')).not.toBeNull();
    expect(moved.blocks.find((b) => b.id === 'p-title')).toBeUndefined();
  });
  it('updateBlock 不能改 kind 與 id；undefined 代表移除欄位', () => {
    const t = updateBlock(personal(), 'p-title', { text: '新標題', kind: 'text', id: 'x', color: undefined });
    const b = findBlock(t, 'p-title') as EBlock & { text: string; color?: string };
    expect(b.kind).toBe('heading');
    expect(b.text).toBe('新標題');
    expect('color' in b).toBe(false);
  });
  it('頁面設定', () => {
    const t = setPage(personal(), { size: 'A5', background: '#fff8e1', mx: 40 });
    expect(t.page).toMatchObject({ size: 'A5', background: '#fff8e1', mx: 40 });
    expect('background' in setPage(t, { background: undefined }).page).toBe(false);
  });
});

describe('復原／重做', () => {
  it('復原、重做、新動作清掉重做', () => {
    let h = createHistory(1);
    h = commit(h, 2);
    h = commit(h, 3);
    expect(canUndo(h)).toBe(true);
    h = undo(h);
    expect(h.present).toBe(2);
    expect(canRedo(h)).toBe(true);
    expect(redo(h).present).toBe(3);
    h = commit(h, 9);
    expect(canRedo(h)).toBe(false);
    expect(undo(undo(h)).present).toBe(1);
    expect(undo(undo(undo(h))).present).toBe(1);
  });
  it('同物件不記錄；同鍵連續輸入合併成一步；上限 100 步', () => {
    let h = createHistory({ a: 1 });
    expect(commit(h, h.present)).toBe(h);
    h = commit(h, { a: 2 }, 'type:b1');
    h = commit(h, { a: 3 }, 'type:b1');
    h = commit(h, { a: 4 }, 'type:b1');
    expect(undo(h).present).toEqual({ a: 1 });
    let g = createHistory(0);
    for (let i = 1; i <= 150; i++) g = commit(g, i);
    expect(g.past.length).toBe(100);
  });
});

describe('條件顯示', () => {
  const c = { version: 'parent' as const, vars: { 老師評語: '', 平均: '4.5', 名: '甲' } };
  it('版本與變數', () => {
    expect(evalCondition(undefined, c)).toBe(true);
    expect(evalCondition({ kind: 'version', is: ['teacher'] }, c)).toBe(false);
    expect(evalCondition({ kind: 'version', is: ['teacher', 'parent'] }, c)).toBe(true);
    expect(evalCondition({ kind: 'var', name: '老師評語', op: 'nonEmpty' }, c)).toBe(false);
    expect(evalCondition({ kind: 'var', name: '老師評語', op: 'empty' }, c)).toBe(true);
    expect(evalCondition({ kind: 'var', name: '沒有的', op: 'empty' }, c)).toBe(true);
    expect(evalCondition({ kind: 'var', name: '名', op: 'eq', value: '甲' }, c)).toBe(true);
    expect(evalCondition({ kind: 'var', name: '名', op: 'neq', value: '甲' }, c)).toBe(false);
    expect(evalCondition({ kind: 'var', name: '平均', op: 'gt', value: 4 }, c)).toBe(true);
    expect(evalCondition({ kind: 'var', name: '平均', op: 'lt', value: 4 }, c)).toBe(false);
    expect(evalCondition({ kind: 'var', name: '名', op: 'gt', value: 1 }, c)).toBe(false);
    expect(evalCondition({ kind: 'var', name: '沒有的', op: 'gt', value: 1 }, c)).toBe(false);
  });
  it('組合', () => {
    const t: Condition = { kind: 'version', is: ['parent'] };
    const f: Condition = { kind: 'version', is: ['teacher'] };
    expect(evalCondition({ kind: 'not', cond: f }, c)).toBe(true);
    expect(evalCondition({ kind: 'all', conds: [t, f] }, c)).toBe(false);
    expect(evalCondition({ kind: 'any', conds: [t, f] }, c)).toBe(true);
  });
  it('白話描述', () => {
    expect(describeCondition(undefined)).toBe('一律顯示');
    expect(describeCondition({ kind: 'version', is: ['teacher', 'parent'] })).toBe('只在教師版、家長版顯示');
    expect(describeCondition({ kind: 'var', name: '老師評語', op: 'nonEmpty' })).toBe('{老師評語} 有內容時顯示');
  });
});

describe('單一學生覆寫', () => {
  it('改文字、隱藏、換變數、逐項還原，範本不受影響', () => {
    const t = personal();
    let m = setBlockOverride({}, '301-5', 'p-intro', { patch: { text: '特別的一段話' } });
    m = setBlockOverride(m, '301-5', 'p-h1', { hidden: true });
    m = setVarOverride(m, '301-5', '姓名', '小明');
    expect(countOverrides(m['301-5'])).toBe(3);
    const applied = applyOverrides(t, m['301-5']);
    expect((findBlock(applied, 'p-intro') as { text: string }).text).toBe('特別的一段話');
    expect(findBlock(applied, 'p-h1')).toBeNull();
    expect((findBlock(t, 'p-intro') as { text: string }).text).not.toBe('特別的一段話');
    expect(listOverrides(t, m['301-5']).map((x) => x.what)).toEqual(['改了 text', '隱藏', '換了內容']);
    m = setBlockOverride(m, '301-5', 'p-intro', {});
    m = setBlockOverride(m, '301-5', 'p-h1', {});
    m = setVarOverride(m, '301-5', '姓名', undefined);
    expect(m).toEqual({});
  });
  it('同一區塊的隱藏與改字可分別還原，另一項保留', () => {
    let m = setBlockOverride({}, 's', 'p-intro', { hidden: true, patch: { text: '改過' } });
    const items = listOverrides(personal(), m.s);
    expect(items.map((x) => x.part)).toEqual(['hidden', 'patch']);
    m = setBlockOverride(m, 's', 'p-intro', withoutBlockPart(m.s!.blocks['p-intro'], 'hidden'));
    expect(m.s!.blocks['p-intro']).toEqual({ patch: { text: '改過' } });
    m = setBlockOverride(m, 's', 'p-intro', withoutBlockPart(m.s!.blocks['p-intro'], 'patch'));
    expect(m).toEqual({});
    expect(withoutBlockPart(undefined, 'hidden')).toEqual({});
  });
  it('只收允許的欄位（不能改 id／kind／條件）', () => {
    const m = setBlockOverride({}, 's', 'p-intro', { patch: { text: 'x', kind: 'heading', id: 'zz', when: undefined } });
    expect(Object.keys(m.s!.blocks['p-intro']!.patch!)).toEqual(['text']);
  });
  it('多欄裡的區塊也能被覆寫', () => {
    let t = insertBlock(personal(), blankBlock('columns', 'c'));
    t = insertBlock(t, blankBlock('text', 'in'), undefined, { columnsId: 'c', col: 0 });
    const a = applyOverrides(t, setBlockOverride({}, 's', 'in', { hidden: true }).s);
    expect(findBlock(a, 'in')).toBeNull();
  });
});

describe('三層設定', () => {
  it('後面的層蓋前面的，只蓋有設的欄位；標出來源', () => {
    const l = emptyLayers();
    l.global = { school: '某某國中', filenameRule: '{座號}_{姓名}' };
    l.byKind = { feedback: { version: 'student', filenameRule: '{班級}_{姓名}' } };
    l.run = { version: 'teacher', school: undefined };
    const r = resolveSettings(l, 'feedback');
    expect(r).toMatchObject({ school: '某某國中', filenameRule: '{班級}_{姓名}', version: 'teacher' });
    expect(resolveSettings(l, 'vote').filenameRule).toBe('{座號}_{姓名}');
    const s = settingSources(l, 'feedback');
    expect(s.school).toBe('global');
    expect(s.filenameRule).toBe('kind');
    expect(s.version).toBe('run');
    expect(s.keywords).toBe('default');
  });
});

describe('編譯成輸出文件', () => {
  it('變數、條件、槽', () => {
    const t = personal();
    const table = { type: 'table' as const, widths: [100], header: ['x'], rows: [['1']], rowH: 20, size: 10 };
    const doc = compile(t, ctx({ slot: (s) => (s === SLOTS.chart ? [table] : []) }));
    expect(doc.blocks[1]).toMatchObject({ type: 'heading', text: '王小明 同學的回饋單' });
    expect(doc.blocks.some((b) => b.type === 'table')).toBe(true);
    const heads = (d: typeof doc) => d.blocks.filter((b) => b.type === 'heading').map((b) => (b as { text: string }).text);
    expect(heads(doc)).toEqual(['個人回饋單', '王小明 同學的回饋單', '每個項目的表現']);
    const withAll = compile(
      t,
      ctx({ vars: { ...ctx().vars, 有優點: 1, 有建議: 1, 老師評語: '加油' }, slot: (s) => (s === 'quotes' ? [{ type: 'bullets', items: ['很棒 {姓名}'], size: 11 }] : []) }),
    );
    expect(withAll.blocks.find((b) => b.type === 'callout' && b.tone === 'teacher')).toMatchObject({ title: '老師的話', text: '加油' });
    // 槽帶入的是學生留言：原樣輸出，不當成範本變數（#283）
    expect(withAll.blocks.find((b) => b.type === 'bullets')).toMatchObject({ items: ['很棒 {姓名}'] });
    expect(withAll.footerText).toBe('301 王小明');
  });
  it('版本條件、覆寫、分頁與分隔線、多欄並排', () => {
    let t: EditorTemplate = { ...personal(), blocks: [] };
    t = insertBlock(t, { ...blankBlock('text', 'x'), when: { kind: 'version', is: ['teacher'] } } as EBlock);
    t = insertBlock(t, blankBlock('divider', 'd'));
    t = insertBlock(t, blankBlock('pageBreak', 'pb'));
    t = insertBlock(t, blankBlock('columns', 'c'));
    t = insertBlock(t, { ...blankBlock('text', 'l'), text: '左' } as EBlock, undefined, { columnsId: 'c', col: 0 });
    t = insertBlock(t, { ...blankBlock('text', 'r'), text: '右' } as EBlock, undefined, { columnsId: 'c', col: 1 });
    expect(compile(t, ctx()).blocks.map((b) => b.type)).toEqual(['text', 'rule', 'pagebreak', 'columns']);
    expect(compile(t, ctx({ version: 'parent' })).blocks.map((b) => b.type)).toEqual(['rule', 'pagebreak', 'columns']);
    const ov = setBlockOverride({}, 's', 'l', { hidden: true }).s;
    const hidden = compile(t, ctx({ override: ov })).blocks.at(-1);
    expect(hidden?.type === 'columns' && hidden.cols.map((c) => c.length)).toEqual([0, 1]);
  });
  it('圖片：有資料才放；頁面大小與橫式', () => {
    let t: EditorTemplate = { ...personal(), blocks: [] };
    t = insertBlock(t, { ...blankBlock('image', 'im'), src: 'logo.png' } as EBlock);
    expect(compile(t, ctx()).blocks.length).toBe(0);
    expect(compile(t, ctx({ image: () => new Uint8Array([1]) })).blocks[0]).toMatchObject({ type: 'image', w: 120 });
    expect(compile(setPage(t, { orientation: 'landscape', size: 'Letter' }), ctx()).page).toMatchObject({ w: 792, h: 612 });
  });
  it('資料槽沒資料時整個區塊略過', () => {
    expect(compile(personal(), ctx()).blocks.some((b) => b.type === 'table' || b.type === 'image')).toBe(false);
  });
});

describe('Word 不支援效果標示', () => {
  it('頁面、底色、多欄、圖表', () => {
    let t = setPage(personal(), { background: '#fffbe6', frame: { color: '#000000', width: 1, rounded: true } });
    t = updateBlock(t, 'p-intro', { bg: '#eeeeff' });
    t = insertBlock(t, blankBlock('columns', 'c'));
    const notes = wordNotes(t);
    const texts = notes.map((x) => x.note).join('|');
    expect(texts).toContain('圓角改直角');
    expect(texts).toContain('背景色');
    expect(notes.some((x) => x.target === 'p-intro')).toBe(true);
    expect(notes.some((x) => x.target === 'c')).toBe(true);
    expect(notes.find((x) => x.target === 'p-chart')?.note).toBe('Word：以表格呈現');
    expect(wordNotes(personal()).map((x) => x.target)).toEqual(['page', 'p-kpis', 'p-chart', 'p-teacher', 'p-next']);
  });
});

describe('範本庫與匯出入', () => {
  it('內建範本第一次修改複製成我的範本，名稱不重複；恢復預設', () => {
    const b = personal();
    const mine1 = ensureEditable(b, []);
    expect(mine1).toMatchObject({ builtin: false, name: '個人回饋單（精緻版）（我的）' });
    expect(mine1.id).not.toBe(b.id);
    expect(ensureEditable(b, [mine1]).name).toBe('個人回饋單（精緻版）（我的） 2');
    expect(ensureEditable(mine1, [])).toBe(mine1);
    expect(resetToBuiltin('builtin-personal')?.blocks.length).toBe(b.blocks.length);
    expect(resetToBuiltin('nope')).toBeNull();
  });
  it('匯出再匯入：內容相同、id 重發、不是內建', () => {
    const t = insertBlock(ensureEditable(personal(), []), { ...blankBlock('image', 'im'), src: 'logo.png' } as EBlock);
    const text = exportTemplate(t);
    expect(text).not.toContain('"builtin": true');
    const back = importTemplate(text, [t]);
    expect(back.builtin).toBe(false);
    expect(back.name).toBe(`${t.name} 2`);
    expect(back.blocks.length).toBe(t.blocks.length);
    expect(back.blocks.map((b) => b.id).some((id) => ids(t).includes(id))).toBe(false);
    expect(referencedImages(back)).toEqual(['logo.png']);
  });
  it('壞檔與較新版本被拒絕，壞區塊被略過', () => {
    expect(() => importTemplate('not json', [])).toThrow(TemplateImportError);
    expect(() => importTemplate('{"a":1}', [])).toThrow('這不是範本檔');
    expect(() => importTemplate(JSON.stringify({ format: 'sfh-template', version: 9, template: {} }), [])).toThrow('較新');
    const t = importTemplate(JSON.stringify({ format: 'sfh-template', version: 1, template: { name: '  ', blocks: [{ kind: 'bogus' }, { kind: 'text' }, 5], page: { size: 'ZZ', mx: 9999 } } }), []);
    expect(t.name).toBe('匯入的範本');
    expect(t.blocks.length).toBe(1);
    expect(t.blocks[0]).toMatchObject({ kind: 'text', text: '', size: 11 });
    expect(t.page.size).toBe('A4');
    expect(t.page.mx).toBe(56.7);
  });
});

describe('設定檔序列化與版本轉換', () => {
  it('寫出再讀回相同，保留範本 id', () => {
    const d = emptyEditorData();
    d.templates.push(ensureEditable(personal(), []));
    d.settings.global = { school: 'X' };
    d.overrides.s1 = setBlockOverride({}, '301-5', 'p-intro', { hidden: true });
    const { data, skipped, migratedFrom } = parseEditorData(serializeEditorData(d));
    expect(skipped).toBe(0);
    expect(migratedFrom).toBeUndefined();
    expect(data.templates[0]!.id).toBe(d.templates[0]!.id);
    expect(data.templates[0]!.name).toBe(d.templates[0]!.name);
    expect(data.settings.global.school).toBe('X');
    expect(data.overrides.s1).toEqual(d.overrides.s1);
  });
  it('舊版（v1）自動轉換；較新版本與壞檔拒絕', () => {
    const v1 = JSON.stringify({ version: 1, layouts: [{ ...personal(), builtin: false, id: 'old1', name: '舊範本' }, 'bad'], settings: { school: '舊校' } });
    const r = parseEditorData(v1);
    expect(r.migratedFrom).toBe(1);
    expect(r.skipped).toBe(1);
    expect(r.data.templates[0]).toMatchObject({ id: 'old1', name: '舊範本' });
    expect(r.data.settings.global.school).toBe('舊校');
    expect(() => parseEditorData('{"version":99}')).toThrow(EditorDataError);
    expect(() => parseEditorData('xx')).toThrow(EditorDataError);
    expect(() => parseEditorData('{"version":0}')).toThrow('不支援');
  });
  it('備份包', () => {
    const u = unbundleBackup(bundleBackup('{"version":1}', emptyEditorData()));
    expect(u.folder).toBe('{"version":1}');
    expect(parseEditorData(u.editor).data.version).toBe(2);
    expect(() => unbundleBackup('{"format":"x"}')).toThrow(EditorDataError);
  });
});

describe('我的範本來源與圖片', () => {
  it('複製自內建範本會記下來源，存檔後仍在；只收圖片 data URL', () => {
    const d = emptyEditorData();
    const mine = ensureEditable(personal(), []);
    expect(mine.basedOn).toBe('builtin-personal');
    d.templates.push(mine);
    d.images = { a: 'data:image/png;base64,AAAA', b: 'javascript:alert(1)' };
    const back = parseEditorData(serializeEditorData(d)).data;
    expect(back.templates[0]!.basedOn).toBe('builtin-personal');
    expect(Object.keys(back.images)).toEqual(['a']);
  });
});

describe('備份合併', () => {
  it('合併時保留目前的、補上備份裡才有的', async () => {
    const { mergeEditorData, emptyEditorData, summarizeBackup } = await import('./project');
    const a = emptyEditorData();
    a.settings.global = { school: '甲校' };
    a.images = { x: 'data:image/png;base64,AA' };
    const b = emptyEditorData();
    b.settings.global = { school: '乙校', version: 'student' };
    b.settings.byKind = { vote: { version: 'student' } };
    b.images = { x: 'data:image/png;base64,BB', y: 'data:image/png;base64,CC' };
    b.overrides = { s1: { 甲: { blocks: {} } } };
    const m = mergeEditorData(a, b);
    expect(m.settings.global).toEqual({ school: '甲校', version: 'student' });
    expect(m.settings.byKind.vote).toEqual({ version: 'student' });
    expect(m.images.x).toBe('data:image/png;base64,AA');
    expect(Object.keys(m.images)).toHaveLength(2);
    expect(summarizeBackup({ surveys: [1], rosters: [] }, m)).toMatchObject({ surveys: 1, overrides: 1, images: 2 });
  });
});

describe('compile 進階區塊與版面', () => {
  const base = () => builtinTemplates()[0]!;
  const ctx = (version: 'teacher' | 'student' | 'parent'): CompileContext => ({
    version,
    vars: { 平均分: '4.2', 班級平均: '3.9', 全班名次: '3' },
    slot: (n) => (n === 'praise' ? [{ type: 'bullets', items: ['很用心', '表達清楚'], size: 11 }] : []),
    image: (s) => (s === 'logo' ? new Uint8Array([1]) : undefined),
  });
  it('多欄輸出 columns，頁面裝飾進 deco，文字底色保留', () => {
    const t = base();
    t.page = { ...t.page, background: '#fffaf0', frame: { color: '#1f4e79', width: 1.5, rounded: false }, headerText: '範例', logoSrc: 'logo' };
    t.blocks = [
      { id: 'c', kind: 'columns', cols: [[{ id: 'a', kind: 'text', text: 'A', size: 11, bg: '#eef3fa' }], [{ id: 'b', kind: 'text', text: 'B', size: 11 }]] },
    ];
    const d = compile(t, ctx('teacher'));
    const col = d.blocks[0]!;
    expect(col.type).toBe('columns');
    if (col.type === 'columns') {
      expect(col.cols).toHaveLength(2);
      expect(col.cols[0]![0]).toMatchObject({ type: 'text', bg: '#eef3fa' });
    }
    expect(d.deco).toMatchObject({ background: '#fffaf0', headerText: '範例', frame: { width: 1.5 } });
    expect(d.deco?.logo?.png).toBeDefined();
  });
  it('摘要數字列：名次只在老師版，沒有值的格子略過，依每列格數分行', () => {
    const t = base();
    t.blocks = [{ id: 's', kind: 'stats', items: ['mine', 'classMean', 'rank', 'median'], perRow: 2 }];
    const teacher = compile(t, ctx('teacher')).blocks;
    expect(teacher).toHaveLength(2);
    expect(teacher.flatMap((b) => (b.type === 'stats' ? b.cards.map((c) => c.label) : []))).toEqual(['我的平均', '班級平均', '全班名次']);
    const student = compile(t, ctx('student')).blocks;
    expect(student.flatMap((b) => (b.type === 'stats' ? b.cards.map((c) => c.label) : []))).toEqual(['我的平均', '班級平均']);
  });
  it('標題區與稱讚卡片：稱讚吃槽、沒有內容就略過', () => {
    const t = base();
    t.blocks = [
      { id: 'h', kind: 'hero', title: '大標', subtitle: '副標' },
      { id: 'p', kind: 'callout', tone: 'praise', title: '強項', text: '', slot: 'praise' },
      { id: 'q', kind: 'callout', tone: 'hint', title: '提示', text: '' },
    ];
    const d = compile(t, ctx('student')).blocks;
    expect(d.map((b) => b.type)).toEqual(['hero', 'callout']);
    expect(d[1]).toMatchObject({ tone: 'praise', text: '很用心\n表達清楚' });
  });
});

describe('雙指縮放換算', () => {
  it('依兩指距離比例縮放、貼齊 5%、限制 50%～300%', async () => {
    const { pinchZoom } = await import('./pinch');
    expect(pinchZoom(1, 100, 150)).toBe(1.5);
    expect(pinchZoom(1, 100, 101)).toBe(1);
    expect(pinchZoom(1, 100, 10)).toBe(0.5);
    expect(pinchZoom(2, 100, 400)).toBe(3);
    expect(pinchZoom(1.25, 0, 50)).toBe(1.25);
  });
});
