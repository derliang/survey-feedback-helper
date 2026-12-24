// 輸出頁的成品預覽（DESIGN 5.42 D）：目前這位學生的實際回饋單，和下載用同一份版面資料。動態載入（和編輯器同一包）。
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Audience, PersonalOutput } from '../../app/output';
import { loadPrint } from '../../export';
import { pageOf } from '../../export/model';
import { strings as S } from '../strings';
import { Sheet } from '../parts/parts';
import { docTools } from '../views/output/common';
import { addCharts } from '../views/output/exports';
import { load, useEditor } from './state';

/** 紙張依容器寬度縮放；高度至少一張紙，內容較長就跟著變高。和列印一樣不設 sandbox：HTML 由 docToHtml 產生、文字全部跳脫，沒有指令碼。 */
function Paper(props: { html: string; w: number; h: number; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(props.h);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const k = width / props.w;
  return (
    <div class="out-paper" ref={box} style={{ height: `${height * k}px` }}>
      <iframe
        title={props.title}
        tabIndex={-1}
        srcdoc={props.html}
        style={{ width: `${props.w}px`, height: `${height}px`, transform: `scale(${k})` }}
        onLoad={(e) => setHeight(Math.max(props.h, (e.target as HTMLIFrameElement).contentDocument?.body.scrollHeight ?? 0))}
      />
    </div>
  );
}

export default function OutputPreview(props: { sel: PersonalOutput; audience: Audience }) {
  const e = useEditor();
  useEffect(() => {
    void load();
  }, []);
  const [shown, setShown] = useState<{ html: string; w: number; h: number } | 'fail' | null>(null);
  const [zoom, setZoom] = useState(false);
  const { sel, audience } = props;
  useEffect(() => {
    if (!e.loaded) return;
    let alive = true;
    (async () => {
      const [p] = await addCharts([{ ...sel, input: { ...sel.input } }], audience);
      const doc = (await docTools()).personal(p!, audience);
      const { previewHtml } = await loadPrint();
      const page = pageOf(doc);
      // CSS 的 pt 換成 px
      if (alive) setShown({ html: previewHtml(doc), w: (page.w * 4) / 3, h: (page.h * 4) / 3 });
    })().catch(() => alive && setShown('fail'));
    return () => {
      alive = false;
    };
  }, [e, sel, audience]);
  if (shown === 'fail') return <p class="hint">{S.output.previewLoadFail}</p>;
  if (!shown) return <p class="hint">{S.output.previewLoading}</p>;
  const title = S.output.previewOf(sel.fileName);
  return (
    <>
      <div class="out-paper-wrap">
        <Paper html={shown.html} w={shown.w} h={shown.h} title={title} />
        <button class="out-zoom" type="button" aria-label={S.output.zoom} onClick={() => setZoom(true)} />
      </div>
      <p class="hint out-zoom-hint">{S.output.zoom}</p>
      {zoom && (
        <Sheet wide title={title} onClose={() => setZoom(false)}>
          <div data-testid="out-zoomed">
            <Paper html={shown.html} w={shown.w} h={shown.h} title={title} />
          </div>
        </Sheet>
      )}
    </>
  );
}
