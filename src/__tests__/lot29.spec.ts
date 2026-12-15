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
    // D-133 : les trois choix sont dans un sous-menu « Langue », pas à plat dans le menu.
    expect(src).toContain(
      'label: labels.language,\n                      children:'
    );
    expect(src).toContain('jp-VerticaExplorer-submenu');
    expect(src).toContain("['fr', 'Français']");
    expect(src).toContain("['en', 'English']");
    expect(src).toContain('model.languageControl?.get() === value');
  });

  it('CA-L30-02 : les aides citent raccourcis, plafonds et comptage', () => {
    const src = read('src/labels.ts');
    expect(src).toContain('**Alt + double-clic** : ouvre l’aperçu');
    expect(src).toContain('**Alt + double-click**: opens the preview');
    // D-134 : plus de raccourci Ctrl + Alt + double-clic.
    expect(src).not.toMatch(/Ctrl \+ Alt/);
    expect(src).toContain('100 000');
    expect(src).toContain('« Compter »');
    expect(src).toContain('“Count”');
  });

  it('CA-L30-03 : chaque ligne d’aide commence par son sujet en gras, rendu en puces', () => {
    const src = read('src/labels.ts');
    const bodies =
      src.match(/help(?:Panel|Preview|Stats|Sql)Body: \[[\s\S]*?\]\.join/g) ??
      [];
    expect(bodies).toHaveLength(8);
    for (const body of bodies) {
      const lines = body.match(/^ {4}'.*'.?$/gm) ?? [];
      for (const line of lines) {
        const text = line.trim().replace(/^'/, '');
        if (text.startsWith('## ')) {
          continue;
        }
        expect(text).toMatch(/^(! )?\*\*[^*]+\*\*/);
      }
    }
    const help = read('src/help.tsx');
    expect(help).toContain('<strong');
    expect(help).toContain('formatHelpLine(item)');
    const css = read('style/base.css');
    expect(css).toMatch(/helpEssentials \{[^}]*list-style: disc/);
  });
});
