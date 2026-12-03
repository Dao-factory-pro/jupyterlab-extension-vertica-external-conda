import { IObjectInfo, PreviewValue } from '../api';
import { labels } from '../labels';

export type CellKind = 'null' | 'number' | 'text';

export interface IFormattedCell {
  text: string;
  kind: CellKind;
  /** Infobulle : valeur complete (jusqu'a 1 000 caracteres, EXG-L6-06). */
  title?: string;
  truncated: boolean;
}

const NUMERIC_TYPE =
  /^(int|integer|bigint|smallint|tinyint|numeric|decimal|number|float|double|real|money)/i;

/** Colonne numerique : valeurs alignees a droite (EXG-L6-06). */
export function isNumericType(type: string): boolean {
  return NUMERIC_TYPE.test(type.trim());
}

/** Prepare l'affichage d'une cellule ; NULL reste distinct de la chaine "NULL". */
export function formatCell(
  value: PreviewValue,
  type: string,
  truncated: boolean
): IFormattedCell {
  if (value === null) {
    return { text: 'NULL', kind: 'null', truncated: false };
  }
  const text = typeof value === 'string' ? value : String(value);
  const numeric =
    typeof value === 'number' || (isNumericType(type) && !truncated);
  return {
    text: truncated ? `${text}…` : text,
    kind: numeric ? 'number' : 'text',
    title: text,
    truncated
  };
}

/** Ensemble des cellules tronquees, indexe par "ligne:colonne". */
export function truncatedSet(pairs: [number, number][]): Set<string> {
  return new Set(pairs.map(([r, c]) => `${r}:${c}`));
}

/** « Table », « Table temporaire » ou « Vue » (EXG-L6-11). */
export function formatObjectType(info: IObjectInfo | null): string {
  if (!info) {
    return labels.statsNone;
  }
  if (info.kind === 'view') {
    return labels.infoTypeView;
  }
  return info.temporary ? labels.infoTypeTemp : labels.infoTypeTable;
}

/** Date de creation lisible (fuseau local) ; « — » si inconnue ou invalide. */
export function formatCreated(iso: string | null | undefined): string {
  if (!iso) {
    return labels.statsNone;
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
}

/** « ≈ 1 234 567 » ; « — » si la taille est inconnue (vue, droits insuffisants). */
export function formatEstimatedRows(rows: number | null | undefined): string {
  return rows === null || rows === undefined
    ? labels.statsNone
    : `≈ ${rows.toLocaleString('fr-FR')}`;
}
