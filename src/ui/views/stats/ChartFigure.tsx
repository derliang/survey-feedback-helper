// 從 StatsView.tsx 拆出（#337）。
import { useState } from 'preact/hooks';
import { svgSize, svgTitle, toPrintSvg } from '../../chart-svg';
import { svgToJpg } from '../../chart-png';
import { downloadBytes } from '../../../storage';
import { strings as S } from '../../strings';
import { onChartKeys } from '../../parts/parts';
import { SafeSvg } from '../../parts/SafeSvg';

export function Chart({ svg }: { svg: string }) {
  const [failed, setFailed] = useState(false);
  const save = async () => {
    try {
      const print = toPrintSvg(svg);
      const { w, h } = svgSize(svg);
      const bytes = await svgToJpg(print, w, h);
      downloadBytes(`${svgTitle(svg)}.jpg`, bytes, 'image/jpeg');
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  return (
    <figure class="chart-fig">
      <SafeSvg class="chart" onKeyDown={onChartKeys} svg={svg} />
      <figcaption class="chart-tools">
        <button class="btn ghost small" type="button" onClick={() => void save()}>
          {S.stats.saveImage}
        </button>
        {failed && <span class="hint" role="alert">{S.stats.saveImageFailed}</span>}
      </figcaption>
    </figure>
  );
}

/** 只放「另存圖片」：票選結果畫面用 HTML 長條列，圖片版仍由 SVG 產生。 */
export function ImageSave({ svg }: { svg: string }) {
  const [failed, setFailed] = useState(false);
  const save = async () => {
    try {
      const { w, h } = svgSize(svg);
      downloadBytes(`${svgTitle(svg)}.jpg`, await svgToJpg(toPrintSvg(svg), w, h), 'image/jpeg');
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  return (
    <div class="chart-tools">
      <button class="btn ghost small" type="button" onClick={() => void save()}>
        {S.stats.saveImage}
      </button>
      {failed && <span class="hint" role="alert">{S.stats.saveImageFailed}</span>}
    </div>
  );
}
