// 輸出頁的版型選擇（DESIGN 5.42 D）：有文字說明的選項；手機與平板用下拉。動態載入（和編輯器同一包），不進首頁 bundle。
import { templateName } from '../strings-editor';
import { useEffect } from 'preact/hooks';
import { go } from '../../app/store';
import { personalChoices } from '../../app/render';
import { strings as S } from '../strings';
import { useDesktop } from '../parts/media';
import './editor.css';
import { allTemplates, load, pickedTemplates, setOutputTemplate, useEditor } from './state';

export default function OutputPicker() {
  const e = useEditor();
  const desktop = useDesktop();
  useEffect(() => {
    void load();
  }, []);
  if (!e.loaded) return <p class="hint">{S.output.templateLoading}</p>;
  const list = personalChoices(allTemplates(e.data));
  const cur = pickedTemplates().personal.id;
  const note = (id: string) => S.output.templateNotes[id] ?? S.output.templateMine;
  return (
    <div>
      {desktop ? (
        <div class="out-tpls" role="radiogroup" aria-label={S.output.templateTitle}>
          {list.map((t) => (
            <label key={t.id} class={`out-tpl${t.id === cur ? ' on' : ''}`} data-testid="output-template">
              <input type="radio" name="out-template" checked={t.id === cur} onChange={() => setOutputTemplate(t.id)} />
              <span>
                <b>{templateName(t)}</b>
                <span class="hint">{note(t.id)}</span>
              </span>
            </label>
          ))}
        </div>
      ) : (
        <label class="field" data-testid="output-template">
          <span class="label">{S.output.templateTitle}</span>
          <select class="input" value={cur} onChange={(ev) => setOutputTemplate((ev.target as HTMLSelectElement).value)}>
            {list.map((t) => (
              <option key={t.id} value={t.id}>
                {templateName(t)}
              </option>
            ))}
          </select>
          <span class="hint">{note(cur)}</span>
        </label>
      )}
      <div class="out-tpl-edit">
        <button class="btn ghost small" type="button" onClick={() => go('editor')}>
          {S.output.templateEdit}
        </button>
      </div>
    </div>
  );
}
