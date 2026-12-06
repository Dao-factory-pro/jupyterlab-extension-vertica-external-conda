import {
  ICompletionData,
  chainBefore,
  computeCompletions
} from '../sql/completion';

type Columns = { name: string; type: string }[];
const CLIENTS: Columns = [
  { name: 'id', type: 'int' },
  { name: 'nom', type: 'varchar(80)' }
];
const COMMANDES: Columns = [
  { name: 'id', type: 'int' },
  { name: 'client_id', type: 'int' }
];
// Casse exacte, comme le catalogue du serveur ; Vertica, lui, ne distingue pas la casse.
const TABLES: Record<string, Record<string, Columns>> = {
  public: { divers: CLIENTS },
  Ventes: { Clients: CLIENTS, Commandes: COMMANDES }
};

const DATA: ICompletionData = {
  schemas: async () => Object.keys(TABLES),
  objects: async (schema, prefix) => {
    const tables = TABLES[schema];
    if (!tables) {
      throw new Error(`Schéma introuvable : ${schema}`);
    }
    return Object.keys(tables)
      .filter(n => n.toLowerCase().includes(prefix.toLowerCase()))
      .map(name => ({ name, kind: 'table' as const }));
  },
  columns: async (schema, table) => {
    const columns = TABLES[schema]?.[table];
    if (!columns) {
      throw new Error(`Objet introuvable : ${schema}.${table}`);
    }
    return columns;
  },
  search: async prefix => {
    const found: { schema: string; name: string; kind: 'table' }[] = [];
    for (const schema of Object.keys(TABLES)) {
      for (const name of Object.keys(TABLES[schema])) {
        if (name.toLowerCase().includes(prefix.toLowerCase())) {
          found.push({ schema, name, kind: 'table' });
        }
      }
    }
    return found;
  }
};

const complete = (text: string, defaultSchema = 'public') =>
  computeCompletions(text, text.length, DATA, { defaultSchema });
const labelsOf = (r: { items: { label: string }[] }) =>
  r.items.map(i => i.label);

describe('CA-L13-16 fin de saisie et identifiants entre guillemets (D-89)', () => {
  it('un guillemet fermant n’est jamais pris pour une saisie commencée', () => {
    expect(chainBefore('SELECT * FROM "Ventes"."Clients" ')).toBe('');
    expect(chainBefore('SELECT * FROM "Ventes" ')).toBe('');
    expect(chainBefore('SELECT 1 FROM "Ventes"."Clients" c JOIN ')).toBe('');
  });

  it('lit la chaîne qui se termine au curseur', () => {
    expect(chainBefore('FROM public.cl')).toBe('public.cl');
    expect(chainBefore('FROM "Ventes".')).toBe('"Ventes".');
    expect(chainBefore('FROM "Ventes"."Cli')).toBe('"Ventes"."Cli');
    expect(chainBefore('FROM "Ventes"')).toBe('"Ventes"');
    expect(chainBefore('FROM "Ven')).toBe('"Ven');
    expect(chainBefore('a."B ""c".d')).toBe('a."B ""c".d');
    expect(chainBefore('SELECT ')).toBe('');
    expect(chainBefore('c.')).toBe('c.');
  });
});

describe('CA-L13-17 jointure avec schémas entre guillemets', () => {
  it('propose la condition, sans « Objet introuvable » (schéma par défaut quelconque)', async () => {
    const text = 'SELECT * FROM "Ventes"."Clients" JOIN "Ventes"."Commandes" ';
    for (const defaultSchema of ['public', 'Ventes']) {
      const r = await complete(text, defaultSchema);
      expect(r.notice).toBeUndefined();
      expect(labelsOf(r)[0]).toBe('co ON "Clients".id = co.client_id');
    }
  });

  it('« "Schéma". » liste les tables du schéma, quelle que soit la casse tapée', async () => {
    const base = 'SELECT * FROM "Ventes"."Clients" JOIN ';
    expect(labelsOf(await complete(`${base}"Ventes".`))).toEqual([
      'Clients',
      'Commandes'
    ]);
    expect(labelsOf(await complete(`${base}ventes.`))).toEqual([
      'Clients',
      'Commandes'
    ]);
  });
});

describe('CA-L13-18 table sans schéma : cherchée dans son schéma d’origine', () => {
  it('la table déjà écrite à gauche du JOIN, sans schéma, est trouvée hors du schéma par défaut', async () => {
    const r = await complete(
      'SELECT * FROM Clients JOIN "Ventes"."Commandes" '
    );
    expect(r.notice).toBeUndefined();
    expect(labelsOf(r)[0]).toBe('co ON "Clients".id = co.client_id');
  });

  it('la table jointe, sans schéma, est trouvée elle aussi', async () => {
    const r = await complete(
      'SELECT * FROM "Ventes"."Clients" JOIN Commandes '
    );
    expect(r.notice).toBeUndefined();
    expect(labelsOf(r)[0]).toBe('co ON "Clients".id = co.client_id');
  });

  it('le schéma par défaut garde la priorité quand la table s’y trouve', async () => {
    const r = await complete(
      'SELECT * FROM divers d JOIN Commandes ',
      'public'
    );
    expect(r.notice).toBeUndefined();
    expect(labelsOf(r).length).toBeGreaterThan(0);
  });
});

describe('CA-L13-19 casse : Vertica ne la distingue pas', () => {
  it('schéma et table tapés en minuscules retrouvent leurs colonnes', async () => {
    const r = await complete(
      'SELECT * FROM ventes.clients JOIN ventes.commandes '
    );
    expect(r.notice).toBeUndefined();
    expect(labelsOf(r)[0]).toMatch(/^co ON clients\.id = co\.client_id$/);
    const cols = await computeCompletions(
      'SELECT c. FROM ventes.clients c',
      'SELECT c.'.length,
      DATA,
      { defaultSchema: 'public' }
    );
    expect(labelsOf(cols)).toEqual(['id', 'nom']);
  });
});

describe('CA-L13-20 le message n’apparaît que si rien n’est trouvé', () => {
  it('une table inconnue donne la cause', async () => {
    const r = await complete('SELECT * FROM inconnue JOIN inconnue2 ');
    expect(labelsOf(r)).toEqual([]);
    expect(r.notice).toContain('Objet introuvable');
  });
});
