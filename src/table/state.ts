import {
  CellValue,
  ICellInfo,
  CellPredicate,
  parseFilter,
  splitInput,
  toNumber
} from './filter';

/** Tableau en memoire (apercu, resultat SQL, statistiques) vu par les filtres et les tris. */
export interface ITableModel {
  rowCount: number;
  columnCount: number;
  /** Texte affiche (`null` = valeur absente). */
  text(row: number, col: number): string | null;
  /** Valeur servant aux comparaisons et au tri. */
  value(row: number, col: number): CellValue;
  numeric(col: number): boolean;
}

export type SortDirection = 'asc' | 'desc';

export interface ISort {
  column: number;
  direction: SortDirection;
}

export const MAX_SUGGESTIONS = 50;
export const DEFAULT_COLUMN_WIDTH = 160;
export const MIN_COLUMN_WIDTH = 60;
export const MAX_COLUMN_WIDTH = 800;

/** Cellule choisie et ancre de la selection (coordonnees d'affichage : ligne visible, colonne). */
export interface ISelection {
  anchorRow: number;
  anchorCol: number;
  row: number;
  col: number;
}

const COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base'
});

function info(model: ITableModel, row: number, col: number): ICellInfo {
  return {
    text: model.text(row, col),
    value: model.value(row, col),
    numeric: model.numeric(col)
  };
}

/** Filtres par colonne et tri d'un tableau (EXG-L11-01 a 05) ; l'etat survit aux rendus. */
export class TableState {
  version = 0;
  /** Change seulement quand les filtres ou le tri changent (cle du cache des lignes visibles). */
  private _dataVersion = 0;
  private _showFilters = false;
  private _widths = new Map<number, number>();
  private _selection: ISelection | null = null;
  private _filters = new Map<number, string>();
  private _sort: ISort | null = null;
  private _listeners = new Set<() => void>();
  private _cache: {
    model: ITableModel;
    version: number;
    rows: number;
    indices: number[];
  } | null = null;

  subscribe = (listener: () => void): (() => void) => {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  private _emit(data = true): void {
    this.version++;
    if (data) {
      this._dataVersion++;
    }
    this._listeners.forEach(l => l());
  }

  /** Ligne de filtres visible : demandee, ou imposee par un filtre actif (E2). */
  get filtersVisible(): boolean {
    return this._showFilters || this.filtered;
  }

  toggleFilters(): void {
    if (!this.filtered) {
      this._showFilters = !this._showFilters;
      this._emit(false);
    }
  }

  /** Largeur d'une colonne (E3). */
  width(column: number): number {
    return this._widths.get(column) ?? DEFAULT_COLUMN_WIDTH;
  }

  setWidth(column: number, width: number): void {
    const clamped = Math.round(
      Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, width))
    );
    if (this.width(column) !== clamped) {
      this._widths.set(column, clamped);
      this._emit(false);
    }
  }

  get selection(): ISelection | null {
    return this._selection;
  }

  setSelection(selection: ISelection | null): void {
    this._selection = selection;
    this._emit(false);
  }

  /** Nouveau resultat : filtres, tri, largeurs et selection repartent de zero (EXG-L11-05). */
  newResult(): void {
    this._filters.clear();
    this._sort = null;
    this._widths.clear();
    this._selection = null;
    this._emit();
  }

  get sort(): ISort | null {
    return this._sort;
  }

  filter(column: number): string {
    return this._filters.get(column) ?? '';
  }

  /** Au moins un filtre non vide, ou un tri. */
  get active(): boolean {
    return this._sort !== null || this.filtered;
  }

  /** Au moins un filtre non vide. */
  get filtered(): boolean {
    return [...this._filters.values()].some(text => text.trim() !== '');
  }

  setFilter(column: number, text: string): void {
    if (text === '') {
      this._filters.delete(column);
    } else {
      this._filters.set(column, text);
    }
    this._emit();
  }

  /** Clic sur un nom de colonne : croissant, decroissant, aucun (EXG-L11-04). */
  toggleSort(column: number): void {
    const current = this._sort;
    if (current === null || current.column !== column) {
      this._sort = { column, direction: 'asc' };
    } else if (current.direction === 'asc') {
      this._sort = { column, direction: 'desc' };
    } else {
      this._sort = null;
    }
    this._emit();
  }

  /** Remet filtres et tri a zero (nouveau resultat, EXG-L11-05). */
  reset(): void {
    if (!this.active) {
      return;
    }
    this._filters.clear();
    this._sort = null;
    this._emit();
  }

  /** Indices des lignes visibles, filtres appliques puis tri ; l'ordre d'origine sans tri. */
  indices(model: ITableModel): number[] {
    const cache = this._cache;
    if (
      cache &&
      cache.model === model &&
      cache.version === this._dataVersion &&
      cache.rows === model.rowCount
    ) {
      return cache.indices;
    }
    const predicates: [number, CellPredicate][] = [];
    for (const [column, text] of this._filters) {
      const predicate = parseFilter(text);
      if (predicate !== null && column < model.columnCount) {
        predicates.push([column, predicate]);
      }
    }
    let indices: number[] = [];
    for (let row = 0; row < model.rowCount; row++) {
      if (predicates.every(([c, p]) => p(info(model, row, c)))) {
        indices.push(row);
      }
    }
    const sort = this._sort;
    if (sort !== null && sort.column < model.columnCount) {
      indices = sortIndices(model, indices, sort);
    }
    this._cache = {
      model,
      version: this._dataVersion,
      rows: model.rowCount,
      indices
    };
    return indices;
  }
}

/** Tri stable ; les valeurs absentes toujours en dernier, dans les deux sens (EXG-L11-04). */
export function sortIndices(
  model: ITableModel,
  indices: number[],
  sort: ISort
): number[] {
  const { column, direction } = sort;
  const sign = direction === 'asc' ? 1 : -1;
  const numeric = model.numeric(column);
  const keyed = indices.map(row => {
    const text = model.text(row, column);
    const number = numeric ? toNumber(model.value(row, column) ?? text) : null;
    return { row, text, number };
  });
  const missing = (k: (typeof keyed)[number]): boolean =>
    k.text === null || (numeric && k.number === null);
  keyed.sort((a, b) => {
    const ma = missing(a);
    const mb = missing(b);
    if (ma || mb) {
      return ma && mb ? a.row - b.row : ma ? 1 : -1;
    }
    const order = numeric
      ? (a.number as number) - (b.number as number)
      : COLLATOR.compare(a.text as string, b.text as string);
    return order === 0 ? a.row - b.row : sign * order;
  });
  return keyed.map(k => k.row);
}

/**
 * Valeurs proposees pour completer le filtre d'une colonne (EXG-L11-03) : celles de l'echantillon qui
 * contiennent le texte en cours de saisie, les plus frequentes d'abord ; `NULL` si la colonne en contient.
 * Chaque proposition remplace toute la saisie (elle reprend le debut deja tape).
 */
export function suggestions(
  model: ITableModel,
  column: number,
  input: string,
  limit: number = MAX_SUGGESTIONS
): string[] {
  const { prefix, needle } = splitInput(input);
  const lower = needle.trim().toLowerCase();
  const counts = new Map<string, number>();
  let hasNull = false;
  for (let row = 0; row < model.rowCount; row++) {
    const text = model.text(row, column);
    if (text === null) {
      hasNull = true;
    } else if (lower === '' || text.toLowerCase().includes(lower)) {
      counts.set(text, (counts.get(text) ?? 0) + 1);
    }
  }
  const values = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || COLLATOR.compare(a[0], b[0]))
    .map(([text]) => text);
  const out = values.slice(0, limit);
  if (hasNull && 'null'.startsWith(lower) && !prefix.includes('!')) {
    out.unshift('NULL');
  }
  return out.slice(0, limit).map(value => prefix + value);
}
