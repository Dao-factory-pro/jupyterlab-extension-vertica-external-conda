import { ICompletionData, computeCompletions } from '../sql/completion';

const DATA: ICompletionData = {
  schemas: async () => ['public', 'ventes', 'achats'],
  objects: async (schema, prefix) =>
    (schema === 'public'
      ? [
          { name: 'tvul_achat', kind: 'table' as const },
          { name: 'achat_ligne', kind: 'table' as const }
        ]
      : []
    ).filter(o => o.name.toLowerCase().includes(prefix.toLowerCase())),
  search: async prefix =>
    [
      { schema: 'ventes', name: 'Achat_Hist', kind: 'table' as const },
      { schema: 'achats', name: 'achat', kind: 'table' as const },
      { schema: 'achats', name: 'x_achat', kind: 'view' as const }
    ].filter(o => o.name.toLowerCase().includes(prefix.toLowerCase())),
  columns: async () => []
};

const run = (text: string, scope?: string[] | null) =>
  computeCompletions(text, text.length, DATA, {
    defaultSchema: 'public',
    scope
  });
const names = (r: { items: { label: string; kind: string }[] }): string[] =>
  r.items
    .filter(i => i.kind === 'table' || i.kind === 'view')
    .map(i => i.label);

describe('lot 27 : auto-complétion', () => {
  it('CA-L27-01 : une table est trouvée par une partie de son nom, sans tenir compte de la casse, préfixe d’abord', async () => {
    const r = await run('SELECT * FROM ACHAT');
    const found = names(r);
    expect(found).toContain('tvul_achat');
    expect(found).toContain('ventes.Achat_Hist');
    const first = found.findIndex(n =>
      /^(achat_ligne|achats\.achat|ventes\.Achat_Hist)$/.test(n)
    );
    expect(first).toBeLessThan(found.indexOf('tvul_achat'));
  });

  it('CA-L27-02 : le sélecteur limite les schémas proposés (tables et schémas)', async () => {
    const one = await run('SELECT * FROM achat', ['achats']);
    expect(names(one).sort()).toEqual(['achats.achat', 'achats.x_achat']);
    const pinned = await run('SELECT * FROM ach', ['ventes']);
    expect(names(pinned)).toEqual(['ventes.Achat_Hist']);
    expect(pinned.items.filter(i => i.kind === 'schema')).toEqual([]);
    const all = await run('SELECT * FROM ach', null);
    expect(
      all.items.some(i => i.kind === 'schema' && i.label === 'achats')
    ).toBe(true);
  });

  it('CA-L27-03 : le schéma déjà utilisé dans la requête passe avant le schéma par défaut', async () => {
    const r = await run('SELECT * FROM ventes.x JOIN achat');
    const found = names(r).filter(n => /achat/i.test(n));
    expect(found[0]).toBe('ventes.Achat_Hist');
  });
});
