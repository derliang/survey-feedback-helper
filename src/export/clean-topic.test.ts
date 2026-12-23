import { describe, expect, it } from 'vitest';
import { cleanTopic } from './model';

describe('cleanTopic（#298）', () => {
  it('去掉回覆／回應／Form Responses 字尾', () => {
    for (const s of ['分組報告 (回覆)', '分組報告 (回覆) - 表單回覆 1', '分組報告 - 表單回應 1', '分組報告 (Responses) - Form Responses 2', '分組報告 (回應)']) expect(cleanTopic(s)).toBe('分組報告');
  });
  it('事項名稱本身的字不動', () => {
    expect(cleanTopic('讀書會 - 回應與討論')).toBe('讀書會 - 回應與討論');
    expect(cleanTopic('表單回覆 1 的整理')).toBe('表單回覆 1 的整理');
  });
});
