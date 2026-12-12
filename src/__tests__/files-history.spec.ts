import { IStatsColumn } from '../api';
import {
  csvField,
  resultCsv,
  statsCsv,
  STATS_CSV_HEADER,
  toCsv
} from '../files/csv';
import {
  defaultFileName,
  extensionFilter,
  fileNameError,
  hasExtension,
  safeBase,
  tabNameOf,
  timestamp,
  uniqueName,
  withExtension
} from '../files/names';
import { MAX_HISTORY, SqlHistory } from '../sql/history';
import { splitStatements } from '../sql/split';

describe('CA-L9-01 CSV', () => {
  it('cite les champs à virgule, guillemet, retour à la ligne et espaces en bordure', () => {
    expect(csvField('simple')).toBe('simple');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('dit "oui"')).toBe('"dit ""oui"""');
    expect(csvField('ligne1\nligne2')).toBe('"ligne1\nligne2"');
    expect(csvField('retour\r\n')).toBe('"retour\r\n"');
    expect(csvField(' espace')).toBe('" espace"');
    expect(csvField('fin ')).toBe('"fin "');
    expect(csvField('é accentué')).toBe('é accentué');
  });

  it('NULL = champ vide, booléens, nombres, valeur "NULL" conservée comme texte', () => {
    expect(csvField(null)).toBe('');
    expect(csvField(undefined)).toBe('');
    expect(csvField(true)).toBe('true');
    expect(csvField(false)).toBe('false');
    expect(csvField(0)).toBe('0');
    expect(csvField(12.5)).toBe('12.5');
    expect(csvField('NULL')).toBe('NULL');
    expect(csvField('')).toBe('');
  });

  it('aperçu et résultat SQL : en-tête puis les lignes, fin de ligne \\n, sans BOM', () => {
    const csv = resultCsv(
      [
        { name: 'id', type: 'int' },
        { name: 'nom, prénom', type: 'varchar(80)' }
      ],
      [
        [1, 'Dupont'],
        [2, null],
        [3, 'a "b"']
      ]
    );
    expect(csv).toBe('id,"nom, prénom"\n1,Dupont\n2,\n3,"a ""b"""\n');
    expect(csv.charCodeAt(0)).not.toBe(0xfeff);
    expect(toCsv(['x'], [])).toBe('x\n');
  });

  it('statistiques : en-têtes stables, taux décimal avec point, valeurs absentes vides', () => {
    const column: IStatsColumn = {
      name: 'age',
      type: 'Integer',
      family: 'numeric',
      nonNull: 99,
      nulls: 1,
      nullRate: 0.01,
      distinct: 50,
      min: '18',
      max: '99',
      avg: '41.7',
      stddev: null
    };
    const lines = statsCsv([column]).split('\n');
    expect(lines[0]).toBe(STATS_CSV_HEADER.join(','));
    expect(lines[1]).toBe('age,Integer,numeric,99,1,0.01,50,18,99,41.7,,,,,');
    expect(lines[2]).toBe('');
    const header = lines[0].split(',');
    expect(lines[1].split(',')).toHaveLength(header.length);
    expect(header).toContain('null_rate');
  });
});

describe('CA-L9-02 noms de fichiers', () => {
  it('accepte les noms valides, refuse les autres', () => {
    for (const ok of [
      'a.sql',
      'ma requête.sql',
      'public.clients_preview_x.csv',
      'é'
    ]) {
      expect(fileNameError(ok)).toBeNull();
    }
    expect(fileNameError('')).toBe('empty');
    expect(fileNameError('   ')).toBe('empty');
    for (const bad of [
      'a/b',
      'a\\b',
      '..',
      'a..b',
      '.cache',
      'x\u0000y',
      'x\ny'
    ]) {
      expect(fileNameError(bad)).toBe('invalid');
    }
    expect(fileNameError('a'.repeat(150))).toBeNull();
    expect(fileNameError('a'.repeat(151))).toBe('invalid');
  });

  it('ajoute l’extension sans la doubler', () => {
    expect(withExtension('requete', 'sql')).toBe('requete.sql');
    expect(withExtension('requete.sql', 'sql')).toBe('requete.sql');
    expect(withExtension('REQUETE.SQL', 'sql')).toBe('REQUETE.SQL');
    expect(withExtension('x.csv', 'sql')).toBe('x.csv.sql');
    expect(withExtension(' x ', 'csv')).toBe('x.csv');
  });

  it('nom proposé : base nettoyée, date locale, extension', () => {
    const date = new Date(2026, 10, 27, 9, 5, 7); // 27 novembre 2026, 09:05:07
    expect(timestamp(date)).toBe('2026-11-27_09-05-07');
    expect(defaultFileName('public.clients_preview', 'csv', date)).toBe(
      'public.clients_preview_2026-11-27_09-05-07.csv'
    );
    expect(defaultFileName('requete', 'sql', date)).toBe(
      'requete_2026-11-27_09-05-07.sql'
    );
    expect(safeBase('Mon Schéma.ma table')).toBe('Mon_Sch_ma.ma_table');
    expect(safeBase('../../etc')).toBe('etc');
    expect(safeBase('')).toBe('export');
    expect(fileNameError(defaultFileName('a/b c:d', 'csv', date))).toBeNull();
  });
});

describe('CA-L9-03 nom unique', () => {
  it('ne réécrit jamais un fichier existant : suffixes -1, -2…', async () => {
    const taken = new Set(['x.csv', 'x-1.csv']);
    const exists = async (n: string) => taken.has(n);
    expect(await uniqueName('libre.csv', exists)).toBe('libre.csv');
    expect(await uniqueName('x.csv', exists)).toBe('x-2.csv');
    taken.add('x-2.csv');
    expect(await uniqueName('x.csv', exists)).toBe('x-3.csv');
    expect(
      await uniqueName('sans-extension', async n => n === 'sans-extension')
    ).toBe('sans-extension-1');
    await expect(uniqueName('x.csv', async () => true, 3)).rejects.toThrow();
  });
});

describe('CA-L9-04 découpage d’un fichier SQL', () => {
  it('sépare sur les `;` hors littéraux, ignore vides et commentaires seuls', () => {
    const text = `
      -- premier ; commentaire
      SELECT 1;
      ;;
      /* seulement un commentaire ; */ ;
      SELECT 'a;b', "c;d" FROM t;   SELECT $$x;y$$
      ;
      SELECT 2 -- fin; de ligne
    `;
    expect(splitStatements(text)).toEqual([
      '-- premier ; commentaire\n      SELECT 1',
      'SELECT \'a;b\', "c;d" FROM t',
      'SELECT $$x;y$$',
      'SELECT 2 -- fin; de ligne'
    ]);
  });

  it('cas simples : une instruction, vide, `;` final, étiquette $x$', () => {
    expect(splitStatements('SELECT 1')).toEqual(['SELECT 1']);
    expect(splitStatements('SELECT 1;')).toEqual(['SELECT 1']);
    expect(splitStatements('')).toEqual([]);
    expect(splitStatements('  \n -- rien\n')).toEqual([]);
    expect(splitStatements('SELECT $x$a;b$x$; SELECT 2')).toEqual([
      'SELECT $x$a;b$x$',
      'SELECT 2'
    ]);
    expect(splitStatements("SELECT 'it''s; ok'; SELECT 2")).toEqual([
      "SELECT 'it''s; ok'",
      'SELECT 2'
    ]);
    expect(splitStatements('SELECT 1;\r\nSELECT 2;\r\n')).toEqual([
      'SELECT 1',
      'SELECT 2'
    ]);
  });
});

describe('CA-L9-05 historique', () => {
  const make = (initial?: unknown) => {
    const saved: unknown[] = [];
    let clock = 1000;
    const history = new SqlHistory(
      {
        load: async () => initial,
        save: async entries => void saved.push(entries.map(e => e.sql))
      },
      () => ++clock
    );
    return { history, saved };
  };

  it('plus récent d’abord, doublon consécutif fusionné, texte vide ou trop long refusé', () => {
    const { history } = make();
    expect(history.add('SELECT 1')).toBe(true);
    history.add('SELECT 2');
    expect(history.add('SELECT 2')).toBe(false); // même texte consécutif
    history.add('  SELECT 2  '); // espaces ignorés
    history.add('SELECT 1'); // pas consécutif : gardé
    expect(history.entries.map(e => e.sql)).toEqual([
      'SELECT 1',
      'SELECT 2',
      'SELECT 1'
    ]);
    expect(history.add('   ')).toBe(false);
    expect(history.add('x'.repeat(100001))).toBe(false);
    expect(history.entries).toHaveLength(3);
    expect(history.entries[0].at).toBeGreaterThan(history.entries[1].at);
  });

  it('plafonné à 100 : les plus anciennes sortent', () => {
    const { history } = make();
    for (let i = 1; i <= 130; i++) {
      history.add(`SELECT ${i}`);
    }
    expect(history.entries).toHaveLength(MAX_HISTORY);
    expect(history.entries[0].sql).toBe('SELECT 130');
    expect(history.entries[99].sql).toBe('SELECT 31');
  });

  it('recherche insensible à la casse, effacement, abonnés prévenus', () => {
    const { history } = make();
    const seen: number[] = [];
    history.subscribe(() => seen.push(history.version));
    history.addMany(['SELECT Nom FROM clients', 'select id from ventes']);
    expect(history.search('NOM').map(e => e.sql)).toEqual([
      'SELECT Nom FROM clients'
    ]);
    expect(history.search('  ')).toHaveLength(2);
    expect(history.search('absent')).toEqual([]);
    history.clear();
    expect(history.entries).toEqual([]);
    expect(seen.length).toBeGreaterThanOrEqual(2);
  });

  it('persistance : écriture à chaque changement, relecture, contenu invalide ignoré', async () => {
    const { history, saved } = make();
    history.add('SELECT 1');
    history.add('SELECT 2');
    expect(saved).toEqual([['SELECT 1'], ['SELECT 2', 'SELECT 1']]);
    const stored = [
      { sql: 'SELECT 9', at: 5 },
      { sql: '', at: 4 },
      { sql: 'SELECT 8' },
      'pas une entrée',
      null,
      { sql: 'SELECT 7', at: 3 }
    ];
    const { history: reloaded } = make(stored);
    await reloaded.load();
    expect(reloaded.entries.map(e => e.sql)).toEqual(['SELECT 9', 'SELECT 7']);
    for (const bad of ['texte', 42, { a: 1 }, null, undefined]) {
      const { history: h } = make(bad);
      await h.load();
      expect(h.entries).toEqual([]);
    }
    const failing = new SqlHistory({
      load: async () => {
        throw new Error('boum');
      },
      save: async () => {
        throw new Error('boum');
      }
    });
    await failing.load();
    failing.add('SELECT 1'); // l'échec d'écriture n'interrompt rien
    expect(failing.entries).toHaveLength(1);
  });
});

describe('CA-L9-06 rappel (le chargement d’un fichier ne touche plus l’historique : CA-L11-08)', () => {
  it('le texte remplacé est gardé s’il est non vide et absent de l’historique', () => {
    const history = new SqlHistory();
    history.add('SELECT 1');
    history.keepDraft('SELECT brouillon');
    history.keepDraft('SELECT brouillon'); // déjà présent : pas de doublon
    history.keepDraft('   ');
    history.keepDraft('SELECT 1'); // déjà présent plus bas : rien
    expect(history.entries.map(e => e.sql)).toEqual([
      'SELECT brouillon',
      'SELECT 1'
    ]);
  });
});

describe('CA-L10-01 hasExtension', () => {
  it('insensible à la casse, avec un nom avant le point', () => {
    expect(hasExtension('a.sql', 'sql')).toBe(true);
    expect(hasExtension('A.SQL', 'sql')).toBe(true);
    expect(hasExtension('a.b.Sql', 'sql')).toBe(true);
    expect(hasExtension('  x.csv ', 'csv')).toBe(true);
    expect(hasExtension('a.sql.txt', 'sql')).toBe(false);
    expect(hasExtension('a.csv', 'sql')).toBe(false);
    expect(hasExtension('sql', 'sql')).toBe(false);
    expect(hasExtension('.sql', 'sql')).toBe(false);
  });
});

describe('CA-L10-02 filtre du sélecteur de fichiers', () => {
  const filter = extensionFilter('sql');
  it('garde les dossiers et les fichiers .sql, écarte le reste', () => {
    expect(filter({ type: 'directory', name: 'projets' })).not.toBeNull();
    expect(filter({ type: 'file', name: 'x.sql' })).not.toBeNull();
    expect(filter({ type: 'file', name: 'X.SQL' })).not.toBeNull();
    expect(filter({ type: 'file', name: 'x.csv' })).toBeNull();
    expect(filter({ type: 'file', name: 'x.txt' })).toBeNull();
    expect(filter({ type: 'notebook', name: 'x.ipynb' })).toBeNull();
    expect(filter({ type: 'file', name: 'Makefile' })).toBeNull();
  });
  it('à l’écriture, l’extension est ajoutée sans doublon, quelle que soit la casse', () => {
    expect(withExtension('req', 'sql')).toBe('req.sql');
    expect(withExtension('req.SQL', 'sql')).toBe('req.SQL');
    expect(withExtension('export', 'csv')).toBe('export.csv');
  });
});

describe('CA-L9-12 titre de l’onglet SQL', () => {
  it('nom du fichier sans .sql, dossiers retirés, casse ignorée', () => {
    expect(tabNameOf('dossier/sous/ma_requete.sql')).toBe('ma_requete');
    expect(tabNameOf('RAPPORT.SQL')).toBe('RAPPORT');
    expect(tabNameOf('notes.txt')).toBe('notes.txt');
    expect(tabNameOf('a.b.sql')).toBe('a.b');
  });
});
