// 範本存檔→讀回、匯出→匯入不能丟區塊、不能換掉區塊 id（#266、#267、#289）。
import { describe, expect, it } from 'vitest';
import { builtinTemplates } from './builtin';
import { docToHtml } from '../export/print';
import { compile } from './compile';
import { ensureEditable, exportTemplate, importTemplate } from './library';
import { walk } from './ops';
import { setBlockOverride } from './overrides';
import { emptyEditorData, parseEditorData, serializeEditorData } from './project';
import { BLOCK_KINDS, KIND_NAMES, type EditorTemplate } from './types';

const kinds = (t: EditorTemplate): string[] => {
  const out: string[] = [];
  walk(t.blocks, (b) => out.push(b.kind));
  return out;
};
const blockIds = (t: EditorTemplate): string[] => {
  const out: string[] = [];
  walk(t.blocks, (b) => out.push(b.id));
  return out;
};

describe('區塊種類單一來源（#289）', () => {
  it('BLOCK_KINDS 列出全部種類，與名稱表一致', () => {
    expect([...BLOCK_KINDS].sort()).toEqual(Object.keys(KIND_NAMES).sort());
    expect(BLOCK_KINDS).toEqual(expect.arrayContaining(['hero', 'stats', 'callout', 'compare']));
  });
});

describe('我的範本存檔再讀回（#266、#267）', () => {
  it('三份內建範本經複製、存檔、讀回後，區塊種類、數量與 id 不變', () => {
    for (const b of builtinTemplates()) {
      const mine = ensureEditable(b, []);
      const d = emptyEditorData();
      d.templates.push(mine);
      const back = parseEditorData(serializeEditorData(d)).data.templates[0]!;
      expect(kinds(back)).toEqual(kinds(mine));
      expect(blockIds(back)).toEqual(blockIds(mine));
      expect(back.id).toBe(mine.id);
    }
  });
  it('進階版的標題區、摘要數字列、提示框、自評對照表讀回後都在', () => {
    const adv = builtinTemplates().find((t) => kinds(t).includes('hero'))!;
    const d = emptyEditorData();
    d.templates.push(ensureEditable(adv, []));
    const back = parseEditorData(serializeEditorData(d)).data.templates[0]!;
    expect(kinds(back)).toEqual(expect.arrayContaining(['hero', 'stats', 'callout', 'compare']));
  });
  it('個別學生版本的區塊 id 在讀回的範本中找得到', () => {
    const mine = ensureEditable(builtinTemplates()[0]!, []);
    const target = mine.blocks[1]!.id;
    const d = emptyEditorData();
    d.templates.push(mine);
    d.overrides.s1 = setBlockOverride({}, '301-5', target, { hidden: true });
    const back = parseEditorData(serializeEditorData(d)).data;
    expect(blockIds(back.templates[0]!)).toContain(target);
    expect(Object.keys(back.overrides.s1!['301-5']!.blocks)).toEqual([target]);
  });
  it('同一份範本內重複或不是字串的 id 才重發', () => {
    const mine = ensureEditable(builtinTemplates()[0]!, []);
    const dup = { ...mine, blocks: [mine.blocks[0]!, { ...mine.blocks[1]!, id: mine.blocks[0]!.id }, { ...mine.blocks[2]!, id: 5 as unknown as string }] };
    const d = emptyEditorData();
    d.templates.push(dup);
    const back = blockIds(parseEditorData(serializeEditorData(d)).data.templates[0]!);
    expect(back[0]).toBe(mine.blocks[0]!.id);
    expect(new Set(back).size).toBe(3);
  });
});

describe('匯入分享的範本（#266）', () => {
  it('進階範本匯出再匯入，區塊種類不變、id 重發', () => {
    for (const b of builtinTemplates()) {
      const t = ensureEditable(b, []);
      const back = importTemplate(exportTemplate(t), [t]);
      expect(kinds(back)).toEqual(kinds(t));
      expect(blockIds(back).some((id) => blockIds(t).includes(id))).toBe(false);
    }
  });
  it('新區塊缺欄位時補預設值', () => {
    const t = importTemplate(
      JSON.stringify({ format: 'sfh-template', version: 1, template: { blocks: [{ kind: 'hero' }, { kind: 'stats', items: ['mine', 'bogus', 'mine'], perRow: 99 }, { kind: 'callout', tone: 'shout' }, { kind: 'compare' }] } }),
      [],
    );
    expect(t.blocks).toMatchObject([
      { kind: 'hero', title: '', subtitle: '' },
      { kind: 'stats', items: ['mine'], perRow: 6 },
      { kind: 'callout', tone: 'praise', title: '', text: '' },
      { kind: 'compare' },
    ]);
  });
  it('不是 #rrggbb 的顏色被拿掉，不會流進列印的 HTML', () => {
    const bad = 'red"><img src=x onerror="alert(1)">';
    const t = importTemplate(
      JSON.stringify({
        format: 'sfh-template',
        version: 1,
        template: {
          blocks: [
            { kind: 'heading', text: '標題', size: 14, color: bad },
            { kind: 'text', text: '內文', size: 11, bg: bad, color: '#112233' },
            { kind: 'hero', title: 'T', subtitle: '', fill: bad },
            { kind: 'data', slot: 'x', dataKind: 'chart', colors: [bad, '#abcdef'] },
          ],
        },
      }),
      [],
    );
    expect(t.blocks[0]).not.toHaveProperty('color');
    expect(t.blocks[1]).toMatchObject({ color: '#112233' });
    expect(t.blocks[1]).not.toHaveProperty('bg');
    expect(t.blocks[2]).not.toHaveProperty('fill');
    expect(t.blocks[3]).toMatchObject({ colors: ['#abcdef'] });
    const html = docToHtml(compile(t, { version: 'teacher', vars: {}, slot: () => [] }));
    expect(html).not.toContain('<img');
  });
  it('個別學生版本的改寫顏色同樣驗證', () => {
    const d = emptyEditorData();
    d.overrides.s1 = { '301-5': { blocks: { b1: { patch: { color: 'x"><script>', text: '好' } } } } };
    const back = parseEditorData(serializeEditorData(d)).data;
    expect(back.overrides.s1!['301-5']!.blocks.b1!.patch).toEqual({ text: '好' });
  });
});

describe('學生留言裡的大括號不是範本變數（#283）', () => {
  it('條列槽帶入的留言原樣輸出，範本自己的條列照常換變數', () => {
    const t: EditorTemplate = {
      ...ensureEditable(builtinTemplates()[0]!, []),
      blocks: [
        { id: 'b1', kind: 'bullets', slot: 'praise', items: [], size: 11 },
        { id: 'b2', kind: 'bullets', items: ['{姓名}加油'], size: 11 },
      ],
    };
    const doc = compile(t, {
      version: 'student',
      vars: { 姓名: '林小宇' },
      slot: () => [{ type: 'bullets', items: ['很棒{笑}', '{姓名}說得好'], size: 11 }],
    });
    const items = doc.blocks.flatMap((b) => (b.type === 'bullets' ? b.items : []));
    expect(items).toEqual(['很棒{笑}', '{姓名}說得好', '林小宇加油']);
  });
});
