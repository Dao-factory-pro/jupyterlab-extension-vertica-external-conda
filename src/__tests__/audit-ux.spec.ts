import {
  cellTsv,
  columnAt,
  columnTsv,
  copyText,
  fitWidth,
  rectToTsv,
  rowTsv,
  selectionRect
} from '../table/clipboard';
import { rowsModel } from '../table/models';
import { MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH, TableState } from '../table/state';
import { errorPosition, wordEnd } from '../sql/editor-marks';
import { statementRangeAt } from '../sql/split';

const COLUMNS = [
  { name: 'id', type: 'Integer' },
  { name: 'nom', type: 'Varchar' }
];
const ROWS = [
  [1, 'Alice'],
  [2, null],
  [3, 'a\tb\nc']
];
const model = () => rowsModel(COLUMNS, ROWS);
const SHOWN = [0, 1, 2];

describe('CA-L12-01 copie du tableau (E1)', () => {
  it('cellule, ligne, colonne et rectangle en TSV ; NULL vide ; tabulations remplacées', () => {
    const m = model();
    expect(copyText(null)).toBe('');
    expect(cellTsv(m, SHOWN, 0, 1)).toBe('Alice');
    expect(cellTsv(m, SHOWN, 1, 1)).toBe('');
    expect(rowTsv(m, SHOWN, 0)).toBe('1\tAlice');
    expect(columnTsv(m, SHOWN, 0)).toBe('1\n2\n3');
    expect(rectToTsv(m, SHOWN, { r0: 1, r1: 2, c0: 0, c1: 1 })).toBe(
      '2\t\n3\ta b c'
    );
  });

  it('la copie suit l’ordre affiché (filtre et tri)', () => {
    const m = model();
    expect(columnTsv(m, [2, 0], 0)).toBe('3\n1');
  });

  it('rectangle d’une sélection, ancre et cellule courante dans n’importe quel ordre', () => {
    expect(
      selectionRect({ anchorRow: 3, anchorCol: 2, row: 1, col: 4 })
    ).toEqual({ r0: 1, r1: 3, c0: 2, c1: 4 });
  });
});

describe('CA-L12-02 colonnes redimensionnables (E3) et ligne de filtres repliable (E2)', () => {
  it('largeurs bornées, mémorisées, remises à zéro avec un nouveau résultat', () => {
    const state = new TableState();
    expect(state.width(0)).toBe(160);
    state.setWidth(0, 10);
    expect(state.width(0)).toBe(MIN_COLUMN_WIDTH);
    state.setWidth(0, 5000);
    expect(state.width(0)).toBe(MAX_COLUMN_WIDTH);
    state.setWidth(1, 240.4);
    expect(state.width(1)).toBe(240);
    state.newResult();
    expect(state.width(0)).toBe(160);
    expect(state.width(1)).toBe(160);
  });

  it('redimensionner ou sélectionner ne recalcule pas les lignes visibles', () => {
    const state = new TableState();
    const m = model();
    const first = state.indices(m);
    state.setWidth(0, 200);
    state.setSelection({ anchorRow: 0, anchorCol: 0, row: 1, col: 1 });
    expect(state.indices(m)).toBe(first);
    state.setFilter(1, 'a');
    expect(state.indices(m)).not.toBe(first);
  });

  it('ligne de filtres masquée par défaut, imposée par un filtre actif', () => {
    const state = new TableState();
    expect(state.filtersVisible).toBe(false);
    state.toggleFilters();
    expect(state.filtersVisible).toBe(true);
    state.toggleFilters();
    expect(state.filtersVisible).toBe(false);
    state.setFilter(0, '1');
    expect(state.filtersVisible).toBe(true);
    state.toggleFilters(); // sans effet tant qu'un filtre est actif
    expect(state.filtersVisible).toBe(true);
    state.reset();
    expect(state.filtersVisible).toBe(false);
  });

  it('ajuster au contenu : largeur proportionnelle au texte le plus long', () => {
    const m = model();
    expect(fitWidth(m, SHOWN, 1, 'nom')).toBeGreaterThan(
      fitWidth(m, SHOWN, 0, 'id')
    );
  });

  it('colonne sous un décalage, par dichotomie', () => {
    const offsets = [0, 100, 250, 400, 600];
    expect(columnAt(offsets, 0)).toBe(0);
    expect(columnAt(offsets, 99)).toBe(0);
    expect(columnAt(offsets, 100)).toBe(1);
    expect(columnAt(offsets, 399)).toBe(2);
    expect(columnAt(offsets, 5000)).toBe(4);
  });
});

describe('CA-L12-03 erreur SQL : position et requête active (F1, F3)', () => {
  it('position lue dans le message ou le détail de Vertica', () => {
    expect(
      errorPosition({
        message: 'Syntax error at or near "boum" at character 8',
        detail: ''
      })
    ).toBe(8);
    expect(
      errorPosition({
        message: 'erreur',
        detail: 'Sqlstate: 42601, Position: 15'
      })
    ).toBe(15);
    expect(
      errorPosition({ message: 'Aucune position', detail: '' })
    ).toBeNull();
    expect(errorPosition({ message: 'at character 0', detail: '' })).toBeNull();
  });

  it('fin du mot fautif', () => {
    expect(wordEnd('SELECT boum FROM x', 7)).toBe(11);
    expect(wordEnd('SELECT (1', 7)).toBe(8);
    expect(wordEnd('x', 0)).toBe(1);
  });

  it('bornes de la requête sous le curseur dans le texte d’origine', () => {
    const text = 'SELECT 1;\n  SELECT 2 ;';
    const second = statementRangeAt(text, 14);
    expect(second?.text).toBe('SELECT 2');
    expect(text.slice(second?.from, second?.to)).toBe('SELECT 2');
  });
});
