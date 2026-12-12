import { IPreviewColumn, IStatsColumn, PreviewValue } from '../api';

/** Export CSV (EXG-L9-04) : UTF-8, virgule, `\n`, en-tete, NULL = champ vide. */

export type CsvCell = PreviewValue | undefined;

/** Un champ CSV : entre guillemets s'il contient `,`, `"`, un retour a la ligne ou une espace en bordure. */
export function csvField(value: CsvCell): string {
  if (value === null || value === undefined) {
    return '';
  }
  const text = typeof value === 'string' ? value : String(value);
  return /[",\r\n]/.test(text) || text !== text.trim()
    ? `"${text.replace(/"/g, '""')}"`
    : text;
}

export function toCsv(header: string[], rows: CsvCell[][]): string {
  const lines = [header.map(csvField).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvField).join(','));
  }
  return lines.join('\n') + '\n';
}

/** Lignes affichees d'un apercu ou d'un resultat SQL. */
export function resultCsv(
  columns: IPreviewColumn[],
  rows: PreviewValue[][]
): string {
  return toCsv(
    columns.map(c => c.name),
    rows
  );
}

/** En-tetes stables des statistiques (independants de la langue, EXG-L9-04). */
export const STATS_CSV_HEADER = [
  'column',
  'type',
  'family',
  'non_null',
  'nulls',
  'null_rate',
  'distinct',
  'min',
  'max',
  'avg',
  'stddev',
  'min_length',
  'max_length',
  'trues',
  'falses'
];

export function statsRows(columns: IStatsColumn[]): CsvCell[][] {
  return columns.map(c => [
    c.name,
    c.type,
    c.family,
    c.nonNull,
    c.nulls,
    c.nullRate,
    c.distinct,
    c.min,
    c.max,
    c.avg,
    c.stddev,
    c.minLength,
    c.maxLength,
    c.trues,
    c.falses
  ]);
}

export function statsCsv(columns: IStatsColumn[]): string {
  return toCsv(STATS_CSV_HEADER, statsRows(columns));
}
