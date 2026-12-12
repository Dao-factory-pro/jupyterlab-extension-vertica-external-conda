import {
  ApiCompletionData,
  ICompletionData,
  computeCompletions
} from '../sql/completion';
import type { IExplorerApi } from '../api';
import {
  compatible,
  isGeneric,
  joinPairs,
  makeAlias,
  singular,
  typeFamily
} from '../sql/join-suggest';

type Col = { name: string; type: string };

// Tables inventées pour les exemples du lot 13 (specs/lot-13-completion-select-jointures.md).
const TABLES: Record<string, Col[]> = {
  clients: [
    { name: 'id', type: 'Integer' },
    { name: 'nom', type: 'Varchar(80)' },
    { name: 'email', type: 'Varchar(120)' },
    { name: 'pays', type: 'Varchar(40)' },
    { name: 'created_at', type: 'Timestamp' }
  ],
  commandes: [
    { name: 'id', type: 'Integer' },
    { name: 'client_id', type: 'Integer' },
    { name: 'date_commande', type: 'Date' },
    { name: 'montant', type: 'Numeric(12,2)' },
    { name: 'statut', type: 'Varchar(20)' },
    { name: 'created_at', type: 'Timestamp' }
  ],
  lignes_commande: [
    { name: 'id', type: 'Integer' },
    { name: 'commande_id', type: 'Integer' },
    { name: 'produit_id', type: 'Integer' },
    { name: 'quantite', type: 'Integer' },
    { name: 'prix_unitaire', type: 'Numeric(12,2)' }
  ],
  produits: [
    { name: 'id', type: 'Integer' },
    { name: 'categorie_id', type: 'Integer' },
    { name: 'libelle', type: 'Varchar(100)' },
    { name: 'prix', type: 'Numeric(12,2)' }
  ],
  categories: [
    { name: 'id', type: 'Integer' },
    { name: 'libelle', type: 'Varchar(60)' }
  ],
  fournisseurs: [
    { name: 'id', type: 'Integer' },
    { name: 'nom', type: 'Varchar(80)' },
    { name: 'pays', type: 'Varchar(40)' }
  ],
  avis: [
    { name: 'id', type: 'Integer' },
    { name: 'client_id', type: 'Integer' },
    { name: 'produit_id', type: 'Integer' },
    { name: 'note', type: 'Integer' },
    { name: 'date_avis', type: 'Date' }
  ]
};

function fakeData(calls: string[] = []): ICompletionData {
  return {
    schemas: async () => ['public', 'ventes'],
    objects: async (schema, prefix) =>
      schema === 'ventes'
        ? Object.keys(TABLES)
            .filter(n => n.includes(prefix.toLowerCase()))
            .map(n => ({ name: n, kind: 'table' as const }))
        : [...Object.keys(TABLES), 'Mes Données']
            .filter(n => n.toLowerCase().includes(prefix.toLowerCase()))
            .map(n => ({ name: n, kind: 'table' as const })),
    columns: async (_schema, table) => {
      calls.push(table);
      if (!(table in TABLES)) {
        throw new Error('inconnue');
      }
      return TABLES[table];
    }
  };
}

async function run(
  text: string,
  options: Parameters<typeof computeCompletions>[3] = {},
  data: ICompletionData = fakeData(),
  pos: number = text.length
) {
  return computeCompletions(text, pos, data, options);
}

describe('CA-L13-01 SELECT * en début de requête', () => {
  it('un nom de table seul propose la requête complète en premier si le nom est exact', async () => {
    const r = await run('clients');
    expect(r.items[0].apply).toBe('SELECT * FROM public.clients c');
    expect(r.items[0].kind).toBe('snippet');
    expect(r.items[0].from).toBe(0);
    expect(r.items[1].label).toBe('clients');
  });

  it('un début de nom : le nom de table d’abord, puis la requête complète', async () => {
    const r = await run('cli');
    const labels = r.items.map(i => i.label);
    expect(labels.indexOf('clients')).toBeLessThan(
      labels.indexOf('SELECT * FROM public.clients c')
    );
    expect(labels).toContain('SELECT * FROM public.clients c');
  });

  it('un nom qualifié cherche dans ce schéma et remplace tout le texte saisi', async () => {
    const r = await run('ventes.cli');
    const item = r.items.find(i => i.kind === 'snippet');
    expect(item?.apply).toBe('SELECT * FROM ventes.clients c');
    expect(item?.from).toBe(0);
  });

  it('schéma par défaut réglable ; jamais de LIMIT dans la requête générée', async () => {
    const other = await run('clients', { defaultSchema: 'ventes' });
    expect(other.items[0].apply).toBe('SELECT * FROM ventes.clients c');
    const plain = await run('clients');
    expect(plain.items[0].apply).not.toContain('LIMIT');
  });

  it('identifiants cités si nécessaire', async () => {
    const r = await run('Mes');
    expect(
      r.items.some(i => i.apply === 'SELECT * FROM public."Mes Données" md')
    ).toBe(true);
  });

  it('nouvelle requête après un « ; » ; la position du texte remplacé est celle du mot', async () => {
    const r = await run('SELECT 1;\nclients');
    expect(r.items[0].apply).toBe('SELECT * FROM public.clients c');
    expect(r.items[0].from).toBe('SELECT 1;\n'.length);
  });

  it('jamais ailleurs : après SELECT, FROM, WHERE, dans une chaîne ou un commentaire, curseur au milieu', async () => {
    for (const text of [
      'SELECT clients',
      'SELECT * FROM clients',
      'SELECT * FROM clients WHERE clients',
      "SELECT 'clients",
      '-- clients',
      '/* clients'
    ]) {
      const r = await run(text);
      expect(`${text}:${r.items.some(i => i.kind === 'snippet')}`).toBe(
        `${text}:false`
      );
    }
    const middle = await run(
      'clients FROM x',
      {},
      fakeData(),
      'clients'.length
    );
    expect(middle.items.some(i => i.kind === 'snippet')).toBe(false);
  });
});

describe('CA-L13-02 familles de types', () => {
  it('entier, décimal, texte, date/heure, uuid ; flottants, booléens et binaires exclus', () => {
    expect(typeFamily('Integer')).toBe('integer');
    expect(typeFamily('BIGINT')).toBe('integer');
    expect(typeFamily('Numeric(12,2)')).toBe('decimal');
    expect(typeFamily('Varchar(80)')).toBe('text');
    expect(typeFamily('Long Varchar(5000)')).toBe('text');
    expect(typeFamily('Timestamp')).toBe('datetime');
    expect(typeFamily('Date')).toBe('datetime');
    expect(typeFamily('UUID')).toBe('uuid');
    for (const t of ['Float', 'Boolean', 'Varbinary(100)', 'Array[Int]']) {
      expect(`${t}:${typeFamily(t)}`).toBe(`${t}:null`);
    }
  });

  it('entier ↔ décimal compatibles, texte ↔ entier non', () => {
    expect(compatible('Integer', 'Numeric(10,0)')).toBe(true);
    expect(compatible('Varchar(10)', 'Char(3)')).toBe(true);
    expect(compatible('Varchar(10)', 'Integer')).toBe(false);
    expect(compatible('Float', 'Float')).toBe(false);
  });
});

describe('CA-L13-03 proximité des noms', () => {
  const cols = (t: string) => TABLES[t];
  const best = (l: string, r: string) => joinPairs(l, cols(l), r, cols(r));

  it('id ↔ <table>_id : 95, dans les deux sens', () => {
    const a = best('clients', 'commandes')[0];
    expect([a.left.name, a.right.name, a.score, a.reason]).toEqual([
      'id',
      'client_id',
      95,
      'key'
    ]);
    const b = best('commandes', 'clients')[0];
    expect([b.left.name, b.right.name, b.score]).toEqual([
      'client_id',
      'id',
      95
    ]);
    const c = best('lignes_commande', 'produits').find(p => p.score === 95);
    expect([c?.left.name, c?.right.name]).toEqual(['produit_id', 'id']);
  });

  it('même nom : 90 ; singulier/pluriel : 80 ; id = id : 40 « à vérifier »', () => {
    const same = best('clients', 'fournisseurs').find(
      p => p.left.name === 'pays'
    );
    expect([same?.score, same?.reason]).toEqual([90, 'same']);
    const plural = joinPairs('a', [{ name: 'produit', type: 'Integer' }], 'b', [
      { name: 'produits', type: 'Integer' }
    ]);
    expect([plural[0].score, plural[0].reason]).toEqual([80, 'plural']);
    const idid = best('clients', 'commandes').find(
      p => p.left.name === 'id' && p.right.name === 'id'
    );
    expect([idid?.score, idid?.reason]).toEqual([40, 'check']);
  });

  it('colonnes génériques et types incompatibles jamais proposés', () => {
    const all = best('clients', 'commandes');
    expect(all.some(p => p.left.name === 'created_at')).toBe(false);
    expect(
      all.some(p => p.left.name === 'nom' && p.right.name === 'statut')
    ).toBe(false);
    expect(isGeneric('ETL_batch')).toBe(true);
    expect(isGeneric('client_id')).toBe(false);
    expect(singular('clients')).toBe('client');
    expect(singular('adresse')).toBe('adresse');
    expect(singular('class')).toBe('class');
  });

  it('une table n’est pas jointe à elle-même', () => {
    expect(
      joinPairs('clients', TABLES.clients, 'Clients', TABLES.clients)
    ).toEqual([]);
  });
});

describe('CA-L13-04 conditions de jointure et alias dans l’éditeur', () => {
  const first = async (text: string) => (await run(text)).items;

  it('sans alias : alias généré pour la nouvelle table et noms de tables pour les autres', async () => {
    const items = await first('SELECT * FROM clients JOIN commandes ');
    expect(items[0]).toMatchObject({
      apply: 'co ON clients.id = co.client_id',
      kind: 'join'
    });
    expect(items[0].detail).toContain('id ↔ client_id');
    expect(items.some(i => i.apply.includes('created_at'))).toBe(false);
    expect(items[items.length - 1].detail).toContain('à vérifier');
  });

  it('alias existant de la première table : le nouvel alias évite le conflit', async () => {
    const items = await first('SELECT * FROM clients c JOIN commandes ');
    expect(items[0].apply).toBe('co ON c.id = co.client_id');
  });

  it('alias saisi : seulement « ON condition » ; après ON : seulement la condition', async () => {
    expect(
      (await first('SELECT * FROM clients c JOIN commandes o '))[0].apply
    ).toBe('ON c.id = o.client_id');
    expect(
      (await first('SELECT * FROM clients c JOIN commandes AS o '))[0].apply
    ).toBe('ON c.id = o.client_id');
    expect(
      (await first('SELECT * FROM clients c JOIN commandes o ON '))[0].apply
    ).toBe('c.id = o.client_id');
    expect(
      (await first('SELECT * FROM clients JOIN commandes ON '))[0].apply
    ).toBe('clients.id = commandes.client_id');
  });

  it('plus de deux tables : la nouvelle table est comparée à chacune, la table d’origine est nommée', async () => {
    const three = await first(
      'SELECT * FROM clients c JOIN commandes o ON c.id = o.client_id JOIN lignes_commande '
    );
    expect(three[0].apply).toBe('lc ON o.id = lc.commande_id');
    expect(three[0].detail).toContain('o');
    const four = await first(
      'SELECT * FROM clients c JOIN commandes o ON c.id = o.client_id JOIN lignes_commande lc ON o.id = lc.commande_id JOIN produits '
    );
    expect(four[0].apply).toBe('p ON lc.produit_id = p.id');
  });

  it('autres exemples de référence', async () => {
    expect(
      (await first('SELECT * FROM produits p JOIN categories '))[0].apply
    ).toBe('c ON p.categorie_id = c.id');
    const countries = (
      await first('SELECT * FROM clients c JOIN fournisseurs ')
    )[0];
    expect(countries.apply).toBe('f ON c.pays = f.pays');
    expect(countries.detail).toContain('même nom');
  });

  it('même table deux fois, ou table inconnue : aucune proposition, sans erreur', async () => {
    expect(await first('SELECT * FROM clients JOIN clients ')).toEqual([]);
    expect(await first('SELECT * FROM clients JOIN inconnue ')).toEqual([]);
  });

  it('au plus 5 conditions, triées par score', async () => {
    const items = await first('SELECT * FROM clients c JOIN avis ');
    expect(items.length).toBeLessThanOrEqual(5);
    expect(items[0].apply).toBe('a ON c.id = a.client_id');
  });

  it('mots réservés et mots de la requête évités pour l’alias', () => {
    const none = new Set<string>();
    expect(makeAlias('commandes', none, [], new Set())).toBe('c');
    expect(makeAlias('commandes', new Set(['c']), [], new Set())).toBe('co');
    expect(makeAlias('commandes', none, ['clients'], new Set())).toBe('co');
    expect(makeAlias('lignes_commande', none, [], new Set())).toBe('lc');
    expect(makeAlias('orders', none, [], new Set(['O', 'OR']))).toBe('ord');
    expect(makeAlias('on', none, [], new Set(['O', 'ON']))).toBe('on2');
  });
});

describe('CA-L13-05 appels et erreurs', () => {
  it('au plus un appel de colonnes par table de la requête', async () => {
    const calls: string[] = [];
    await run('SELECT * FROM clients JOIN commandes ', {}, fakeData(calls));
    expect(calls.sort()).toEqual(['clients', 'commandes']);
  });

  it('une erreur de lecture des colonnes reste silencieuse', async () => {
    const data = fakeData();
    data.columns = async () => {
      throw new Error('hors service');
    };
    const r = await run('SELECT * FROM clients JOIN commandes ', {}, data);
    expect(r.items).toEqual([]);
  });
});

describe('CA-L13-10 le schéma est toujours écrit devant une table ajoutée', () => {
  it('après FROM et JOIN : schéma par défaut ou schéma choisi', async () => {
    const from = await run('SELECT * FROM cli');
    const clients = from.items.find(
      i => i.label === 'clients' && i.kind === 'table'
    );
    expect(clients?.apply).toBe('public.clients c');
    expect(clients?.detail).toContain('public');
    const join = await run('SELECT * FROM clients c JOIN com');
    // `c` est déjà pris par `clients c` : un autre alias est choisi (D-106).
    expect(join.items.find(i => i.label === 'commandes')?.apply).toBe(
      'public.commandes co'
    );
    const other = await run('SELECT * FROM cli', { defaultSchema: 'ventes' });
    expect(other.items.find(i => i.label === 'clients')?.apply).toBe(
      'ventes.clients c'
    );
  });

  it('en début de requête aussi, et les noms à espaces sont cités', async () => {
    const start = await run('clients');
    expect(start.items.find(i => i.kind === 'table')?.apply).toBe(
      'public.clients c'
    );
    const quoted = await run('SELECT * FROM Mes');
    expect(quoted.items.find(i => i.label === 'Mes Données')?.apply).toBe(
      'public."Mes Données" md'
    );
  });

  it('déjà qualifiée (ventes.cli) : le nom seul, le schéma est déjà écrit', async () => {
    const r = await run('SELECT * FROM ventes.cli');
    expect(r.items.find(i => i.label === 'clients')?.apply).toBe('clients c');
  });
});

describe('CA-L13-11 le schéma écrit est celui où la table a été trouvée', () => {
  /** Données où la recherche globale trouve aussi des tables dans le schéma `ventes`. */
  const withSearch = (): ICompletionData => ({
    ...fakeData(),
    search: async () => [
      { schema: 'ventes', name: 'clients_vip', kind: 'table' as const },
      { schema: 'ventes', name: 'clients', kind: 'table' as const },
      { schema: 'archives', name: 'clients', kind: 'view' as const }
    ]
  });

  it('une table d’un autre schéma est proposée avec son propre schéma', async () => {
    const r = await run('SELECT * FROM clients_v', {}, withSearch());
    const vip = r.items.find(i => i.apply === 'ventes.clients_vip cv');
    expect(vip?.label).toBe('ventes.clients_vip');
    expect(vip?.detail).toContain('ventes');
    expect(r.items.some(i => i.apply.startsWith('public.clients_vip'))).toBe(
      false
    );
  });

  it('même nom dans plusieurs schémas : propositions distinctes, schéma par défaut d’abord', async () => {
    const r = await run('SELECT * FROM cli', {}, withSearch());
    const tables = r.items.filter(i => i.kind === 'table' || i.kind === 'view');
    const applies = tables.map(i => i.apply);
    // schéma par défaut d'abord, puis les autres schémas par ordre alphabétique
    expect(applies.slice(0, 4)).toEqual([
      'public.clients c',
      'archives.clients c',
      'ventes.clients c',
      'ventes.clients_vip cv'
    ]);
    expect(new Set(tables.map(i => i.label)).size).toBe(tables.length);
  });

  it('en début de requête : « SELECT * » avec le schéma trouvé, nom exact en premier', async () => {
    const r = await run('clients_vip', {}, withSearch());
    expect(r.items[0].apply).toBe('SELECT * FROM ventes.clients_vip cv');
    const exact = await run('clients', {}, withSearch());
    expect(exact.items[0].apply).toBe('SELECT * FROM public.clients c');
    expect(
      exact.items.some(i => i.apply === 'SELECT * FROM ventes.clients c')
    ).toBe(true);
  });

  it('une recherche globale en échec ne gêne pas le schéma par défaut', async () => {
    const data = {
      ...fakeData(),
      search: async () => {
        throw new Error('hors service');
      }
    };
    const r = await run('SELECT * FROM cli', {}, data);
    expect(r.items.find(i => i.label === 'clients')?.apply).toBe(
      'public.clients c'
    );
  });

  it('ApiCompletionData : pas d’appel sous 2 caractères, une seule recherche par préfixe', async () => {
    let calls = 0;
    const api = {
      search: async () => {
        calls++;
        return [{ schema: 'ventes', name: 'clients', kind: 'table' }];
      }
    } as unknown as IExplorerApi;
    const data = new ApiCompletionData(api, () => 'prod');
    expect(await data.search('c')).toEqual([]);
    expect(calls).toBe(0);
    await data.search('cl');
    await data.search('CL');
    expect(calls).toBe(1);
    data.clear();
    await data.search('cl');
    expect(calls).toBe(2);
  });
});

describe('CA-L13-09 noms de tables après FROM et JOIN', () => {
  it('table à compléter après FROM et JOIN (schéma par défaut), pas ailleurs', async () => {
    const afterFrom = await run('SELECT * FROM cli');
    expect(
      afterFrom.items.some(i => i.label === 'clients' && i.kind === 'table')
    ).toBe(true);
    expect(afterFrom.items.some(i => i.kind === 'snippet')).toBe(false);
    const afterJoin = await run('SELECT * FROM clients JOIN com');
    expect(afterJoin.items.some(i => i.label === 'commandes')).toBe(true);
    const afterWhere = await run('SELECT * FROM clients WHERE com');
    expect(
      afterWhere.items.some(i => i.label === 'commandes' && i.kind === 'table')
    ).toBe(false);
  });
});

describe('CA-L13-21 alias automatique d’une table ajoutée (D-106)', () => {
  it('alias court, jamais un nom déjà pris dans la requête', async () => {
    const first = await run('SELECT * FROM cli');
    expect(first.items.find(i => i.label === 'clients')?.apply).toBe(
      'public.clients c'
    );
    const taken = await run('SELECT * FROM clients c JOIN cli');
    expect(taken.items.find(i => i.label === 'clients')?.apply).toBe(
      'public.clients cl'
    );
    const free = await run('SELECT * FROM clients c JOIN com');
    expect(free.items.find(i => i.label === 'commandes')?.apply).toBe(
      'public.commandes co'
    );
  });

  it('l’alias de la table d’origine est pris en compte même sans alias saisi', async () => {
    const r = await run('SELECT * FROM clients JOIN com');
    // « c » commence « clients » (table sans alias) : refusé, donc « co ».
    expect(r.items.find(i => i.label === 'commandes')?.apply).toBe(
      'public.commandes co'
    );
  });
});
