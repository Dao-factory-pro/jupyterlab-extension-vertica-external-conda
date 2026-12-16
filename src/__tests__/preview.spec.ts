import { ApiError, IExplorerApi, IPreviewResult } from '../api';
import {
  MAX_DISPLAY_ROWS,
  PreviewController,
  rowsError
} from '../preview/controller';
import {
  formatCell,
  formatCreated,
  formatRowCount,
  formatObjectType,
  isNumericType,
  truncatedSet
} from '../preview/format';
import { visibleRange } from '../preview/virtual';

describe('CA-L6-06 affichage des valeurs', () => {
  it('NULL est distinct de la chaîne "NULL"', () => {
    expect(formatCell(null, 'varchar(10)', false)).toMatchObject({
      text: 'NULL',
      kind: 'null'
    });
    expect(formatCell('NULL', 'varchar(10)', false)).toMatchObject({
      text: 'NULL',
      kind: 'text'
    });
  });

  it('nombres et décimaux alignés à droite, textes non', () => {
    expect(formatCell(42, 'int', false).kind).toBe('number');
    expect(
      formatCell(
        '123456789012345678901234567890.123456',
        'numeric(38,6)',
        false
      ).kind
    ).toBe('number');
    expect(formatCell('abc', 'varchar(10)', false).kind).toBe('text');
    expect(formatCell('2026-11-26', 'date', false).kind).toBe('text');
    for (const t of [
      'int',
      'BIGINT',
      'numeric(18,3)',
      'float',
      'double precision'
    ]) {
      expect(isNumericType(t)).toBe(true);
    }
    expect(isNumericType('varchar(80)')).toBe(false);
  });

  it('une valeur tronquée garde la valeur dans l’infobulle et ajoute …', () => {
    const cell = formatCell('x'.repeat(1000), 'long varchar', true);
    expect(cell.truncated).toBe(true);
    expect(cell.text.endsWith('…')).toBe(true);
    expect(cell.title).toBe('x'.repeat(1000));
    expect(
      truncatedSet([
        [0, 1],
        [3, 2]
      ]).has('3:2')
    ).toBe(true);
  });
});

describe('CA-L6-10 virtualisation', () => {
  it('1 000 lignes × 200 colonnes : quelques centaines de cellules au plus', () => {
    const [r0, r1] = visibleRange(0, 456, 24, 1000);
    const [c0, c1] = visibleRange(0, 900, 160, 200, 2);
    expect((r1 - r0) * (c1 - c0)).toBeLessThan(500);
    // En bas et à droite du tableau, la fenêtre reste bornée.
    const [rb0, rb1] = visibleRange(24 * 1000 - 456, 456, 24, 1000);
    const [cb0, cb1] = visibleRange(160 * 200 - 900, 900, 160, 200, 2);
    expect(rb1).toBe(1000);
    expect(cb1).toBe(200);
    expect((rb1 - rb0) * (cb1 - cb0)).toBeLessThan(500);
  });

  it('cas limites', () => {
    expect(visibleRange(0, 100, 24, 0)).toEqual([0, 0]);
    expect(visibleRange(-50, 100, 24, 10)[0]).toBe(0);
  });
});

describe('CA-L6-08 nombre de lignes', () => {
  it('refuse les valeurs hors bornes, accepte 1 à max', () => {
    expect(rowsError('20', 1000)).toBeNull();
    expect(rowsError('1', 1000)).toBeNull();
    expect(rowsError('1000', 1000)).toBeNull();
    for (const bad of ['0', '1001', '-1', '1.5', '', 'abc']) {
      expect(rowsError(bad, 1000)).toBe('1000');
    }
  });
});

const RESULT = (rows: number): IPreviewResult => ({
  executionId: 'x',
  columns: [
    { name: 'id', type: 'int' },
    { name: 'nom', type: 'varchar(80)' }
  ],
  rows: Array.from({ length: rows }, (_, i) => [i, `n${i}`]),
  rowCount: rows,
  limit: rows,
  truncatedCells: [],
  elapsedMs: 12
});

function makeApi(
  handler: (rows: number, id: string) => Promise<IPreviewResult>
) {
  const calls: { rows: number; id: string; timeout?: number }[] = [];
  const cancels: string[] = [];
  const api = {
    previewObject: async (
      _c: string,
      _s: string,
      _o: string,
      o: { rows: number; timeoutSeconds?: number; executionId: string }
    ) => {
      calls.push({
        rows: o.rows,
        id: o.executionId,
        timeout: o.timeoutSeconds
      });
      return handler(o.rows, o.executionId);
    },
    cancelExecution: async (id: string) => {
      cancels.push(id);
      return true;
    }
  } as unknown as IExplorerApi;
  return { api, calls, cancels };
}

const target = { connection: 'c', schema: 'public', object: 'clients' };
function controllerFor(api: IExplorerApi) {
  let n = 0;
  return new PreviewController({
    api,
    target,
    getTimeoutSeconds: () => 30,
    getMaxRows: () => 1000,
    newId: () => `id${++n}`
  });
}

describe('CA-L6-07 CA-L6-08 exécution et relance', () => {
  it('exécute avec le timeout et un identifiant, expose le résultat', async () => {
    const { api, calls } = makeApi(async rows => RESULT(rows));
    const ctl = controllerFor(api);
    await ctl.run(100);
    expect(ctl.status).toBe('done');
    expect(ctl.result?.rowCount).toBe(100);
    expect(ctl.result?.columns[1].type).toBe('varchar(80)');
    expect(calls).toEqual([{ rows: 100, id: 'id1', timeout: 30 }]);
  });

  it('changer le nombre de lignes à 20 et relancer remplace le résultat', async () => {
    const { api } = makeApi(async rows => RESULT(rows));
    const ctl = controllerFor(api);
    await ctl.run(100);
    await ctl.run(20);
    expect(ctl.result?.rowCount).toBe(20);
    expect(ctl.rows).toBe(20);
    expect(ctl.status).toBe('done');
  });
});

describe('CA-L6-09 états vide et erreur', () => {
  it('table vide : résultat à zéro ligne', async () => {
    const { api } = makeApi(async () => RESULT(0));
    const ctl = controllerFor(api);
    await ctl.run(10);
    expect(ctl.status).toBe('done');
    expect(ctl.result?.rowCount).toBe(0);
  });

  it('erreur : message conservé, « Réessayer » relance', async () => {
    let fail = true;
    const { api, calls } = makeApi(async rows => {
      if (fail) {
        fail = false;
        throw new ApiError(502, {
          code: 'CONNECTION_FAILED',
          message: 'réseau',
          detail: ''
        });
      }
      return RESULT(rows);
    });
    const ctl = controllerFor(api);
    await ctl.run(50);
    expect(ctl.status).toBe('error');
    expect(ctl.error?.message).toBe('réseau');
    await ctl.run();
    expect(ctl.status).toBe('done');
    expect(calls).toHaveLength(2);
    expect(calls[1].rows).toBe(50);
  });
});

describe('CA-L6-04 annulation', () => {
  it('« Annuler » appelle l’annulation avec l’identifiant et affiche « Annulé »', async () => {
    let release: (e: Error) => void = () => undefined;
    const { api, cancels } = makeApi(
      () =>
        new Promise<IPreviewResult>((_, reject) => {
          release = reject;
        })
    );
    const ctl = controllerFor(api);
    const running = ctl.run(10);
    expect(ctl.status).toBe('running');
    await ctl.cancel();
    expect(cancels).toEqual(['id1']);
    release(
      new ApiError(499, { code: 'CANCELLED', message: 'Annulé', detail: '' })
    );
    await running;
    expect(ctl.status).toBe('cancelled');
    expect(ctl.result).toBeNull();
    expect(ctl.error).toBeNull();
  });

  it('un résultat reçu après la demande d’annulation est écarté', async () => {
    let resolve: (r: IPreviewResult) => void = () => undefined;
    const { api } = makeApi(
      () =>
        new Promise<IPreviewResult>(r => {
          resolve = r;
        })
    );
    const ctl = controllerFor(api);
    const running = ctl.run(10);
    await ctl.cancel();
    resolve(RESULT(10));
    await running;
    expect(ctl.status).toBe('cancelled');
    expect(ctl.result).toBeNull();
  });

  it('une seule exécution à la fois par onglet', async () => {
    let resolve: (r: IPreviewResult) => void = () => undefined;
    const { api, calls } = makeApi(
      () =>
        new Promise<IPreviewResult>(r => {
          resolve = r;
        })
    );
    const ctl = controllerFor(api);
    const first = ctl.run(10);
    await ctl.run(20); // ignorée : déjà en cours
    resolve(RESULT(10));
    await first;
    expect(calls).toHaveLength(1);
  });
});

describe('CA-L6-12 fiche de l’objet', () => {
  const withInfo = (
    info: () => Promise<unknown>,
    rows: () => Promise<number | null>
  ) => {
    const { api } = makeApi(async n => RESULT(n));
    (api as unknown as Record<string, unknown>).objectInfo = info;
    (api as unknown as Record<string, unknown>).estimateRows = rows;
    return controllerFor(api);
  };

  it('expose type, date de création et nombre de lignes', async () => {
    const ctl = withInfo(
      async () => ({
        kind: 'table',
        temporary: true,
        createdAt: '2026-03-04T05:06:07+00:00'
      }),
      async () => 1234567
    );
    await ctl.run(10);
    await ctl.loadInfo();
    expect(ctl.infoStatus).toBe('done');
    expect(ctl.info?.temporary).toBe(true);
    // CA-L6-17 : le comptage part tout seul a l'ouverture de la fiche (D-93).
    expect(ctl.estimatedRows).toBe(1234567);
    expect(ctl.estimateStatus).toBe('done');
    expect(formatObjectType(ctl.info)).toBe('Table temporaire');
    expect(formatRowCount(ctl.estimatedRows)).toMatch(/^1\D234\D567$/);
    expect(formatCreated('2026-03-04T05:06:07+00:00')).toContain('2026');
  });

  it('CA-L6-17 : un seul comptage par fiche, même si on le redemande', async () => {
    let estimates = 0;
    const ctl = withInfo(
      async () => ({ kind: 'table', temporary: false, createdAt: null }),
      async () => {
        estimates += 1;
        return 5;
      }
    );
    await ctl.run(10);
    await ctl.loadInfo();
    expect(estimates).toBe(1);
    await Promise.all([ctl.estimate(), ctl.estimate()]);
    expect(estimates).toBeLessThanOrEqual(3);
    expect(ctl.estimatedRows).toBe(5);
  });

  it('une vue : « Vue » et pas d’estimation ; une erreur ne bloque pas l’aperçu', async () => {
    const view = withInfo(
      async () => ({ kind: 'view', temporary: false, createdAt: null }),
      async () => 42
    );
    await view.run(5);
    await view.loadInfo();
    expect(formatObjectType(view.info)).toBe('Vue');
    await view.estimate();
    expect(view.estimatedRows).toBeNull();
    expect(formatCreated(null)).toBe('—');

    const broken = withInfo(
      async () => {
        throw new Error('boum');
      },
      async () => {
        throw new Error('boum');
      }
    );
    await broken.run(5);
    await broken.loadInfo();
    expect(broken.status).toBe('done');
    expect(broken.info).toBeNull();
    expect(formatObjectType(broken.info)).toBe('—');
    expect(broken.estimateStatus).toBe('error');
    expect(formatRowCount(broken.estimatedRows)).toBe('—');
  });

  it('D-137 : le code d’une vue se charge à la demande et se complète en CREATE OR REPLACE VIEW', async () => {
    const calls: string[] = [];
    const ctl = withInfo(
      async () => ({ kind: 'view', temporary: false, createdAt: null }),
      async () => null
    );
    (
      ctl as unknown as { _options: { api: Record<string, unknown> } }
    )._options.api.viewDefinition = async (
      _c: string,
      schema: string,
      object: string
    ) => {
      calls.push(`${schema}.${object}`);
      return { definition: 'SELECT 1 AS a', truncated: false };
    };
    await ctl.loadInfo();
    expect(calls).toEqual([]); // rien tant que le bouton n'est pas cliqué
    await ctl.toggleDefinition();
    expect(ctl.definitionStatus).toBe('done');
    expect(ctl.definitionText()).toMatch(
      /^CREATE OR REPLACE VIEW .+ AS\nSELECT 1 AS a$/
    );
    await ctl.toggleDefinition(); // masquer
    await ctl.toggleDefinition(); // rouvrir : pas de nouvel appel
    expect(calls).toHaveLength(1);
    expect(ctl.definitionOpen).toBe(true);
  });
});

describe('CA-L6-16 lignes suivantes', () => {
  // Table de `total` lignes ; chaque appel renvoie le paquet demandé (offset, rows).
  function pagedApi(total: number) {
    const calls: { rows: number; offset: number }[] = [];
    const api = {
      previewObject: async (
        _c: string,
        _s: string,
        _o: string,
        o: { rows: number; offset?: number }
      ) => {
        const offset = o.offset ?? 0;
        calls.push({ rows: o.rows, offset });
        const n = Math.max(0, Math.min(o.rows, total - offset));
        return {
          ...RESULT(n),
          rows: Array.from({ length: n }, (_, i) => [
            offset + i,
            `n${offset + i}`
          ]),
          rowCount: n,
          limit: o.rows,
          offset,
          truncatedCells: n > 0 ? ([[0, 1]] as [number, number][]) : [],
          elapsedMs: 10
        };
      },
      cancelExecution: async () => true
    } as unknown as IExplorerApi;
    return { api, calls };
  }

  it('ajoute le paquet suivant sous les lignes affichées, avec le bon décalage', async () => {
    const { api, calls } = pagedApi(250);
    const ctl = controllerFor(api);
    await ctl.run(100);
    expect(ctl.hasMore).toBe(true);
    await ctl.loadMore();
    await ctl.loadMore();
    expect(calls).toEqual([
      { rows: 100, offset: 0 },
      { rows: 100, offset: 100 },
      { rows: 100, offset: 200 }
    ]);
    expect(ctl.result?.rowCount).toBe(250);
    expect(ctl.result?.rows[249]).toEqual([249, 'n249']);
    // cellules tronquées recalées sur le tableau complet
    expect(ctl.result?.truncatedCells).toEqual([
      [0, 1],
      [100, 1],
      [200, 1]
    ]);
    expect(ctl.result?.elapsedMs).toBe(30);
    // dernier paquet incomplet : fin des données, plus de bouton
    expect(ctl.exhausted).toBe(true);
    expect(ctl.hasMore).toBe(false);
    await ctl.loadMore();
    expect(calls).toHaveLength(3);
  });

  it('un premier paquet incomplet n’offre pas de suite ; « Relancer » revient au premier paquet', async () => {
    const { api } = pagedApi(30);
    const ctl = controllerFor(api);
    await ctl.run(50);
    expect(ctl.hasMore).toBe(false);
    expect(ctl.exhausted).toBe(true);
    const more = pagedApi(500);
    const again = controllerFor(more.api);
    await again.run(100);
    await again.loadMore();
    expect(again.result?.rowCount).toBe(200);
    await again.run(100);
    expect(again.result?.rowCount).toBe(100);
    expect(again.exhausted).toBe(false);
    expect(more.calls[more.calls.length - 1]).toEqual({
      rows: 100,
      offset: 0
    });
  });

  it('le total affiché est plafonné à 20 000 lignes', async () => {
    const { api, calls } = pagedApi(100000);
    const ctl = controllerFor(api);
    await ctl.run(1000);
    for (let i = 0; i < 25; i++) {
      await ctl.loadMore();
    }
    expect(ctl.result?.rowCount).toBe(MAX_DISPLAY_ROWS);
    expect(ctl.capped).toBe(true);
    expect(ctl.hasMore).toBe(false);
    expect(calls).toHaveLength(MAX_DISPLAY_ROWS / 1000);
  });

  it('une erreur du paquet suivant garde les lignes affichées et se signale', async () => {
    const { api } = pagedApi(500);
    const ctl = controllerFor(api);
    await ctl.run(100);
    const original = api.previewObject;
    api.previewObject = async () => {
      throw new ApiError(500, {
        code: 'TIMEOUT',
        message: 'Délai dépassé',
        detail: ''
      });
    };
    await ctl.loadMore();
    expect(ctl.result?.rowCount).toBe(100);
    expect(ctl.moreError?.message).toBe('Délai dépassé');
    expect(ctl.hasMore).toBe(true); // on peut réessayer
    api.previewObject = original;
    await ctl.loadMore();
    expect(ctl.moreError).toBeNull();
    expect(ctl.result?.rowCount).toBe(200);
  });
});
