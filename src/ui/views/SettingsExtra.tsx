// 設定頁的兩張卡：預設值（三層設定）與備份與還原。依設計第六輪 A1～A3。
import { useEffect, useState } from 'preact/hooks';
import { getState, persist, set } from '../../app/store';
import { FILENAME_VARS, personalFileName } from '../../app/output';
import { downloadText, saveFile } from '../../storage';
import { mergeFolderData, parseFolderData, serializeFolderData } from '../../storage/folder-data';
import type { FolderData } from '../../storage/types';
import { type BackupSummary, type EditorData, bundleBackup, mergeEditorData, parseEditorData, summarizeBackup, unbundleBackup } from '../../editor/project';
import { type Layer, type ReportSettings, resolveSettings, settingSources } from '../../editor/settings';
import type { ReportVersion } from '../../editor/types';
import { applyEditorData, es, layers, load, setLayerValue, useEditor } from '../editor/state';
import { Notice, onRadioKeys } from '../parts/parts';
import { useTouch } from '../parts/media';
import { radioTabIndex } from '../keys';
import { backupText, defaultsText } from '../strings-backup';
import { strings as S } from '../strings';

type Kind = 'feedback' | 'opinion' | 'vote';
const KINDS: Kind[] = ['feedback', 'opinion', 'vote'];
const VERSIONS: ReportVersion[] = ['teacher', 'student', 'parent'];

export function DefaultsCard() {
  const D = defaultsText();
  const st = useEditor();
  const [layer, setLayer] = useState<Layer>('global');
  const [kind, setKind] = useState<Kind>('feedback');
  useEffect(() => void load(), []);
  const l = layers();
  const value = resolveSettings(l, kind);
  const src = settingSources(l, kind);
  const mine: Partial<ReportSettings> = layer === 'global' ? l.global : layer === 'kind' ? l.byKind[kind] ?? {} : l.run;
  void st;

  // 只有被改過的欄位才有標籤：這一層自訂＝「已自訂」＋改回；沿用上一層的值＝「沿用…」；其餘（內建預設）不顯示。
  function Tag({ k }: { k: keyof ReportSettings }) {
    const own = mine[k] !== undefined;
    if (!own && src[k] === 'default') return null;
    return (
      <span class="row-meta">
        {own ? (
          <>
            <span class="tag accent">{D.custom}</span>
            <button class="btn quiet" type="button" onClick={() => setLayerValue(layer, kind, k, undefined)}>
              {D.revert}
            </button>
          </>
        ) : (
          <span class="tag">
            {D.inherit}
            {D.sources[src[k]]}
          </span>
        )}
      </span>
    );
  }

  const rule = mine.filenameRule ?? value.filenameRule;
  // 變數按鈕：插在游標處（取代選取的文字），插完把游標放在變數後面
  function insertVar(name: string) {
    const el = document.getElementById('def-filenameRule') as HTMLInputElement;
    const token = `{${name}}`;
    const at = el.selectionStart ?? rule.length;
    setLayerValue(layer, kind, 'filenameRule', rule.slice(0, at) + token + rule.slice(el.selectionEnd ?? at));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(at + token.length, at + token.length);
    });
  }

  const text = (k: 'school' | 'filenameRule') => (
    <div class="field" key={k}>
      <div class="label-row">
        <label class="label" for={`def-${k}`}>
          {D.fields[k]}
        </label>
        <Tag k={k} />
      </div>
      <input id={`def-${k}`} class="input" type="text" value={mine[k] ?? value[k]} onInput={(e) => setLayerValue(layer, kind, k, (e.target as HTMLInputElement).value)} />
      {k === 'filenameRule' && (
        <>
          <div class="var-row" role="group" aria-label={D.varsLabel}>
            {FILENAME_VARS.map((v) => (
              <button key={v} type="button" class="btn var-btn" onClick={() => insertVar(v)}>
                ＋ {`{${v}}`}
              </button>
            ))}
          </div>
          <p class="name-preview" data-testid="name-preview">
            {D.preview}
            <b>{personalFileName(rule, D.sample)}.pdf</b>
          </p>
        </>
      )}
    </div>
  );
  return (
    <section class="card" data-testid="defaults-card">
      <div class="scope-head">
        <h2>{D.title}</h2>
        <label class="scope-pick">
          {D.scopeLabel}
          <select id="def-layer" class="input" aria-label={D.scopeLabel} value={layer} onChange={(e) => setLayer((e.target as HTMLSelectElement).value as Layer)}>
            {(['global', 'kind', 'run'] as Layer[]).map((x) => (
              <option key={x} value={x}>
                {D.layers[x]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p class="hint">{D.intro}</p>
      {layer === 'kind' && (
        <div class="scope-row">
          <div class="field">
            <label class="label" for="def-kind">
              {D.layers.kind}
            </label>
            <select id="def-kind" class="input" value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value as Kind)}>
              {KINDS.map((x) => (
                <option key={x} value={x}>
                  {D.kinds[x]}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {layer === 'run' && <Notice kind="warn">{D.runNote}</Notice>}
      <div class="stack" style="margin-top:var(--sp-3)">
        {text('school')}
        <div class="field">
          <div class="label-row">
            <span class="label">{D.versionLabel}</span>
            <Tag k="version" />
          </div>
          <div class="seg" role="radiogroup" aria-label={D.versionLabel} onKeyDown={onRadioKeys}>
            {VERSIONS.map((v, i) => (
              <button key={v} type="button" role="radio" aria-checked={value.version === v} tabIndex={radioTabIndex(value.version === v, i, VERSIONS.includes(value.version))} class={value.version === v ? 'on' : ''} onClick={() => setLayerValue(layer, kind, 'version', v)}>
                {D.versions[v]}
              </button>
            ))}
          </div>
        </div>
        {text('filenameRule')}
        <div class="field">
          <div class="label-row">
            <label class="label" for="def-keywords">
              {D.fields.keywords}
            </label>
            <Tag k="keywords" />
          </div>
          <input
            id="def-keywords"
            class="input"
            type="text"
            value={value.keywords.join(S.inputSep)}
            onInput={(e) =>
              setLayerValue(
                layer,
                kind,
                'keywords',
                (e.target as HTMLInputElement).value
                  .split(/[,，、]/)
                  .map((x) => x.trim())
                  .filter(Boolean),
              )
            }
          />
        </div>
      </div>
      <p class="xs-note">{D.allDefault}</p>
    </section>
  );
}

interface Parsed {
  folder: FolderData;
  editor: EditorData;
  skipped: number;
  migratedFrom?: number;
  summary: BackupSummary;
}

export function BackupCard() {
  const B = backupText();
  useEffect(() => void load(), []);
  // 範本還沒讀完前不能備份（會缺「我的範本」）也不能還原（會被隨後讀完的資料蓋掉）（#323）
  const loaded = useEditor().loaded;
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [error, setError] = useState<'' | 'bad' | 'settings'>('');
  const touch = useTouch();
  const name = B.fileName;

  const currentText = (): string => bundleBackup(serializeFolderData(getState().data), es().data);

  async function make(): Promise<void> {
    const text = currentText();
    await saveFile(name, text, 'application/json', () => downloadText(name, text));
  }

  async function pick(file: File | undefined): Promise<void> {
    if (!file) return;
    setError('');
    try {
      const { folder, editor } = unbundleBackup(await file.text());
      const f = parseFolderData(folder);
      const e = parseEditorData(editor);
      setParsed({ folder: f, editor: e.data, skipped: e.skipped, migratedFrom: e.migratedFrom, summary: summarizeBackup(f, e.data) });
      setMode('merge');
    } catch {
      setParsed(null);
      // 首頁「開啟設定檔」用的 .sfh 不是備份檔：直接說去哪裡開（#391）
      setError(/\.sfh$/i.test(file.name) ? 'settings' : 'bad');
    }
  }

  async function restore(): Promise<void> {
    if (!parsed) return;
    await load();
    if (mode === 'replace') {
      downloadText(B.fileNameBefore, currentText());
      await persist(parsed.folder);
      applyEditorData(parsed.editor);
    } else {
      await persist(mergeFolderData(getState().data, parsed.folder));
      applyEditorData(mergeEditorData(es().data, parsed.editor));
    }
    set({ toast: mode === 'replace' ? B.doneReplace : B.done });
    setParsed(null);
  }

  return (
    <section class="card" data-testid="backup-card">
      <h2>{B.title}</h2>
      <p>
        <strong>{B.hasTitle}</strong>
        {B.has}
      </p>
      <p>
        <strong>{B.notTitle}</strong>
        {B.not}
      </p>
      <Notice kind="warn">{B.warn}</Notice>
      <div class="btn-row">
        <button class="btn secondary" type="button" disabled={!loaded} onClick={() => void make()}>
          {touch ? B.makeTouch : B.make}
        </button>
        <label class="btn secondary">
          {B.pick}
          <input type="file" class="sr" disabled={!loaded} accept={touch ? undefined : '.json,.sfh,application/json'} data-testid="backup-input" onChange={(e) => void pick((e.target as HTMLInputElement).files?.[0])} />
        </label>
      </div>
      {!loaded && (
        <p class="hint" role="status" data-testid="backup-loading">
          {B.loading}
        </p>
      )}
      {error && <Notice kind="bad">{error === 'settings' ? B.isSettings : B.bad}</Notice>}
      {parsed && (
        <div class="stack" data-testid="restore-panel">
          <h3>{B.summaryTitle}</h3>
          <p>{B.summary(parsed.summary)}</p>
          {parsed.migratedFrom !== undefined && <Notice kind="warn">{B.migrated}</Notice>}
          {parsed.skipped > 0 && <Notice kind="warn">{B.skipped(parsed.skipped)}</Notice>}
          <h3>{B.modeTitle}</h3>
          <div role="radiogroup" aria-label={B.modeTitle} class="stack" onKeyDown={onRadioKeys}>
            {(['merge', 'replace'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} tabIndex={mode === m ? 0 : -1} class={`pick pick-radio${mode === m ? ' on' : ''}`} onClick={() => setMode(m)}>
                <span class="radio-dot" aria-hidden="true" />
                <span class="pick-text">
                  <strong>{B[m]}</strong>
                  <span class="hint">{B[m === 'merge' ? 'mergeNote' : 'replaceNote']}</span>
                </span>
              </button>
            ))}
          </div>
          <div class="btn-row">
            <button class="btn secondary" type="button" onClick={() => setParsed(null)}>
              {B.cancel}
            </button>
            <button class={mode === 'replace' ? 'btn danger grow' : 'btn primary grow'} type="button" disabled={!loaded} onClick={() => void restore()}>
              {mode === 'replace' ? B.goReplace : B.go}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
