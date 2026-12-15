import { capped } from '../server-limits';
import { buildCsv, DEFAULT_CSV_OPTIONS } from '../files/csv-export';

declare const require: (name: string) => {
  readFileSync(file: string, enc: string): string;
};
declare const process: { cwd(): string };
const read = (file: string): string =>
  require('fs').readFileSync(`${process.cwd()}/${file}`, 'utf-8');

describe('lot 29', () => {
  it('CA-L29-01 : le plafond effectif est le plus bas des deux', () => {
    expect(capped(100000, 5000)).toBe(5000);
    expect(capped(2000, 100000)).toBe(2000);
    expect(capped(2000, undefined)).toBe(2000);
  });

  it('CA-L29-02 : valeurs par défaut des réglages et descriptions', () => {
    const props = JSON.parse(read('schema/plugin.json')).properties;
    expect(props.previewDefaultRows.default).toBe(1000);
    expect(props.sqlDefaultRows.default).toBe(1000);
    expect(props.previewMaxRows.default).toBe(100000);
    expect(props.sqlMaxRows.default).toBe(100000);
    expect(props.previewMaxRows.description).toContain('VEXP_PREVIEW_MAX_ROWS');
    expect(props.sqlMaxRows.description).toContain('VEXP_SQL_MAX_ROWS');
    expect(props.statsMaxSampleRows.description).toContain('10 000 000');
  });

  it('CA-L29-03 : jamais de BOM, plus de réglages csvBom ni selectInsertTemplate', () => {
    const out = buildCsv(['a'], [[1]], DEFAULT_CSV_OPTIONS);
    expect(out.charCodeAt(0)).not.toBe(0xfeff);
    const props = JSON.parse(read('schema/plugin.json')).properties;
    expect(props.csvBom).toBeUndefined();
    expect(props.selectInsertTemplate).toBeUndefined();
  });

  it('CA-L29-04 : le menu ⋯ propose les trois langues', () => {
    const src = read('src/panel.tsx');
    expect(src).toContain("['auto', labels.languageAuto]");
    expect(src).toContain("['fr', 'Français']");
    expect(src).toContain("['en', 'English']");
    expect(src).toContain('model.languageControl?.get() === value');
  });

  it('CA-L30-02 : les aides citent raccourcis, plafonds et comptage', () => {
    const src = read('src/labels.ts');
    expect(src).toContain('Alt + double-clic sur une table');
    expect(src).toContain('Alt + double-click on a table');
    expect(src).toContain('100 000');
    expect(src).toContain('« Compter »');
    expect(src).toContain('“Count”');
  });
});
