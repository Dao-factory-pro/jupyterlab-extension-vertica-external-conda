/**
 * Fenetrage (D-132) : au-dela de ce nombre de lignes, seules celles qui sont a l'ecran (et quelques-unes
 * au-dessus et au-dessous) sont dessinees. Un schema de milliers de vues figeait l'interface.
 */
export const WINDOW_THRESHOLD = 150;
const OVERSCAN = 12;
export const ROW_HEIGHT = 24;
export const HEADING_HEIGHT = 22;
export const STATUS_HEIGHT = 32;

/** Premier et dernier indices (exclu) a dessiner, d'apres les hauteurs cumulees. */
export function windowRange(
  heights: number[],
  scrollTop: number,
  viewport: number
): { start: number; end: number; before: number; after: number } {
  let offset = 0;
  let start = 0;
  while (start < heights.length && offset + heights[start] <= scrollTop) {
    offset += heights[start++];
  }
  let end = start;
  let covered = offset;
  while (end < heights.length && covered < scrollTop + viewport) {
    covered += heights[end++];
  }
  const first = Math.max(0, start - OVERSCAN);
  const last = Math.min(heights.length, end + OVERSCAN);
  let before = 0;
  for (let i = 0; i < first; i++) {
    before += heights[i];
  }
  let after = 0;
  for (let i = last; i < heights.length; i++) {
    after += heights[i];
  }
  return { start: first, end: last, before, after };
}
