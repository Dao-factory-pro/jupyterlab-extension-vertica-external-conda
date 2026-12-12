import { ICompletionData } from '../sql/completion';
import { chainAt, resolveTableAt } from '../sql/table-link';

const TABLES: Record<string, Record<string, 'table' | 'view'>> = {
  public: { clients: 'table', Commandes: 'table' },
  ventes: { clients_vip: 'view' }
};

const DATA: ICompletionData = {
  schemas: async () => Object.keys(TABLES),
  objects: async (schema, prefix) => {
    const tables = TABLES[schema];
    if (!tables) {
      throw new Error('schéma inconnu');
    }
    return Object.keys(tables)
      .filter(n => n.toLowerCase().includes(prefix.toLowerCase()))
      .map(name => ({ name, kind: tables[name] }));
  },
  columns: async () => [],
  search: async prefix => {
    const found: { schema: string; name: string; kind: 'table' | 'view' }[] =
      [];
    for (const schema of Object.keys(TABLES)) {
      for (const name of Object.keys(TABLES[schema])) {
        if (name.toLowerCase().includes(prefix.toLowerCase())) {
          found.push({ schema, name, kind: TABLES[schema][name] });
        }
      }
    }
    return found;
  }
};

const at = (text: string, marker: string, offset = 1) =>
  resolveTableAt(text, text.indexOf(marker) + offset, DATA, 'public');

describe('CA-L8-22 Ctrl + clic : reconnaissance du nom (E-04, D-109)', () => {
  it('chaîne sous le curseur : se termine à la fin du mot cliqué', () => {
    const text = 'SELECT c.nom FROM public.clients c';
    const on = (m: string, o = 1) => chainAt(text, text.indexOf(m) + o)?.chain;
    expect(on('clients')).toBe('public.clients');
    expect(on('public')).toBe('public');
    expect(on('c.nom')).toBe('c');
    expect(on('nom')).toBe('c.nom');
    expect(chainAt("SELECT 'a clients'", 12)).toBeNull(); // dans une chaîne
    expect(chainAt('-- clients', 5)).toBeNull(); // dans un commentaire
    expect(chainAt('SELECT 1 ', 9)).toBeNull(); // sur un blanc
  });

  it('schéma.table : ouvre cette table, quel que soit le schéma', async () => {
    const link = await at('SELECT * FROM ventes.clients_vip v', 'clients_vip');
    expect(link).toMatchObject({
      schema: 'ventes',
      name: 'clients_vip',
      kind: 'view'
    });
  });

  it('un alias ouvre la table de la requête, avec son schéma', async () => {
    const text = 'SELECT v.id FROM ventes.clients_vip v';
    const link = await resolveTableAt(
      text,
      text.indexOf('v.id'),
      DATA,
      'public'
    );
    expect(link).toMatchObject({ schema: 'ventes', name: 'clients_vip' });
    const sans = await at('SELECT c.id FROM clients c', 'c.id', 0);
    expect(sans).toMatchObject({ schema: 'public', name: 'clients' });
  });

  it('table sans schéma : schéma par défaut, sinon les autres schémas ; casse et guillemets ignorés', async () => {
    expect(await at('SELECT * FROM commandes', 'commandes')).toMatchObject({
      schema: 'public',
      name: 'Commandes'
    });
    expect(await at('SELECT * FROM clients_vip', 'clients_vip')).toMatchObject({
      schema: 'ventes',
      kind: 'view'
    });
    expect(
      await at('SELECT * FROM "PUBLIC"."CLIENTS"', 'CLIENTS')
    ).toMatchObject({ schema: 'public', name: 'clients' });
  });

  it('rien ne se passe pour un nom inconnu, une colonne, un mot-clé ou un schéma seul', async () => {
    expect(await at('SELECT * FROM inconnue', 'inconnue')).toBeNull();
    expect(await at('SELECT c.nom FROM clients c', 'nom')).toBeNull(); // colonne
    expect(await at('SELECT * FROM clients', 'FROM')).toBeNull();
    expect(await at('SELECT * FROM ventes.clients_vip', 'ventes')).toBeNull();
    expect(await at('SELECT * FROM absent.clients', 'clients')).toBeNull();
  });
});
