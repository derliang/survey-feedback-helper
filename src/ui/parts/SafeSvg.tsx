import { isSafeSvg } from './safe-svg';

interface Props {
  svg: string;
  class?: string;
  role?: 'img';
  'aria-label'?: string;
  onKeyDown?: (e: KeyboardEvent) => void;
}

/**
 * 插入程式產生的 SVG 字串。全專案只有這裡可以用 dangerouslySetInnerHTML（eslint 規則與測試把關，#347）；
 * 字串沒通過 isSafeSvg 就不顯示。
 */
export function SafeSvg({ svg, ...rest }: Props) {
  const ok = isSafeSvg(svg);
  return <div {...rest} dangerouslySetInnerHTML={{ __html: ok ? svg : '' }} />;
}
