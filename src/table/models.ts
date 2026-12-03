import { IPreviewColumn, IStatsColumn, PreviewValue } from '../api';
import { isNumericType } from '../preview/format';
import { METRIC_COLUMNS } from '../stats/format';
import { CellValue } from './filter';
import { ITableModel, TableState } from './state';

/** Modele d'un tableau de lignes (apercu, resultat SQL) : texte affiche = valeur en chaine. */
export function rowsModel(
  columns: IPreviewColumn[],
  rows: PreviewValue[][]
): ITableModel {
  const numeric = columns.map(c => isNumericType(c.type));
  return {
    rowCount: rows.length,
    columnCount: columns.length,
    text: (row, col) => {
      const value = rows[row][col];
      return value === null || value === undefined ? null : String(value);
    },
    value: (row, col) => rows[row][col],
    numeric: col => numeric[col] ?? false
  };
}

/** Valeur brute (triable) d'une colonne de statistiques ; le taux de NULL est en pourcentage. */
function statValue(column: IStatsColumn, key: string): CellValue {
  switch (key) {
    case 'nullRate':
      return column.nullRate === null || column.nullRate === undefined
        ? null
        : column.nullRate * 100;
    case 'nonNull':
      return column.nonNull;
    case 'nulls':
      return column.nulls;
    case 'distinct':
      return column.distinct;
    case 'min':
      return column.min;
    case 'max':
      return column.max;
    case 'avg':
      return column.avg;
    case 'stddev':
      return column.stddev;
    case 'minLength':
      return column.minLength;
    case 'maxLength':
      return column.maxLength;
    case 'trues':
      return column.trues;
    case 'falses':
      return column.falses;
    default:
      return null;
  }
}

/** Colonnes du tableau des statistiques : nom, type, puis les metriques (EXG-L11-07). */
export function statsColumnCount(): number {
  return 2 + METRIC_COLUMNS.length;
}

/**
 * Metriques a afficher : celles qui ont au moins une valeur dans le resultat (indices dans
 * `METRIC_COLUMNS`). Une colonne entierement vide (par exemple `trues`/`falses` sans colonne booleenne)
 * n'est pas affichee : le tableau reste lisible sur un ecran etroit. L'export CSV les garde toutes.
 */
export function usedMetricIndexes(columns: IStatsColumn[]): number[] {
  const used: number[] = [];
  METRIC_COLUMNS.forEach((metric, index) => {
    if (
      columns.some(c => {
        const value = statValue(c, metric.key);
        return value !== null && value !== undefined && value !== '';
      })
    ) {
      used.push(index);
    }
  });
  return used;
}

/** Modele du tableau des statistiques : filtre sur le texte affiche, tri sur la valeur brute. */
export function statsModel(columns: IStatsColumn[]): ITableModel {
  const metrics = METRIC_COLUMNS;
  const present = (value: CellValue): boolean =>
    value !== null && value !== undefined && value !== '';
  return {
    rowCount: columns.length,
    columnCount: statsColumnCount(),
    text: (row, col) => {
      const column = columns[row];
      if (col === 0) {
        return column.name;
      }
      if (col === 1) {
        return column.type;
      }
      const metric = metrics[col - 2];
      return present(statValue(column, metric.key))
        ? metric.value(column)
        : null;
    },
    value: (row, col) => {
      const column = columns[row];
      if (col === 0) {
        return column.name;
      }
      if (col === 1) {
        return column.type;
      }
      return statValue(column, metrics[col - 2].key);
    },
    numeric: col => col >= 2 && metrics[col - 2].numeric
  };
}

/** Lignes visibles d'un tableau, dans l'ordre affiche (pour l'export CSV, EXG-L11-06). */
export function visibleRows<T>(
  items: readonly T[],
  model: ITableModel,
  state: TableState
): T[] {
  return state.indices(model).map(i => items[i]);
}
