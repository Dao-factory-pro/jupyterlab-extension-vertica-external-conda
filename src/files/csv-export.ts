import { CsvCell } from './csv';

/**
 * Export CSV controle (E-05, D-111) : detection des donnees qui risquent de casser la lecture du fichier
 * (separateur, retours a la ligne, caracteres de controle) et traitement choisi par l'utilisateur.
 */

export type CsvSpecial =
  'keep' | 'remove' | 'space' | 'escape' | 'html' | 'url';

export type CsvAsk = 'risk' | 'always' | 'never';

export const CSV_DELIMITERS = [',', ';', '\t', '|'] as const;

export interface ICsvOptions {
  delimiter: string;
  /** Tous les champs non vides entre guillemets. */
  quoteAll: boolean;
  /** Traitement des retours a la ligne et caracteres de controle. */
  special: CsvSpecial;
  /** Marque d'ordre des octets UTF-8 en tete du fichier (Excel). */
  bom: boolean;
}

export const DEFAULT_CSV_OPTIONS: ICsvOptions = {
  delimiter: ',',
  quoteAll: false,
  special: 'keep',
  bom: false
};

/** Retours a la ligne, caracteres de controle (hors tabulation) et separateurs de ligne Unicode. */
// eslint-disable-next-line no-control-regex
const SPECIAL = /[\u0000-\u0008\u000A-\u001F\u007F\u0085\u2028\u2029]/g;

export interface ICsvReport {
  /** Champs contenant un retour a la ligne ou un caractere de controle. */
  special: number;
  /** Champs contenant le separateur. */
  separator: number;
  /** Premier separateur courant absent des donnees, ou null. */
  suggested: string | null;
  /** Vrai si au moins un des deux risques est present. */
  risky: boolean;
}

function text(value: CsvCell): string {
  return value === null || value === undefined ? '' : String(value);
}

function allCells(header: string[], rows: CsvCell[][]): string[] {
  const cells = [...header];
  for (const row of rows) {
    for (const cell of row) {
      cells.push(text(cell));
    }
  }
  return cells;
}

export function analyzeCsv(
  header: string[],
  rows: CsvCell[][],
  delimiter: string
): ICsvReport {
  let special = 0;
  let separator = 0;
  const present = new Set<string>();
  for (const cell of allCells(header, rows)) {
    if (cell === '') {
      continue;
    }
    SPECIAL.lastIndex = 0;
    if (SPECIAL.test(cell)) {
      special++;
    }
    if (cell.includes(delimiter)) {
      separator++;
    }
    for (const d of CSV_DELIMITERS) {
      if (cell.includes(d)) {
        present.add(d);
      }
    }
  }
  const suggested =
    CSV_DELIMITERS.find(d => d !== delimiter && !present.has(d)) ?? null;
  return { special, separator, suggested, risky: special + separator > 0 };
}

function code(c: string): number {
  return c.codePointAt(0) ?? 0;
}

/** Remplace les caracteres speciaux d'un champ selon le traitement choisi. */
export function cleanSpecial(value: string, mode: CsvSpecial): string {
  if (mode === 'keep') {
    return value;
  }
  return value.replace(SPECIAL, c => {
    switch (mode) {
      case 'remove':
        return '';
      case 'space':
        return ' ';
      case 'escape':
        return c === '\n'
          ? '\\n'
          : c === '\r'
            ? '\\r'
            : `\\u${code(c).toString(16).padStart(4, '0')}`;
      case 'html':
        return `&#${code(c)};`;
      default:
        return encodeURIComponent(c);
    }
  });
}

function field(value: CsvCell, options: ICsvOptions): string {
  if (value === null || value === undefined) {
    return '';
  }
  const raw = cleanSpecial(String(value), options.special);
  const needs =
    options.quoteAll ||
    raw.includes(options.delimiter) ||
    /["\r\n]/.test(raw) ||
    raw !== raw.trim();
  return needs ? `"${raw.replace(/"/g, '""')}"` : raw;
}

/** Fichier CSV complet : en-tete, lignes, `\n` final ; BOM UTF-8 en tete si demande. */
export function buildCsv(
  header: string[],
  rows: CsvCell[][],
  options: ICsvOptions = DEFAULT_CSV_OPTIONS
): string {
  const lines = [header.map(h => field(h, options)).join(options.delimiter)];
  for (const row of rows) {
    lines.push(row.map(c => field(c, options)).join(options.delimiter));
  }
  return (options.bom ? '\uFEFF' : '') + lines.join('\n') + '\n';
}

/** Lecteur CSV (RFC 4180) servant de controle : relit le texte produit. */
export function parseCsv(content: string, delimiter: string): string[][] {
  const source = content.startsWith('\uFEFF') ? content.slice(1) : content;
  const records: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (quoted) {
      if (c === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += c;
      }
    } else if (c === '"' && cell === '') {
      quoted = true;
    } else if (c === delimiter) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') {
        i++;
      }
      row.push(cell);
      records.push(row);
      row = [];
      cell = '';
    } else {
      cell += c;
    }
    i++;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    records.push(row);
  }
  return records;
}

/** Vrai si la relecture du CSV redonne exactement les valeurs attendues (apres traitement). */
export function roundTrips(
  header: string[],
  rows: CsvCell[][],
  options: ICsvOptions
): boolean {
  const parsed = parseCsv(buildCsv(header, rows, options), options.delimiter);
  const expected = [header, ...rows].map(r =>
    r.map(c => cleanSpecial(text(c), options.special))
  );
  return (
    parsed.length === expected.length &&
    parsed.every(
      (r, i) =>
        r.length === expected[i].length &&
        r.every((c, j) => c === expected[i][j])
    )
  );
}
