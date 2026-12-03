/**
 * Fenetre de virtualisation : indices [debut, fin) a afficher pour une zone defilee.
 * Utilisee pour les lignes et pour les colonnes (EXG-L6-10).
 */
export function visibleRange(
  scroll: number,
  viewport: number,
  itemSize: number,
  count: number,
  overscan = 5
): [number, number] {
  if (count <= 0 || itemSize <= 0) {
    return [0, 0];
  }
  const first = Math.floor(Math.max(scroll, 0) / itemSize);
  const last = Math.ceil(
    (Math.max(scroll, 0) + Math.max(viewport, 0)) / itemSize
  );
  return [Math.max(0, first - overscan), Math.min(count, last + overscan)];
}
