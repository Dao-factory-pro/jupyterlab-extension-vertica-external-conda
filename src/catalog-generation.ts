/**
 * Generation du catalogue : incrementee a chaque actualisation (bouton ⟳, P-12). Les caches
 * du navigateur (auto-complétion) la comparent et se vident quand elle a changé.
 */
let generation = 0;

export function catalogGeneration(): number {
  return generation;
}

export function bumpCatalogGeneration(): void {
  generation += 1;
}
