import { IStatsColumn } from '../api';
import { classifyColumn, highlightHint, nullLevel } from '../stats/format';

const col = (patch: Partial<IStatsColumn>): IStatsColumn => ({
  name: 'c',
  type: 'int',
  family: 'numeric',
  nonNull: 100,
  nulls: 0,
  nullRate: 0,
  distinct: 50,
  ...patch
});

describe('CA-L7-16 classification des statistiques', () => {
  it('niveaux de nulles : 0 neutre, 2 % info, 5 % avertissement, 100 % erreur', () => {
    expect(nullLevel(0)).toBe('none');
    expect(nullLevel(null)).toBe('none');
    expect(nullLevel(0.02)).toBe('low');
    expect(nullLevel(0.05)).toBe('warn');
    expect(nullLevel(0.5)).toBe('warn');
    expect(nullLevel(1)).toBe('all');
  });

  it('unique, constante, entièrement nulle', () => {
    expect(classifyColumn(col({ distinct: 100 })).unique).toBe(true);
    expect(classifyColumn(col({ distinct: 99 })).unique).toBe(false);
    expect(classifyColumn(col({ distinct: 1 })).constant).toBe(true);
    const allNull = classifyColumn(
      col({ nonNull: 0, nulls: 80, nullRate: 1, distinct: 0 })
    );
    expect(allNull.allNull).toBe(true);
    expect(allNull.unique || allNull.constant).toBe(false);
  });

  it('table vide et distinct inconnu : aucune erreur', () => {
    const empty = classifyColumn(
      col({ nonNull: 0, nulls: 0, nullRate: null, distinct: null })
    );
    expect(empty).toMatchObject({
      nullLevel: 'none',
      unique: false,
      constant: false,
      allNull: false,
      rate: 0
    });
    // une seule valeur non nulle n'est ni unique ni constante
    expect(classifyColumn(col({ nonNull: 1, distinct: 1 }))).toMatchObject({
      unique: false,
      constant: false
    });
  });

  it('les infobulles expliquent la mise en évidence', () => {
    const h = classifyColumn(col({ distinct: 100, nullRate: 0.1 }));
    expect(highlightHint('nullRate', h)).toMatch(/5 %/);
    expect(highlightHint('distinct', h)).toMatch(/clé potentielle/);
    expect(highlightHint('min', h)).toBeUndefined();
  });
});
