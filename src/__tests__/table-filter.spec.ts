import { IPreviewColumn, IStatsColumn, PreviewValue } from '../api';
import { METRIC_COLUMNS } from '../stats/format';
import {
  visibleRows,
  rowsModel,
  statsModel,
  usedMetricIndexes
} from '../table/models';
import { parseFilter, splitInput, toNumber } from '../table/filter';
import { ITableModel, TableState, suggestions } from '../table/state';
import { resultCsv, statsCsv } from '../files/csv';

const COLUMNS: IPreviewColumn[] = [
  { name: 'id', type: 'Integer' },
  { name: 'nom', type: 'Varchar(20)' },
  { name: 'ville', type: 'Varchar(20)' },
  { name: 'cree', type: 'Date' }
];
const ROWS: PreviewValue[][] = [
  [1, 'Alice', 'Paris', '2024-01-05'],
  [2, 'Bob', 'Lyon', '2023-12-31'],
  [10, 'Chloé', 'Paris', null],
  [3, 'alain', null, '2024-03-01'],
  [20, null, 'Lyon', '2024-02-10']
];
const model = (): ITableModel => rowsModel(COLUMNS, ROWS);

function ids(state: TableState, m: ITableModel = model()): number[] {
  return state.indices(m).map(i => ROWS[i][0] as number);
}

function match(filter: string, text: string | null, value?: unknown): boolean {
  const predicate = parseFilter(filter);
  expect(predicate).not.toBeNull();
  return (predicate as NonNullable<typeof predicate>)({
    text,
    value: (value ?? text) as string | number | null,
    numeric: typeof value === 'number'
  });
}

describe('CA-L11-01 syntaxe des filtres', () => {
  it('texte = contient, sans tenir compte de la casse ; NULL ne correspond à rien', () => {
    expect(match('ali', 'Alice')).toBe(true);
    expect(match('ALI', 'malibu')).toBe(true);
    expect(match('ali', 'Bob')).toBe(false);
    expect(match('ali', null)).toBe(false);
    expect(match('  ali  ', 'Alice')).toBe(true);
  });

  it('=valeur égal, !valeur ne contient pas (NULL exclu)', () => {
    expect(match('=bob', 'Bob')).toBe(true);
    expect(match('=bo', 'Bob')).toBe(false);
    expect(match('!bo', 'Alice')).toBe(true);
    expect(match('!bo', 'Bob')).toBe(false);
    expect(match('!bo', null)).toBe(false);
  });

  it('NULL et !NULL', () => {
    expect(match('NULL', null)).toBe(true);
    expect(match('null', 'x')).toBe(false);
    expect(match('!NULL', 'x')).toBe(true);
    expect(match('!null', null)).toBe(false);
  });

  it('comparaisons numériques et alphabétiques (dates ISO)', () => {
    expect(match('>5', '10', 10)).toBe(true);
    expect(match('>5', '2', 2)).toBe(false);
    expect(match('>=10', '10', 10)).toBe(true);
    expect(match('<10', '10', 10)).toBe(false);
    expect(match('<=10', '10', 10)).toBe(true);
    expect(match('>= 2.5', '2.50')).toBe(true);
    expect(match('>2024-01-01', '2024-01-05')).toBe(true);
    expect(match('<2024-01-01', '2023-12-31')).toBe(true);
    expect(match('>2024-01-01', null)).toBe(false);
  });

  it('a|b : l’une ou l’autre', () => {
    expect(match('paris|lyon', 'Lyon')).toBe(true);
    expect(match('paris|lyon', 'Nice')).toBe(false);
    expect(match('=Bob|NULL', null)).toBe(true);
  });

  it('un filtre vide ou incomplet ne retire rien', () => {
    expect(parseFilter('')).toBeNull();
    expect(parseFilter('   ')).toBeNull();
    expect(parseFilter('|')).toBeNull();
    for (const incomplete of ['>', '>=', '=', '!']) {
      expect(parseFilter(incomplete)).toBeNull();
    }
  });

  it('toNumber', () => {
    expect(toNumber(5)).toBe(5);
    expect(toNumber('12.5')).toBe(12.5);
    expect(toNumber('12,5')).toBe(12.5);
    expect(toNumber('abc')).toBeNull();
    expect(toNumber(null)).toBeNull();
  });
});

describe('CA-L11-02 combinaison des colonnes', () => {
  it('sans filtre ni tri : toutes les lignes dans l’ordre d’origine', () => {
    expect(ids(new TableState())).toEqual([1, 2, 10, 3, 20]);
  });

  it('plusieurs colonnes se combinent en ET', () => {
    const state = new TableState();
    state.setFilter(2, 'paris');
    expect(ids(state)).toEqual([1, 10]);
    state.setFilter(0, '>1');
    expect(ids(state)).toEqual([10]);
    state.setFilter(2, '');
    expect(ids(state)).toEqual([2, 10, 3, 20]);
    expect(state.filtered).toBe(true);
    state.reset();
    expect(state.active).toBe(false);
    expect(ids(state)).toEqual([1, 2, 10, 3, 20]);
  });

  it('le résultat est mis en cache puis recalculé quand l’état change', () => {
    const state = new TableState();
    const m = model();
    const first = state.indices(m);
    expect(state.indices(m)).toBe(first);
    state.setFilter(1, 'a');
    expect(state.indices(m)).not.toBe(first);
  });
});

describe('CA-L11-03 auto-complétion', () => {
  it('valeurs distinctes contenant le texte, les plus fréquentes d’abord (puis alphabétique), NULL proposé', () => {
    const m = model();
    expect(suggestions(m, 2, '')).toEqual(['NULL', 'Lyon', 'Paris']);
    expect(suggestions(m, 2, 'l')).toEqual(['Lyon']);
    expect(suggestions(m, 2, 'nu')).toEqual(['NULL']);
    expect(suggestions(m, 1, 'al')).toEqual(['alain', 'Alice']);
    expect(suggestions(m, 1, 'zzz')).toEqual([]);
  });

  it('reprend l’opérateur et les alternatives déjà saisis ; 50 au plus', () => {
    const m = model();
    expect(suggestions(m, 2, '=pa')).toEqual(['=Paris']);
    expect(suggestions(m, 2, 'lyon|pa')).toEqual(['lyon|Paris']);
    expect(splitInput('a|>=1')).toEqual({ prefix: 'a|>=', needle: '1' });
    const many = rowsModel(
      [{ name: 'n', type: 'Varchar' }],
      Array.from({ length: 80 }, (_, i) => [`v${i}`])
    );
    expect(suggestions(many, 0, '')).toHaveLength(50);
  });
});

describe('CA-L11-04 tri', () => {
  it('numérique : 2 avant 10 ; décroissant ; NULL toujours en dernier', () => {
    const state = new TableState();
    state.toggleSort(0);
    expect(ids(state)).toEqual([1, 2, 3, 10, 20]);
    state.toggleSort(0);
    expect(state.sort).toEqual({ column: 0, direction: 'desc' });
    expect(ids(state)).toEqual([20, 10, 3, 2, 1]);
    state.toggleSort(3); // date : NULL en dernier dans les deux sens
    expect(ids(state)).toEqual([2, 1, 20, 3, 10]);
    state.toggleSort(3);
    expect(ids(state)).toEqual([3, 20, 1, 2, 10]);
  });

  it('texte : ordre naturel (a2 avant a10), insensible à la casse, stable', () => {
    const m = rowsModel(
      [{ name: 'n', type: 'Varchar' }],
      [['a10'], ['A2'], ['a2'], [null], ['b']]
    );
    const state = new TableState();
    state.toggleSort(0);
    expect(state.indices(m)).toEqual([1, 2, 0, 4, 3]); // A2 et a2 gardent leur ordre d’origine
  });

  it('cycle croissant → décroissant → aucun, une seule colonne à la fois', () => {
    const state = new TableState();
    state.toggleSort(1);
    expect(state.sort).toEqual({ column: 1, direction: 'asc' });
    state.toggleSort(2);
    expect(state.sort).toEqual({ column: 2, direction: 'asc' });
    state.toggleSort(2);
    state.toggleSort(2);
    expect(state.sort).toBeNull();
  });

  it('le tri s’applique après le filtre', () => {
    const state = new TableState();
    state.setFilter(2, 'paris');
    state.toggleSort(0);
    state.toggleSort(0);
    expect(ids(state)).toEqual([10, 1]);
  });
});

describe('CA-L11-05 modèles', () => {
  it('aperçu : booléens, nombres, valeurs absentes', () => {
    const m = rowsModel(
      [
        { name: 'ok', type: 'Boolean' },
        { name: 'n', type: 'Numeric(10,2)' }
      ],
      [
        [true, '12.50'],
        [false, null]
      ]
    );
    expect(m.text(0, 0)).toBe('true');
    expect(m.text(1, 1)).toBeNull();
    expect(m.numeric(0)).toBe(false);
    expect(m.numeric(1)).toBe(true);
    const state = new TableState();
    state.setFilter(0, '=false');
    expect(state.indices(m)).toEqual([1]);
    state.setFilter(0, '');
    state.setFilter(1, '>10');
    expect(state.indices(m)).toEqual([0]);
  });

  const STATS: IStatsColumn[] = [
    {
      name: 'ville',
      type: 'Varchar(20)',
      family: 'text',
      nonNull: 90,
      nulls: 10,
      nullRate: 0.1,
      distinct: 5,
      min: 'Lyon',
      max: 'Paris',
      avg: null
    },
    {
      name: 'id',
      type: 'Integer',
      family: 'numeric',
      nonNull: 100,
      nulls: 0,
      nullRate: 0,
      distinct: 100,
      min: '1',
      max: '100',
      avg: '50.5'
    },
    {
      name: 'note',
      type: 'Float',
      family: 'numeric',
      nonNull: 5,
      nulls: 95,
      nullRate: 0.95,
      distinct: 2,
      min: '2',
      max: '10',
      avg: '6'
    }
  ];

  it('statistiques : filtre sur le texte affiché, tri sur la valeur numérique', () => {
    const m = statsModel(STATS);
    const state = new TableState();
    state.setFilter(0, 'i'); // « ville » et « id »... pas « note »
    expect(state.indices(m)).toEqual([0, 1]);
    state.reset();
    state.setFilter(4, '>50'); // taux de NULL en pourcentage : 95 %
    expect(state.indices(m)).toEqual([2]);
    state.reset();
    state.setFilter(4, '10,00 %'); // texte affiché
    expect(state.indices(m)).toEqual([0]);
    state.reset();
    state.toggleSort(2); // non nulles : 5, 90, 100
    expect(state.indices(m)).toEqual([2, 0, 1]);
    state.reset();
    state.setFilter(8, 'null'); // moyenne absente (« — »)
    expect(state.indices(m)).toEqual([0]);
  });
});

describe('CA-L11-06 export CSV filtré et trié', () => {
  it('ne contient que les lignes affichées, dans l’ordre trié', () => {
    const m = model();
    const state = new TableState();
    state.setFilter(2, 'paris');
    state.toggleSort(0);
    state.toggleSort(0);
    const csv = resultCsv(COLUMNS, visibleRows(ROWS, m, state));
    expect(csv).toBe(
      'id,nom,ville,cree\n10,Chloé,Paris,\n1,Alice,Paris,2024-01-05\n'
    );
  });

  it('statistiques : seules les colonnes affichées', () => {
    const stats: IStatsColumn[] = [
      {
        name: 'a',
        type: 'Integer',
        family: 'numeric',
        nonNull: 1,
        nulls: 0,
        nullRate: 0,
        distinct: 1
      },
      {
        name: 'b',
        type: 'Integer',
        family: 'numeric',
        nonNull: 2,
        nulls: 0,
        nullRate: 0,
        distinct: 2
      }
    ];
    const state = new TableState();
    state.setFilter(0, '=b');
    const csv = statsCsv(visibleRows(stats, statsModel(stats), state));
    expect(csv.trim().split('\n')).toHaveLength(2);
    expect(csv).toContain('\nb,Integer,');
    expect(csv).not.toContain('\na,');
  });
});

describe('CA-L11-14 colonnes de statistiques affichées', () => {
  const base = {
    type: 'Integer',
    family: 'numeric' as const,
    nonNull: 1,
    nulls: 0,
    nullRate: 0,
    distinct: 1
  };
  it('une métrique sans aucune valeur n’est pas affichée', () => {
    const columns: IStatsColumn[] = [
      { ...base, name: 'a', min: '1', max: '2' },
      { ...base, name: 'b', min: null, max: '3', trues: null }
    ];
    const used = usedMetricIndexes(columns).map(i => METRIC_COLUMNS[i].key);
    expect(used).toEqual(
      expect.arrayContaining(['nonNull', 'nulls', 'nullRate', 'min', 'max'])
    );
    expect(used).not.toContain('trues');
    expect(used).not.toContain('falses');
    expect(used).not.toContain('avg');
  });

  it('une colonne booléenne fait apparaître « trues » et « falses »', () => {
    const used = usedMetricIndexes([
      {
        ...base,
        name: 'ok',
        type: 'Boolean',
        family: 'boolean',
        trues: 3,
        falses: 0
      }
    ]).map(i => METRIC_COLUMNS[i].key);
    expect(used).toEqual(expect.arrayContaining(['trues', 'falses']));
  });

  it('aucune ligne : aucune métrique', () => {
    expect(usedMetricIndexes([])).toEqual([]);
  });
});
