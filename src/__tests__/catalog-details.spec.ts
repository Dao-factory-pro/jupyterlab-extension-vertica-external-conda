import { ICatalogStatus } from '../api';
import { detailRows, formatKo, IDetailsLabels } from '../catalog-details';

const L: IDetailsLabels = {
  status: 'Statut',
  loaded: 'Lu à',
  expires: 'Valable jusqu’à',
  schemas: 'Schémas',
  objects: 'Tables et vues',
  columns: 'Colonnes',
  columnsSchemas: 'Schémas chargés',
  none: 'aucun',
  size: 'Taille',
  unit: 'ko',
  measuring: 'Mesure…'
};
const fmt = (n: number): string => String(n);
const time = (t: number): string => `t${t}`;

const ready: ICatalogStatus = {
  status: 'ready',
  loadedAt: 100,
  expiresAt: 200,
  counts: { schemas: 3, objects: 40, columns: 5000 }
};

describe('menu État du catalogue (lot 19)', () => {
  it('CA-L19-05 : la taille est en ko (1024 octets), au moins 1 ko si non vide', () => {
    expect(formatKo(0, fmt)).toBe('0');
    expect(formatKo(1, fmt)).toBe('1');
    expect(formatKo(1024, fmt)).toBe('1');
    expect(formatKo(25_000_000, fmt)).toBe('24414');
  });

  it('CA-L19-06 : effectifs, dates et taille sont dans le menu', () => {
    const rows = detailRows({ ...ready, sizeBytes: 2048 }, 'À jour', L, {
      format: fmt,
      time
    });
    expect(rows).toEqual([
      { label: 'Statut', value: 'À jour' },
      { label: 'Lu à', value: 't100' },
      { label: 'Valable jusqu’à', value: 't200' },
      { label: 'Schémas', value: '3' },
      { label: 'Tables et vues', value: '40' },
      { label: 'Colonnes', value: '5000' },
      { label: 'Taille', value: '2 ko' }
    ]);
  });

  it('CA-L19-07 : taille pas encore mesurée, puis cache absent', () => {
    const waiting = detailRows(ready, 'À jour', L, { format: fmt, time });
    expect(waiting[waiting.length - 1]).toEqual({
      label: 'Taille',
      value: 'Mesure…'
    });
    const absent = detailRows(
      { status: 'absent', loadedAt: null, expiresAt: null, counts: null },
      'Non chargé',
      L,
      { format: fmt, time }
    );
    expect(absent).toEqual([{ label: 'Statut', value: 'Non chargé' }]);
  });
});

describe('CA-L21-06 liste des schémas aux colonnes chargées', () => {
  it('est affichée dans le menu, ou « aucun »', () => {
    const some = detailRows(
      { ...ready, columnsSchemas: ['public', 'ventes'] },
      'À jour',
      L,
      { format: fmt, time }
    );
    expect(some).toContainEqual({
      label: 'Schémas chargés',
      value: 'public, ventes'
    });
    const none = detailRows({ ...ready, columnsSchemas: [] }, 'À jour', L, {
      format: fmt,
      time
    });
    expect(none).toContainEqual({ label: 'Schémas chargés', value: 'aucun' });
  });
});
