// 從 StatsView.tsx 拆出（#337）。
import { useState } from 'preact/hooks';
import { chartCardSvg, svgSize, svgTitle, toPrintSvg } from '../../chart-svg';
import { svgToPng } from '../../chart-png';
import { displayTopic, reportDate } from '../../../app/output';
import { useAppSelector } from '../../../app/store';
import { downloadBytes } from '../../../storage';
import { strings as S } from '../../strings';
import { onChartKeys } from '../../parts/parts';
import { SafeSvg } from '../../parts/SafeSvg';

/** 學校名稱在設定頁（編輯器資料）裡，按下載時才載入；讀不到就只寫程式名。 */
async function schoolName(): Promise<string> {
  try {
    return (await (await import('../output/common')).docTools()).school ?? '';
  } catch {
    return '';
  }
}

/** note：圖片第二行問卷名稱後面的說明，例如「34 人作答 · 平均 3.8（1～5）」。 */
function useSaveImage(svg: string, note: string) {
  const [failed, setFailed] = useState(false);
  const session = useAppSelector((a) => a.session);
  const save = async () => {
    try {
      const card = chartCardSvg(toPrintSvg(svg), {
        title: svgTitle(svg),
        sub: [session ? displayTopic(session) : '', note].filter(Boolean).join(' · '),
        footer: [await schoolName(), S.appName].filter(Boolean).join(' · '),
        date: reportDate(),
      });
      const { w, h } = svgSize(card);
      downloadBytes(`${svgTitle(svg)}.png`, await svgToPng(card, w, h), 'image/png');
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  return { failed, save: () => void save() };
}

export function Chart({ svg, note }: { svg: string; note: string }) {
  const { failed, save } = useSaveImage(svg, note);
  return (
    <figure class="chart-fig">
      <SafeSvg class="chart" onKeyDown={onChartKeys} svg={svg} />
      <figcaption class="chart-tools">
        <button class="btn ghost small" type="button" onClick={save}>
          {S.stats.saveImage}
        </button>
        {failed && <span class="hint" role="alert">{S.stats.saveImageFailed}</span>}
      </figcaption>
    </figure>
  );
}

/** 只放「下載圖片」：票選結果畫面用 HTML 長條列，圖片版仍由 SVG 產生。 */
export function ImageSave({ svg, note }: { svg: string; note: string }) {
  const { failed, save } = useSaveImage(svg, note);
  return (
    <div class="chart-tools">
      <button class="btn ghost small" type="button" onClick={save}>
        {S.stats.saveImage}
      </button>
      {failed && <span class="hint" role="alert">{S.stats.saveImageFailed}</span>}
    </div>
  );
}
