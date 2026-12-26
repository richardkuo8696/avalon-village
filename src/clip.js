const seg = globalThis.Intl?.Segmenter ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null;
/** 整理別人打的字：去掉控制字元，最多留 n 個「看得到的字」，不會把表情符號切成一半。 */
export function clip(text, n) {
  const s = String(text ?? '').slice(0, 400).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim();
  return (seg ? Array.from(seg.segment(s), (x) => x.segment) : Array.from(s)).slice(0, n).join('').slice(0, n * 11).trim();
}
