import { IStatsColumn } from '../api';
import { labels } from '../labels';

/** « 0,88 % » (virgule francaise) ; « — » si le taux est inconnu (table vide). */
export function formatRate(rate: number | null | undefined): string {
  if (rate === null || rate === undefined) {
    return labels.statsNone;
  }
  return `${(rate * 100).toFixed(2).replace('.', ',')} %`;
}

export function formatValue(value: string | number | null | undefined): string {
  return value === null || value === undefined || value === ''
    ? labels.statsNone
    : String(value);
}

export interface IMetricColumn {
  key: string;
  label: string;
  numeric: boolean;
  value(column: IStatsColumn): string;
}

/** Colonnes du tableau (metriques) ; les valeurs inapplicables a une famille donnent « — ». */
export const METRIC_COLUMNS: IMetricColumn[] = [
  {
    key: 'nonNull',
    get label() {
      return labels.statsNonNull;
    },
    numeric: true,
    value: c => formatValue(c.nonNull)
  },
  {
    key: 'nulls',
    get label() {
      return labels.statsNulls;
    },
    numeric: true,
    value: c => formatValue(c.nulls)
  },
  {
    key: 'nullRate',
    get label() {
      return labels.statsNullRate;
    },
    numeric: true,
    value: c => formatRate(c.nullRate)
  },
  {
    key: 'distinct',
    get label() {
      return labels.statsDistinct;
    },
    numeric: true,
    value: c => formatValue(c.distinct)
  },
  {
    key: 'min',
    get label() {
      return labels.statsMin;
    },
    numeric: false,
    value: c => formatValue(c.min)
  },
  {
    key: 'max',
    get label() {
      return labels.statsMax;
    },
    numeric: false,
    value: c => formatValue(c.max)
  },
  {
    key: 'avg',
    get label() {
      return labels.statsAvg;
    },
    numeric: true,
    value: c => formatValue(c.avg)
  },
  {
    key: 'stddev',
    get label() {
      return labels.statsStddev;
    },
    numeric: true,
    value: c => formatValue(c.stddev)
  },
  {
    key: 'minLength',
    get label() {
      return labels.statsMinLength;
    },
    numeric: true,
    value: c => formatValue(c.minLength)
  },
  {
    key: 'maxLength',
    get label() {
      return labels.statsMaxLength;
    },
    numeric: true,
    value: c => formatValue(c.maxLength)
  },
  {
    key: 'trues',
    get label() {
      return labels.statsTrues;
    },
    numeric: true,
    value: c => formatValue(c.trues)
  },
  {
    key: 'falses',
    get label() {
      return labels.statsFalses;
    },
    numeric: true,
    value: c => formatValue(c.falses)
  }
];

export type NullLevel = 'none' | 'low' | 'warn' | 'all';

export interface IColumnHighlight {
  nullLevel: NullLevel;
  /** Valeurs distinctes = valeurs non nulles (au moins 2) : cle potentielle. */
  unique: boolean;
  /** Une seule valeur distincte parmi au moins 2 valeurs. */
  constant: boolean;
  allNull: boolean;
  /** Part de nulles entre 0 et 1 (0 si inconnue), pour la barre. */
  rate: number;
}

/** Niveau de nulles : 0 neutre, > 0 info, >= 5 % avertissement, 100 % erreur (EXG-L7-12). */
export function nullLevel(rate: number | null | undefined): NullLevel {
  if (rate === null || rate === undefined || rate <= 0) {
    return 'none';
  }
  if (rate >= 1) {
    return 'all';
  }
  return rate >= 0.05 ? 'warn' : 'low';
}

/** Classe une colonne pour la mise en evidence ; sans erreur sur une table vide. */
export function classifyColumn(column: IStatsColumn): IColumnHighlight {
  const level = nullLevel(column.nullRate);
  const distinct = column.distinct;
  const nonNull = column.nonNull;
  const known = distinct !== null && distinct !== undefined;
  return {
    nullLevel: level,
    allNull: level === 'all' || (column.nulls > 0 && nonNull === 0),
    unique: known && nonNull >= 2 && distinct === nonNull,
    constant: known && nonNull >= 2 && distinct === 1,
    rate: Math.min(1, Math.max(0, column.nullRate ?? 0))
  };
}

/** Texte d'infobulle d'une cellule mise en evidence (la couleur ne suffit pas, EXG-L7-12). */
export function highlightHint(
  key: string,
  h: IColumnHighlight
): string | undefined {
  if (key === 'nullRate' || key === 'nulls') {
    return {
      none: labels.statsHintNone,
      low: labels.statsHintLow,
      warn: labels.statsHintWarn,
      all: labels.statsHintAllNull
    }[h.nullLevel];
  }
  if (key === 'distinct') {
    return h.unique
      ? labels.statsHintUnique
      : h.constant
        ? labels.statsHintConstant
        : undefined;
  }
  return undefined;
}
