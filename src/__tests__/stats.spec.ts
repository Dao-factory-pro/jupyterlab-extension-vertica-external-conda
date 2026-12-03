import { ApiError, IExplorerApi, IStatsColumn, IStatsResult } from '../api';
import { StatsController, sampleError } from '../stats/controller';
import { METRIC_COLUMNS, formatRate, formatValue } from '../stats/format';

const COLUMN = (over: Partial<IStatsColumn> = {}): IStatsColumn => ({
  name: 'age',
  type: 'int',
  family: 'numeric',
  nonNull: 99120,
  nulls: 880,
  nullRate: 0.0088,
  distinct: 97,
  min: '18',
  max: '99',
  avg: '41.7',
  stddev: '12.3',
  ...over
});

const RESULT = (mode: 'sample' | 'full', rows = 100000): IStatsResult => ({
  executionId: 'x',
  mode,
  method: mode === 'full' ? 'full' : 'limit',
  sampleRows: rows,
  requestedSampleRows: mode === 'full' ? null : rows,
  exact: mode === 'full',
  queries: 1,
  elapsedMs: 830,
  columns: [COLUMN()]
});

describe('formatage des métriques', () => {
  it('taux en pourcentage français, valeurs absentes en tiret', () => {
    expect(formatRate(0.0088)).toBe('0,88 %');
    expect(formatRate(0)).toBe('0,00 %');
    expect(formatRate(null)).toBe('—');
    expect(formatValue(undefined)).toBe('—');
    expect(formatValue(null)).toBe('—');
    expect(formatValue(0)).toBe('0');
    expect(formatValue('18')).toBe('18');
  });

  it('une colonne texte n’affiche que ses métriques (autres en tiret)', () => {
    const text = COLUMN({
      family: 'text',
      type: 'varchar(20)',
      min: 'ab',
      max: 'abcd',
      avg: undefined,
      stddev: undefined,
      minLength: 2,
      maxLength: 4
    });
    const cells: Record<string, string> = {};
    METRIC_COLUMNS.forEach(m => {
      cells[m.key] = m.value(text);
    });
    expect(cells).toMatchObject({
      nonNull: '99120',
      min: 'ab',
      max: 'abcd',
      avg: '—',
      stddev: '—',
      minLength: '2',
      maxLength: '4',
      trues: '—'
    });
  });
});

describe('taille d’échantillon', () => {
  it('refuse les valeurs hors bornes', () => {
    expect(sampleError('1000', 10_000_000)).toBeNull();
    expect(sampleError('10000000', 10_000_000)).toBeNull();
    for (const bad of ['0', '10000001', '-1', '2.5', '', 'x']) {
      expect(sampleError(bad, 10_000_000)).toBe('10000000');
    }
  });
});

interface IApiLog {
  stats: {
    mode: string;
    sampleRows?: number;
    confirm?: boolean;
    id: string;
    t?: number;
  }[];
  estimates: number;
  cancels: string[];
}

function setup(
  handler: (o: {
    mode: string;
    sampleRows?: number;
    confirm?: boolean;
    executionId: string;
  }) => Promise<IStatsResult>,
  confirm: boolean | ((n: number | null) => boolean) = true,
  estimate: number | null = 12345
) {
  const log: IApiLog = { stats: [], estimates: 0, cancels: [] };
  const confirmCalls: (number | null)[] = [];
  const api = {
    computeStats: async (
      _c: string,
      _s: string,
      _o: string,
      o: {
        mode: string;
        sampleRows?: number;
        confirm?: boolean;
        executionId: string;
        timeoutSeconds?: number;
      }
    ) => {
      log.stats.push({
        mode: o.mode,
        sampleRows: o.sampleRows,
        confirm: o.confirm,
        id: o.executionId,
        t: o.timeoutSeconds
      });
      return handler(o);
    },
    estimateRows: async () => {
      log.estimates++;
      return estimate;
    },
    cancelExecution: async (id: string) => {
      log.cancels.push(id);
      return true;
    }
  } as unknown as IExplorerApi;
  let n = 0;
  const controller = new StatsController(
    {
      api,
      target: { connection: 'c', schema: 'public', object: 'clients' },
      getTimeoutSeconds: () => 120,
      getMaxSampleRows: () => 10_000_000,
      confirmFull: async estimate => {
        // P-15 : l'estimation n'est demandée que par la boîte (ici, à la demande du test).
        const e = await estimate();
        confirmCalls.push(e);
        return typeof confirm === 'function' ? confirm(e) : confirm;
      },
      newId: () => `id${++n}`
    },
    100000
  );
  return { controller, log, confirmCalls };
}

describe('CA-L7-12 mode échantillon par défaut', () => {
  it('lance en échantillon avec le timeout propre aux statistiques', async () => {
    const { controller, log } = setup(async () => RESULT('sample'));
    await controller.run();
    expect(controller.status).toBe('done');
    expect(controller.mode).toBe('sample');
    expect(controller.result?.exact).toBe(false);
    expect(log.stats).toEqual([
      { mode: 'sample', sampleRows: 100000, confirm: false, id: 'id1', t: 120 }
    ]);
  });

  it('changer la taille et relancer remplace le résultat', async () => {
    const { controller, log } = setup(async o =>
      RESULT('sample', o.sampleRows)
    );
    await controller.run('sample', 100000);
    await controller.run('sample', 500);
    expect(controller.result?.sampleRows).toBe(500);
    expect(log.stats.map(s => s.sampleRows)).toEqual([100000, 500]);
  });
});

describe('CA-L7-07 mode complet avec confirmation', () => {
  it('affiche la confirmation avec la taille estimée puis lance avec confirm: true', async () => {
    const { controller, log, confirmCalls } = setup(async () =>
      RESULT('full', 12345)
    );
    expect(await controller.requestFull()).toBe(true);
    expect(confirmCalls).toEqual([12345]);
    expect(log.stats).toEqual([
      { mode: 'full', sampleRows: undefined, confirm: true, id: 'id1', t: 120 }
    ]);
    expect(controller.mode).toBe('full');
    expect(controller.result?.exact).toBe(true);
  });

  it('« Annuler » dans la confirmation n’émet aucun calcul', async () => {
    const { controller, log, confirmCalls } = setup(
      async () => RESULT('full'),
      false
    );
    expect(await controller.requestFull()).toBe(false);
    expect(confirmCalls).toHaveLength(1);
    expect(log.stats).toEqual([]);
    expect(controller.status).toBe('idle');
    expect(controller.mode).toBe('sample');
  });

  it('estimation indisponible : la confirmation reçoit null', async () => {
    const { controller, confirmCalls } = setup(
      async () => RESULT('full'),
      true,
      null
    );
    await controller.requestFull();
    expect(confirmCalls).toEqual([null]);
  });
});

describe('CA-L7-09 annulation et erreurs', () => {
  it('« Annuler » appelle l’annulation avec l’identifiant et affiche « Annulé »', async () => {
    let release: (e: Error) => void = () => undefined;
    const { controller, log } = setup(
      () =>
        new Promise<IStatsResult>((_, reject) => {
          release = reject;
        })
    );
    const running = controller.run();
    await controller.cancel();
    expect(log.cancels).toEqual(['id1']);
    release(new ApiError(499, { code: 'CANCELLED', message: 'x', detail: '' }));
    await running;
    expect(controller.status).toBe('cancelled');
    expect(controller.result).toBeNull();
  });

  it('erreur : message conservé, « Réessayer » relance', async () => {
    let fail = true;
    const { controller, log } = setup(async () => {
      if (fail) {
        fail = false;
        throw new ApiError(408, {
          code: 'TIMEOUT',
          message: 'délai',
          detail: ''
        });
      }
      return RESULT('sample');
    });
    await controller.run();
    expect(controller.status).toBe('error');
    expect(controller.error?.message).toBe('délai');
    await controller.run();
    expect(controller.status).toBe('done');
    expect(log.stats).toHaveLength(2);
  });
});
