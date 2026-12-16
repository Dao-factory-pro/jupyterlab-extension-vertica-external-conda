import { ServerConnection } from '@jupyterlab/services';

import { getHealth } from '../api';
import {
  englishLabels,
  frenchLabels,
  germanLabels,
  getLanguage,
  italianLabels,
  labels,
  onLanguageChange,
  resolveLanguage,
  setLanguage,
  spanishLabels
} from '../labels';
import { computeCompletions } from '../sql/completion';
import { METRIC_COLUMNS } from '../stats/format';

afterEach(() => setLanguage('fr'));

describe('labels', () => {
  it('le panneau s’intitule « Vertica »', () => {
    expect(labels.panelTitle).toEqual('Vertica');
  });
});

describe('CA-L0-08 libellés français et anglais', () => {
  const placeholders = (text: string) =>
    (text.match(/\{[a-z]+\}/g) ?? []).sort().join(',');

  it('les deux langues ont exactement les mêmes clés, aucune valeur vide', () => {
    expect(Object.keys(englishLabels).sort()).toEqual(
      Object.keys(frenchLabels).sort()
    );
    for (const [key, value] of Object.entries(englishLabels)) {
      expect(value.trim().length).toBeGreaterThan(0);
      expect(placeholders(value)).toEqual(
        placeholders((frenchLabels as Record<string, string>)[key])
      );
    }
  });

  it('l’anglais ne contient ni lettre accentuée française ni « é » oublié', () => {
    const accented = /[éèêàçùôîâû«»]/;
    const offenders = Object.entries(englishLabels).filter(([, v]) =>
      accented.test(v)
    );
    expect(offenders).toEqual([]);
  });

  it('les libellés les plus visibles sont réellement traduits', () => {
    for (const key of [
      'connectionLabel',
      'refresh',
      'preview',
      'generateSelect',
      'sqlRun',
      'statsNullRate',
      'copyName'
    ] as const) {
      expect(englishLabels[key]).not.toEqual(frenchLabels[key]);
    }
  });
});

describe('D-138 allemand, espagnol, italien', () => {
  const others = [germanLabels, spanishLabels, italianLabels];
  it('mêmes clés, mêmes marqueurs {x}, aucun libellé vide', () => {
    for (const dict of others) {
      expect(Object.keys(dict).sort()).toEqual(
        Object.keys(frenchLabels).sort()
      );
      for (const key of Object.keys(frenchLabels) as (keyof typeof dict)[]) {
        expect(dict[key].trim()).not.toBe('');
        const marks = (t: string) => (t.match(/\{\w+\}/g) ?? []).sort();
        expect(marks(dict[key])).toEqual(marks(englishLabels[key]));
      }
    }
  });
  it('les aides ont la même structure que l’anglais', () => {
    for (const dict of others) {
      for (const key of [
        'helpPanelBody',
        'helpPreviewBody',
        'helpStatsBody',
        'helpSqlBody'
      ] as const) {
        const shape = (t: string) =>
          t
            .split('\n')
            .map(l =>
              l.startsWith('## ') ? '##' : l.startsWith('! ') ? '!' : '*'
            );
        expect(shape(dict[key])).toEqual(shape(englishLabels[key]));
        for (const line of dict[key].split('\n')) {
          if (!line.startsWith('## ')) {
            expect(line).toMatch(/\*\*[^*]+\*\*/);
          }
        }
      }
    }
  });
  it('changer de langue bascule les libellés', () => {
    setLanguage('de');
    expect(labels.refresh).toBe('Aktualisieren');
    setLanguage('es');
    expect(labels.refresh).toBe('Actualizar');
    setLanguage('it');
    expect(labels.refresh).toBe('Aggiorna');
    setLanguage('fr');
  });
});

describe('CA-L0-09 choix et changement de langue', () => {
  it('auto suit la langue de JupyterLab ; fr et en sont forcés', () => {
    expect(resolveLanguage('auto', 'fr_FR')).toBe('fr');
    expect(resolveLanguage('auto', 'fr')).toBe('fr');
    expect(resolveLanguage('auto', 'en')).toBe('en');
    expect(resolveLanguage('auto', 'de_DE')).toBe('de');
    expect(resolveLanguage('auto', 'es')).toBe('es');
    expect(resolveLanguage('auto', 'it_IT')).toBe('it');
    expect(resolveLanguage('auto', 'pt_BR')).toBe('en');
    expect(resolveLanguage('it', 'fr')).toBe('it');
    expect(resolveLanguage('auto', undefined)).toBe('en');
    expect(resolveLanguage(undefined, 'fr_FR')).toBe('fr');
    expect(resolveLanguage('en', 'fr_FR')).toBe('en');
    expect(resolveLanguage('fr', 'en')).toBe('fr');
  });

  it('changer de langue change les libellés et prévient les abonnés', () => {
    const calls: string[] = [];
    const off = onLanguageChange(() => calls.push(getLanguage()));
    expect(labels.refresh).toBe('Actualiser');
    setLanguage('en');
    expect(labels.refresh).toBe('Refresh');
    expect(getLanguage()).toBe('en');
    setLanguage('en'); // sans changement : aucun évènement
    setLanguage('fr');
    expect(labels.refresh).toBe('Actualiser');
    expect(calls).toEqual(['en', 'fr']);
    off();
    setLanguage('en');
    expect(calls).toHaveLength(2);
  });

  it('les libellés construits à l’import suivent la langue (en-têtes des statistiques)', () => {
    expect(METRIC_COLUMNS.find(m => m.key === 'nullRate')?.label).toBe(
      '% nulles'
    );
    setLanguage('en');
    expect(METRIC_COLUMNS.find(m => m.key === 'nullRate')?.label).toBe(
      '% nulls'
    );
    expect(METRIC_COLUMNS.find(m => m.key === 'avg')?.label).toBe('Average');
  });

  it('l’auto-complétion indique ses détails dans la langue active', async () => {
    const data = {
      schemas: async () => ['public'],
      objects: async () => [{ name: 'clients', kind: 'view' as const }],
      columns: async () => []
    };
    const fr = await computeCompletions('FROM public.c', 13, data);
    expect(fr.items[0].detail).toBe('vue');
    setLanguage('en');
    const en = await computeCompletions('FROM public.c', 13, data);
    expect(en.items[0].detail).toBe('view');
    const schema = await computeCompletions('FROM pub', 8, data);
    expect(schema.items.find(i => i.kind === 'schema')?.detail).toBe('schema');
  });
});

describe('CA-L0-10 en-tête de langue envoyé au serveur', () => {
  it('chaque requête porte X-Vexp-Language avec la langue active', async () => {
    const seen: (string | null)[] = [];
    const spy = jest
      .spyOn(ServerConnection, 'makeRequest')
      .mockImplementation(async (_url, init) => {
        seen.push(new Headers(init.headers).get('X-Vexp-Language'));
        return new Response(JSON.stringify({ status: 'ok', version: 'x' }));
      });
    try {
      await getHealth();
      setLanguage('en');
      await getHealth();
      expect(seen).toEqual(['fr', 'en']);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('CA-L0-15 aides par écran', () => {
  const topics = [
    ['helpPanelBody', 'helpPanelTitle'],
    ['helpPreviewBody', 'helpPreviewTitle'],
    ['helpStatsBody', 'helpStatsTitle'],
    ['helpSqlBody', 'helpSqlTitle']
  ] as const;
  const items = (text: string) => text.split('\n');

  it('chaque aide a 5 à 6 points essentiels, une seule section « En savoir plus » et la même structure dans les deux langues (P-16, lot 30)', () => {
    const essentiels = (lignes: string[]) =>
      lignes.filter(l => l.startsWith('! ')).length;
    const titres = (lignes: string[]) =>
      lignes.filter(l => l.startsWith('## ')).length;
    for (const [body, title] of topics) {
      const fr = items(frenchLabels[body]);
      const en = items(englishLabels[body]);
      expect(essentiels(fr)).toBeGreaterThanOrEqual(5);
      expect(essentiels(fr)).toBeLessThanOrEqual(6);
      expect(essentiels(en)).toBe(essentiels(fr));
      expect(titres(fr)).toBe(1);
      expect(titres(en)).toBe(1);
      expect(fr.length).toBe(en.length);
      for (const item of [...fr, ...en]) {
        expect(item.trim()).not.toBe('');
      }
      expect(frenchLabels[title]).toBeTruthy();
      expect(englishLabels[title]).toBeTruthy();
    }
  });

  it('l’aide anglaise n’a pas de lettre accentuée française et les titres sont traduits', () => {
    for (const [body] of topics) {
      expect(englishLabels[body]).not.toMatch(/[éèêàçùôîâû«»]/);
    }
    expect(englishLabels.helpSqlTitle).toBe('SQL editor');
    expect(frenchLabels.helpSqlTitle).toBe('Éditeur SQL');
    expect(englishLabels.help).toBe('Help');
    expect(frenchLabels.help).toBe('Aide');
  });

  it('l’aide suit la langue active', () => {
    expect(labels.helpClose).toBe('Fermer');
    setLanguage('en');
    expect(labels.helpClose).toBe('Close');
    expect(labels.helpPanelBody.split('\n')[0]).toMatch(
      /^! \*\*Double-click\*\*: inserts the name/
    );
  });
});

describe('CA-L9-11 libellés des fichiers et de l’historique', () => {
  const keys = [
    'exportCsv',
    'exportCsvTitle',
    'sqlSave',
    'sqlOpen',
    'sqlHistory',
    'historyTitle',
    'historyClear',
    'fileSaveAs',
    'fileSaved',
    'fileNoStatement',
    'fileLoaded'
  ] as const;

  it('existent dans les deux langues et sont traduits', () => {
    for (const key of keys) {
      expect(frenchLabels[key].length).toBeGreaterThan(0);
      expect(englishLabels[key].length).toBeGreaterThan(0);
      expect(englishLabels[key]).not.toEqual(frenchLabels[key]);
    }
    expect(frenchLabels.fileLoaded).toContain('{n}');
    expect(englishLabels.fileLoaded).toContain('{n}');
  });

  it('l’aide mentionne les enregistrements, les fichiers et l’historique', () => {
    expect(frenchLabels.helpPreviewBody).toMatch(/CSV/);
    expect(englishLabels.helpPreviewBody).toMatch(/CSV/);
    expect(frenchLabels.helpStatsBody).toMatch(/CSV/);
    expect(englishLabels.helpStatsBody).toMatch(/CSV/);
    expect(frenchLabels.helpSqlBody).toMatch(/Historique/);
    expect(englishLabels.helpSqlBody).toMatch(/History/);
  });
});

describe('CA-L10-03 libellés des boutons de fichiers', () => {
  it('« Exporter en CSV » / « Export to CSV », « Ouvrir un script (.sql) », « Enregistrer le script (.sql) »', () => {
    expect(frenchLabels.exportCsv).toBe('Exporter en CSV');
    expect(englishLabels.exportCsv).toBe('Export to CSV');
    expect(frenchLabels.sqlOpen).toBe('Ouvrir un script (.sql)');
    expect(frenchLabels.sqlSave).toBe('Enregistrer le script (.sql)');
    expect(englishLabels.sqlOpen).toBe('Open script (.sql)');
    expect(englishLabels.sqlSave).toBe('Save script (.sql)');
  });

  it('l’aide emploie ces noms et plus les anciens', () => {
    for (const text of [
      frenchLabels.helpPreviewBody,
      frenchLabels.helpStatsBody,
      frenchLabels.helpSqlBody,
      englishLabels.helpPreviewBody,
      englishLabels.helpStatsBody,
      englishLabels.helpSqlBody
    ]) {
      expect(text).not.toMatch(/[«“](CSV|Ouvrir|Enregistrer|Open|Save)[»”]/);
    }
    // Les boutons de fichiers du SQL ne sont plus décrits dans l'aide (lot 30, D-125).
    expect(frenchLabels.helpSqlBody).not.toContain('Enregistrer le script');
    expect(englishLabels.helpSqlBody).not.toContain('Save script');
  });

  it('l’extension imposée est rappelée dans la boîte d’enregistrement', () => {
    expect(frenchLabels.fileExtensionHint).toContain('{ext}');
    expect(englishLabels.fileExtensionHint).toContain('{ext}');
  });
});
