import { computeCompletions, statementBounds } from '../sql/completion';

const data = {
  schemas: async () => ['public'],
  objects: async () => [
    { name: 'clients', kind: 'table' as const },
    { name: 'commandes', kind: 'table' as const }
  ],
  columns: async () => [
    { name: 'id', type: 'int' },
    { name: 'nom', type: 'varchar' }
  ],
  search: async () => [
    { schema: 'public', name: 'clients', kind: 'table' as const }
  ],
  searchColumns: async () => []
} as any;

const labelsOf = async (text: string, source = data) => {
  const pos = text.indexOf('|');
  const r = await computeCompletions(text.replace('|', ''), pos, source, {
    defaultSchema: 'public'
  });
  return r.items.map(i => i.label);
};

describe('P-13 : les tables proposées sont celles de la requête courante', () => {
  it('les colonnes d’une requête précédente ne sont pas proposées', async () => {
    const labels = await labelsOf('SELECT * FROM clients;\nSELECT n|');
    expect(labels).not.toContain('nom');
  });

  it('les colonnes de la requête courante, elles, le sont', async () => {
    const labels = await labelsOf(
      'SELECT * FROM clients;\nSELECT * FROM commandes c WHERE n|'
    );
    expect(labels).toContain('nom');
  });

  it('la deuxième requête propose les tables après FROM', async () => {
    expect(await labelsOf('SELECT 1;\nSELECT * FROM cl|')).toContain('clients');
  });

  it('bornes de requête : point-virgule dans une chaîne ignoré', () => {
    const texte = "SELECT 'a;b';\nSELECT 1";
    const { start } = statementBounds(texte, texte.length);
    expect(texte.slice(start).trim()).toBe('SELECT 1');
  });
});

describe('P-20 : une erreur est expliquée, pas silencieuse', () => {
  it('quand le catalogue ne répond pas, une ligne explique pourquoi', async () => {
    const casse = {
      ...data,
      objects: async () => {
        throw new Error('Catalogue en cours de chargement');
      },
      search: async () => {
        throw new Error('Catalogue en cours de chargement');
      }
    };
    const pos = 'SELECT * FROM cl'.length;
    const r = await computeCompletions('SELECT * FROM cl', pos, casse, {
      defaultSchema: 'public'
    });
    expect(r.items).toHaveLength(0);
    expect(r.notice).toContain('Catalogue en cours de chargement');
  });

  it('sans erreur, pas d’explication parasite', async () => {
    const pos = 'SELECT * FROM cl'.length;
    const r = await computeCompletions('SELECT * FROM cl', pos, data, {
      defaultSchema: 'public'
    });
    expect(r.notice).toBeUndefined();
  });
});
