import type { ILoadAnalysis } from '../api';
import { englishLabels, frenchLabels } from '../labels';
import {
  appendMapping,
  buildRequest,
  formatBytes,
  initialForm,
  loadBlocker,
  loadFilter,
  rejectError,
  suggestTable,
  tableNameError
} from '../load/form';

declare const require: (name: string) => {
  readFileSync(file: string, enc: string): string;
};
declare const process: { cwd(): string };
const read = (file: string): string =>
  require('fs').readFileSync(`${process.cwd()}/${file}`, 'utf-8');

const ANALYSIS: ILoadAnalysis = {
  format: 'csv',
  compression: null,
  sizeBytes: 2048,
  maxBytes: 100 * 1024 * 1024,
  delimiter: ';',
  quote: '"',
  header: true,
  recordTerminator: '\r\n',
  columns: [
    { name: 'id', type: 'INTEGER' },
    { name: 'nom', type: 'VARCHAR(80)' }
  ],
  rows: [['1', 'Ana']],
  sampledRows: 1,
  sampleComplete: true,
  warnings: []
};

describe('CA-L31-08 formulaire de chargement', () => {
  it('le sélecteur ne propose que CSV et CSV compressé', () => {
    const f = (name: string) => loadFilter({ type: 'file', name });
    for (const ok of ['a.csv', 'a.CSV', 'a.csv.gz', 'a.txt.bz2', 'a.csv.zst']) {
      expect(f(ok)).toEqual({});
    }
    for (const no of [
      'a.xlsx',
      'a.sql',
      'a.gz',
      'a.csv.zip',
      'a.parquet',
      'a.ipynb'
    ]) {
      expect(f(no)).toBeNull();
    }
    expect(loadFilter({ type: 'directory', name: 'data' })).toEqual({});
  });

  it('nom de table, rejets et nom proposé', () => {
    expect(tableNameError('')).toBe('empty');
    expect(tableNameError('  ')).toBe('empty');
    expect(tableNameError('x'.repeat(129))).toBe('long');
    expect(tableNameError('a\nb')).toBe('control');
    expect(tableNameError('ventes 2026')).toBeNull();
    expect(rejectError('100')).toBe(false);
    expect(rejectError('0')).toBe(false);
    expect(rejectError('-1')).toBe(true);
    expect(rejectError('1000000')).toBe(true);
    expect(rejectError('')).toBe(true);
    expect(suggestTable('Ventes 2026-01.csv.gz')).toBe('ventes_2026_01');
    expect(suggestTable('2026.csv')).toBe('t_2026');
    expect(formatBytes(512)).toBe('512 o');
    expect(formatBytes(1536)).toBe('1.5 Ko');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 Mo');
  });

  it('création : requête avec noms et types modifiés ; ajout : appariement par position', () => {
    const form = initialForm(ANALYSIS, 'clients');
    expect(form.mode).toBe('create');
    expect(loadBlocker(form)).toBeNull();
    form.columns[1] = { name: ' prenom ', type: 'VARCHAR(255)' };
    const request = buildRequest(form, 'prod', 'ventes', 'data/c.csv');
    expect(request).toMatchObject({
      connection: 'prod',
      path: 'data/c.csv',
      mode: 'create',
      schema: 'ventes',
      table: 'clients',
      delimiter: ';',
      quote: '"',
      header: true,
      recordTerminator: '\r\n',
      rejectMax: 100
    });
    expect(request.columns).toEqual([
      { name: 'id', type: 'INTEGER' },
      { name: 'prenom', type: 'VARCHAR(255)' }
    ]);
    const append = { ...form, mode: 'append' as const, targetColumns: null };
    expect(loadBlocker(append)).toBe('mapping');
    expect(appendMapping(append)).toBeNull();
    const mapped = { ...append, targetColumns: ['a', 'b'] };
    expect(loadBlocker(mapped)).toBeNull();
    expect(buildRequest(mapped, 'prod', 'ventes', 'p').columns).toEqual([
      { name: 'a' },
      { name: 'b' }
    ]);
    expect(loadBlocker({ ...mapped, targetColumns: ['a'] })).toBe('mapping');
    expect(loadBlocker({ ...form, table: ' ' })).toBe('table');
    expect(loadBlocker({ ...form, rejectMax: 'x' })).toBe('reject');
    expect(
      loadBlocker({ ...form, columns: [{ name: ' ', type: 'DATE' }] })
    ).toBe('column');
  });

  it('libellés FR/EN et entrée uniquement dans le menu ⋯ (schémas épinglés d’abord)', () => {
    for (const key of [
      'loadFileMenu',
      'loadTitle',
      'loadConfirm',
      'loadDone',
      'loadRejectMax',
      'loadMappingError',
      'loadDelimTab'
    ] as const) {
      expect(frenchLabels[key]).toBeTruthy();
      expect(englishLabels[key]).toBeTruthy();
      expect(englishLabels[key]).not.toMatch(/[éèêàçùôîâû«»]/);
    }
    const src = read('src/index.ts');
    expect(src).toContain('model.loadFileControl');
    expect(src).not.toContain('vertica-explorer:load-file');
    expect(read('src/panel.tsx')).toContain('labels.loadFileMenu');
    const model = read('src/tree/model.ts');
    expect(model).toContain('loadTargetSchemas');
    expect(model).toMatch(
      /isPinned\(n\)\),\s*\.\.\.ok\.filter\(n => !this\.isPinned/
    );
    expect(read('src/load/dialog.tsx')).toContain('labels.loadSchema');
  });
});
