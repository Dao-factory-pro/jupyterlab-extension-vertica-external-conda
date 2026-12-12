import {
  ApiCompletionData,
  ICompletionData,
  MAX_COMPLETIONS,
  computeCompletions,
  inLiteralOrComment,
  parseTables
} from '../sql/completion';
import { IExplorerApi } from '../api';

const DATA: ICompletionData = {
  schemas: async () => ['public', 'ventes', 'Mon Schéma'],
  objects: async (schema, prefix) =>
    (schema === 'public'
      ? [
          { name: 'clients', kind: 'table' as const },
          { name: 'commandes', kind: 'table' as const },
          { name: 'vue_clients', kind: 'view' as const },
          { name: 'Table Majuscule', kind: 'table' as const }
        ]
      : []
    ).filter(o => o.name.toLowerCase().includes(prefix.toLowerCase())),
  columns: async (schema, table) =>
    schema === 'public' && table === 'clients'
      ? [
          { name: 'id', type: 'int' },
          { name: 'nom', type: 'varchar(80)' },
          { name: 'select', type: 'int' }
        ]
      : []
};

const complete = async (
  text: string,
  data = DATA,
  options = { explicit: false }
) => computeCompletions(text, text.length, data, options);
const labels = (r: { items: { label: string }[] }) => r.items.map(i => i.label);

describe('CA-L8-13 auto-complétion : contexte', () => {
  it('mots-clés et schémas pour un mot isolé', async () => {
    const r = await complete('SELECT * FROM pub');
    expect(labels(r)).toContain('public');
    expect(r.from).toBe('SELECT * FROM '.length);
    const k = await complete('SEL');
    expect(labels(k)[0]).toBe('SELECT');
    expect(k.items[0].kind).toBe('keyword');
    const f = await complete('SELECT COU');
    expect(labels(f)).toContain('COUNT');
  });

  it('rien à la frappe sans début de mot, mais Ctrl+Espace propose', async () => {
    expect((await complete('SELECT ')).items).toHaveLength(0);
    const explicit = await complete('SELECT ', DATA, { explicit: true });
    expect(explicit.items.length).toBeGreaterThan(10);
  });

  it('après « schéma. » : tables et vues, avec leur type', async () => {
    const r = await complete('SELECT * FROM public.cl');
    expect(labels(r)).toEqual(['clients', 'vue_clients']);
    expect(r.items.map(i => i.kind)).toEqual(['table', 'view']);
    expect(r.from).toBe('SELECT * FROM public.'.length);
    expect(labels(await complete('FROM public.'))).toContain('commandes');
  });

  it('après « table. », « alias. » et « schéma.table. » : colonnes', async () => {
    const text = 'SELECT c.n FROM public.clients c';
    const r = await computeCompletions(text, 'SELECT c.n'.length, DATA);
    expect(labels(r)).toEqual(['nom']);
    expect(r.items[0].detail).toContain('varchar(80)');
    const asAlias = 'SELECT x. FROM public.clients AS x';
    expect(
      labels(await computeCompletions(asAlias, 'SELECT x.'.length, DATA))
    ).toEqual(['id', 'nom', 'select']);
    const byTable = 'SELECT clients. FROM public.clients';
    expect(
      labels(await computeCompletions(byTable, 'SELECT clients.'.length, DATA))
    ).toContain('id');
    expect(labels(await complete('SELECT * FROM public.clients.i'))).toEqual([
      'id'
    ]);
  });

  it('jointures et listes séparées par des virgules : alias résolus', async () => {
    const sql =
      'SELECT b. FROM public.commandes a JOIN public.clients b ON 1=1';
    const r = await computeCompletions(sql, 'SELECT b.'.length, DATA);
    expect(labels(r)).toContain('nom');
    const comma = parseTables(
      'SELECT 1 FROM public.commandes a, public.clients AS b'
    );
    expect(comma).toEqual([
      { schema: 'public', table: 'commandes', alias: 'a' },
      { schema: 'public', table: 'clients', alias: 'b' }
    ]);
    // un mot-clé après la table n'est pas un alias
    expect(parseTables('SELECT 1 FROM clients WHERE 1=1 ORDER BY 1')).toEqual([
      { table: 'clients' }
    ]);
    expect(parseTables("SELECT 'from x y' FROM t -- from z")).toEqual([
      { table: 't' }
    ]);
  });

  it('les colonnes des tables de la requête sont proposées pour un mot isolé', async () => {
    const sql = 'SELECT no FROM public.clients';
    const r = await computeCompletions(sql, 'SELECT no'.length, DATA);
    expect(r.items[0]).toMatchObject({ label: 'nom', kind: 'column' });
  });

  it('les noms sont quotés si nécessaire, toujours quand l’utilisateur a ouvert un guillemet', async () => {
    const col = await complete('SELECT * FROM public.clients.sel');
    expect(col.items[0].apply).toBe('"select"'); // mot réservé
    const sch = await complete('FROM Mo');
    const monSchema = sch.items.find(i => i.label === 'Mon Schéma');
    expect(monSchema?.apply).toBe('"Mon Schéma"');
    const maj = await complete('FROM public.Tab');
    expect(maj.items[0].apply).toBe('"Table Majuscule" tm');
    const q = await complete('FROM public."cl');
    expect(q.items[0].apply).toBe('"clients" c');
    expect(q.from).toBe('FROM public.'.length);
  });

  it('au plus 100 propositions', async () => {
    const big: ICompletionData = {
      ...DATA,
      objects: async () =>
        Array.from({ length: 500 }, (_, i) => ({
          name: `t${i}`,
          kind: 'table' as const
        }))
    };
    expect((await complete('FROM public.t', big)).items).toHaveLength(
      MAX_COMPLETIONS
    );
  });

  it('aucune proposition dans une chaîne ou un commentaire', async () => {
    expect((await complete("SELECT 'abc FROM pu")).items).toHaveLength(0);
    expect((await complete('SELECT 1 -- FROM pu')).items).toHaveLength(0);
    expect((await complete('/* SEL')).items).toHaveLength(0);
    expect(
      inLiteralOrComment("SELECT 'a' || x", "SELECT 'a' || x".length)
    ).toBe(false);
    expect(
      inLiteralOrComment(
        'SELECT 1 -- c\nFROM x',
        'SELECT 1 -- c\nFROM x'.length
      )
    ).toBe(false);
  });
});

describe('CA-L8-14 auto-complétion : échecs de chargement', () => {
  const failing: ICompletionData = {
    schemas: async () => {
      throw new Error('réseau');
    },
    objects: async () => {
      throw new Error('réseau');
    },
    columns: async () => {
      throw new Error('réseau');
    }
  };

  it('les mots-clés restent proposés, sans erreur', async () => {
    expect(labels(await complete('SEL', failing))).toContain('SELECT');
    expect(labels(await complete('FROM pub', failing))).not.toContain('public');
    expect((await complete('FROM public.cl', failing)).items).toEqual([]);
    const text = 'SELECT c. FROM t c';
    const r = await computeCompletions(text, 'SELECT c.'.length, failing);
    expect(r.items).toEqual([]);
  });

  it('le cache ne garde pas un échec et évite les appels répétés', async () => {
    let calls = 0;
    let fail = true;
    const api = {
      listSchemas: async () => {
        calls++;
        if (fail) {
          throw new Error('boum');
        }
        return [{ name: 'public' }];
      }
    } as unknown as IExplorerApi;
    const data = new ApiCompletionData(api, () => 'c');
    await expect(data.schemas()).rejects.toThrow();
    fail = false;
    expect(await data.schemas()).toEqual(['public']);
    await data.schemas();
    expect(calls).toBe(2);
    data.clear();
    await data.schemas();
    expect(calls).toBe(3);
  });
});
