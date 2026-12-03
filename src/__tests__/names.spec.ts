import { actionsFor, textForNode, textForNodes } from '../actions/names';
import { INodePath, NodeType } from '../tree/model';

const table = (schema: string, object: string) => ({
  type: 'table' as NodeType,
  path: { connection: 'c', schema, object, kind: 'table' } as INodePath
});
const column = (schema: string, object: string, col: string) => ({
  type: 'column' as NodeType,
  path: {
    connection: 'c',
    schema,
    object,
    kind: 'table',
    column: col
  } as INodePath
});
const schema = (name: string) => ({
  type: 'schema' as NodeType,
  path: { connection: 'c', schema: name } as INodePath
});

describe('CA-L4-01 actions par type de noeud', () => {
  it('propose exactement les actions de EXG-L4-01', () => {
    expect([...actionsFor('schema')].sort()).toEqual([
      'copy-name',
      'insert-name'
    ]);
    expect([...actionsFor('table')].sort()).toEqual([
      'copy-name',
      'copy-qualified-name',
      'insert-name'
    ]);
    expect(actionsFor('view')).toEqual(actionsFor('table'));
    expect([...actionsFor('column')].sort()).toEqual([
      'copy-name',
      'copy-qualified-name',
      'insert-name'
    ]);
    expect(actionsFor('group')).toEqual([]);
    expect(actionsFor('more')).toEqual([]);
  });
});

describe('CA-L4-02 noms qualifiés', () => {
  it('table simple, table avec espace et majuscules, colonne avec guillemet', () => {
    expect(textForNode('copy-qualified-name', table('public', 'clients'))).toBe(
      'public.clients'
    );
    expect(
      textForNode('copy-qualified-name', table('public', 'Mes Clients'))
    ).toBe('public."Mes Clients"');
    expect(
      textForNode('copy-qualified-name', column('public', 't', 'col"x'))
    ).toBe('public.t."col""x"');
  });

  it('« copier le nom » ne donne que le nom, quoté si besoin', () => {
    expect(textForNode('copy-name', schema('public'))).toBe('public');
    expect(textForNode('copy-name', table('public', 'Mes Clients'))).toBe(
      '"Mes Clients"'
    );
    expect(textForNode('copy-name', column('public', 't', 'id'))).toBe('id');
  });

  it('le nom qualifié ne s’applique pas à un schéma', () => {
    expect(textForNode('copy-qualified-name', schema('public'))).toBeNull();
  });
});

describe('CA-L4-05 texte inséré par type', () => {
  it('schéma : nom ; table : nom qualifié ; colonne : nom de colonne seul', () => {
    expect(textForNode('insert-name', schema('ventes'))).toBe('ventes');
    expect(textForNode('insert-name', table('public', 'clients'))).toBe(
      'public.clients'
    );
    expect(textForNode('insert-name', column('public', 'clients', 'nom'))).toBe(
      'nom'
    );
  });
});

describe('CA-L4-07 plusieurs colonnes', () => {
  it('séparées par « , » dans l’ordre fourni', () => {
    const cols = ['id', 'nom', 'ville'].map(c => column('public', 't', c));
    expect(textForNodes('insert-name', cols)).toBe('id, nom, ville');
    expect(textForNodes('copy-name', cols)).toBe('id, nom, ville');
    expect(textForNodes('copy-qualified-name', cols)).toBe(
      'public.t.id, public.t.nom, public.t.ville'
    );
  });

  it('une action inapplicable à l’un des noeuds annule tout', () => {
    expect(
      textForNodes('copy-qualified-name', [schema('a'), table('a', 't')])
    ).toBeNull();
    expect(textForNodes('copy-name', [])).toBeNull();
  });
});
