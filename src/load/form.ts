/** Formulaire du chargement d'un fichier local (lot 31) : logique pure, testable sans JupyterLab. */
import type { ILoadAnalysis, ILoadColumn, ILoadRequest } from '../api';

/** Extensions proposées par le sélecteur de fichiers (EXG-L31-01). */
export const LOAD_FILE = /\.(csv|tsv|txt|psv)(\.(gz|bz2|zst))?$/i;

export function loadFilter(model: {
  type: string;
  name: string;
}): Record<string, never> | null {
  return model.type === 'directory' || LOAD_FILE.test(model.name) ? {} : null;
}

/** Types proposés dans la liste déroulante (le type deviné y figure toujours). */
export const TYPE_CHOICES = [
  'VARCHAR(80)',
  'VARCHAR(255)',
  'VARCHAR(65000)',
  'INTEGER',
  'FLOAT',
  'BOOLEAN',
  'DATE',
  'TIMESTAMP',
  'TIMESTAMPTZ'
];

export const DELIMITER_CHOICES: { value: string; key: string }[] = [
  { value: ',', key: 'comma' },
  { value: ';', key: 'semicolon' },
  { value: '\t', key: 'tab' },
  { value: '|', key: 'pipe' },
  { value: ':', key: 'colon' }
];

export interface ILoadForm {
  analysis: ILoadAnalysis;
  delimiter: string;
  header: boolean;
  nullText: string;
  rejectMax: string;
  mode: 'create' | 'append';
  table: string;
  /** Colonnes (nom et type) à créer ; modifiables. */
  columns: ILoadColumn[];
  /** Colonnes de la table existante (mode « ajouter »), dans l'ordre ; null tant qu'elles ne sont pas lues. */
  targetColumns: string[] | null;
}

/** Nom de table accepté, ou le motif du refus (clé de libellé) ; null si valide. */
export function tableNameError(
  name: string
): 'empty' | 'long' | 'control' | null {
  const trimmed = name.trim();
  if (trimmed === '') {
    return 'empty';
  }
  if (trimmed.length > 128) {
    return 'long';
  }
  // eslint-disable-next-line no-control-regex
  return /[\u0000-\u001f]/.test(trimmed) ? 'control' : null;
}

export function rejectError(text: string): boolean {
  return !/^\d{1,6}$/.test(text.trim()) || Number(text) > 100000;
}

/** Colonnes de la table existante qui reçoivent celles du fichier, ou null si le nombre diffère. */
export function appendMapping(form: ILoadForm): string[] | null {
  const target = form.targetColumns;
  if (target === null || target.length !== form.columns.length) {
    return null;
  }
  return target;
}

export function initialForm(analysis: ILoadAnalysis, table: string): ILoadForm {
  return {
    analysis,
    delimiter: analysis.delimiter ?? ',',
    header: analysis.header ?? true,
    nullText: '',
    rejectMax: '100',
    mode: 'create',
    table,
    columns: analysis.columns.map(c => ({ ...c })),
    targetColumns: null
  };
}

/** Nom de table proposé d'après le nom du fichier : lettres, chiffres et soulignés. */
export function suggestTable(fileName: string): string {
  const base = fileName.replace(LOAD_FILE, '');
  const clean = base
    .replace(/[^\p{L}\p{N}_]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  return /^\d/.test(clean) ? `t_${clean}` : clean;
}

/** Raison qui empêche de charger, ou null. */
export function loadBlocker(form: ILoadForm): string | null {
  if (tableNameError(form.table) !== null) {
    return 'table';
  }
  if (rejectError(form.rejectMax)) {
    return 'reject';
  }
  if (form.columns.some(c => c.name.trim() === '')) {
    return 'column';
  }
  if (form.mode === 'append' && appendMapping(form) === null) {
    return 'mapping';
  }
  return null;
}

/** Corps de la requête de chargement (sans la confirmation, ajoutée à l'envoi). */
export function buildRequest(
  form: ILoadForm,
  connection: string,
  schema: string,
  path: string
): ILoadRequest {
  const columns =
    form.mode === 'create'
      ? form.columns.map(c => ({ name: c.name.trim(), type: c.type }))
      : (appendMapping(form) ?? []).map(name => ({ name }));
  return {
    connection,
    path,
    mode: form.mode,
    schema,
    table: form.table.trim(),
    columns,
    delimiter: form.delimiter,
    quote: form.analysis.quote ?? undefined,
    header: form.header,
    null: form.nullText,
    recordTerminator: form.analysis.recordTerminator ?? undefined,
    rejectMax: Number(form.rejectMax)
  };
}

export function formatBytes(n: number): string {
  if (n < 1024) {
    return `${n} o`;
  }
  if (n < 1024 * 1024) {
    return `${(n / 1024).toFixed(1)} Ko`;
  }
  return `${(n / (1024 * 1024)).toFixed(1)} Mo`;
}
