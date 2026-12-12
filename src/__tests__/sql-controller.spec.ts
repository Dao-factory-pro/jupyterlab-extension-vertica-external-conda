import { ApiError, IExplorerApi, ISqlApi, ISqlResult } from '../api';
import { SqlController } from '../sql/controller';
import { StatsController } from '../stats/controller';

const RESULT = (kind: 'read' | 'write' = 'read', rows = 2): ISqlResult => ({
  executionId: 'x',
  kind,
  columns: [{ name: 'n', type: 'Integer' }],
  rows: Array.from({ length: rows }, (_, i) => [i]),
  rowCount: rows,
  limit: 1000,
  truncated: false,
  truncatedCells: [],
  elapsedMs: 5,
  message: kind === 'write' ? '2 ligne(s) affectée(s).' : null
});

function setup(
  handler: (sql: string, confirm: boolean) => Promise<ISqlResult>,
  confirm: (
    sql: string,
    connection: string,
    batch?: { writes: number; total: number }
  ) => Promise<boolean> = async () => true,
  authenticate?: (connection: string, write: boolean) => Promise<boolean>
) {
  const calls: { sql: string; confirmWrite: boolean; rows: number }[] = [];
  const cancels: string[] = [];
  const statsCalls: string[] = [];
  const api = {
    runSql: async (
      _c: string,
      sql: string,
      o: { rows: number; confirmWrite?: boolean }
    ) => {
      calls.push({ sql, confirmWrite: !!o.confirmWrite, rows: o.rows });
      return handler(sql, !!o.confirmWrite);
    },
    cancelExecution: async (id: string) => {
      cancels.push(id);
      return true;
    },
    computeSqlStats: async (_c: string, sql: string) => {
      statsCalls.push(sql);
      return {
        executionId: 's',
        mode: 'sample',
        method: 'limit',
        sampleRows: 2,
        requestedSampleRows: 100,
        exact: true,
        queries: 1,
        elapsedMs: 3,
        columns: []
      };
    }
  } as unknown as IExplorerApi & ISqlApi;
  let n = 0;
  const controller = new SqlController({
    api,
    getConnection: () => 'prod',
    getTimeoutSeconds: () => 30,
    getMaxRows: () => 10000,
    confirmWrite: confirm,
    authenticate,
    createStats: (connection, sql) =>
      new StatsController(
        {
          api,
          target: {
            connection,
            schema: '',
            object: '',
            sql,
            label: 'Résultat SQL'
          },
          getTimeoutSeconds: () => 120,
          getMaxSampleRows: () => 1000,
          confirmFull: async () => true
        },
        100
      ),
    newId: () => `sq${++n}`
  });
  return { controller, calls, cancels, statsCalls };
}

const confirmationRequired = () =>
  new ApiError(409, {
    code: 'CONFIRMATION_REQUIRED',
    message: 'confirmation requise',
    detail: ''
  });

describe('CA-L8-10 exécution et résultat', () => {
  it('exécute la requête avec le nombre de lignes et expose le résultat', async () => {
    const { controller, calls } = setup(async () => RESULT());
    await controller.run('SELECT n FROM t', 50);
    expect(calls).toEqual([
      { sql: 'SELECT n FROM t', confirmWrite: false, rows: 50 }
    ]);
    expect(controller.status).toBe('done');
    expect(controller.result?.rowCount).toBe(2);
    expect(controller.rows).toBe(50);
  });

  it('texte vide ou sans connexion : rien n’est envoyé', async () => {
    const { controller, calls } = setup(async () => RESULT());
    await controller.run('   ');
    expect(calls).toEqual([]);
    expect(controller.status).toBe('idle');
  });

  it('une erreur de la base est affichée avec son message et la requête reste modifiable', async () => {
    const { controller } = setup(async () => {
      throw new ApiError(400, {
        code: 'QUERY_FAILED',
        message: 'Syntax error at or near "SELEC"',
        detail: ''
      });
    });
    await controller.run('SELEC 1');
    expect(controller.status).toBe('error');
    expect(controller.error?.message).toContain('Syntax error');
    expect(controller.result).toBeNull();
  });

  it('« Annuler » interrompt l’exécution en cours', async () => {
    let release: (r: ISqlResult) => void = () => undefined;
    const { controller, cancels } = setup(
      () => new Promise<ISqlResult>(resolve => (release = resolve))
    );
    const running = controller.run('SELECT slow()');
    await Promise.resolve();
    expect(controller.status).toBe('running');
    await controller.cancel();
    expect(cancels).toEqual(['sq1']);
    release(RESULT());
    await running;
    expect(controller.status).toBe('cancelled');
    expect(controller.result).toBeNull();
  });
});

describe('CA-L8-11 modification et confirmation', () => {
  const handler = async (_sql: string, confirm: boolean) => {
    if (!confirm) {
      throw confirmationRequired();
    }
    return RESULT('write', 1);
  };

  it('refuser la confirmation n’exécute rien (une seule requête envoyée, non confirmée)', async () => {
    const asked: string[] = [];
    const { controller, calls } = setup(handler, async sql => {
      asked.push(sql);
      return false;
    });
    await controller.run('DELETE FROM t');
    expect(asked).toEqual(['DELETE FROM t']);
    expect(calls.map(c => c.confirmWrite)).toEqual([false]);
    expect(controller.status).toBe('idle');
    expect(controller.result).toBeNull();
  });

  it('accepter renvoie la requête avec confirmWrite et affiche le message', async () => {
    const { controller, calls } = setup(handler);
    await controller.run('DELETE FROM t');
    expect(calls.map(c => c.confirmWrite)).toEqual([false, true]);
    expect(controller.status).toBe('done');
    expect(controller.result?.message).toContain('affectée');
    expect(controller.canStats).toBe(false); // pas de statistiques sur une modification
  });

  it('une lecture ne demande jamais de confirmation', async () => {
    const asked: string[] = [];
    const { controller } = setup(
      async () => RESULT(),
      async sql => {
        asked.push(sql);
        return true;
      }
    );
    await controller.run('SELECT 1');
    expect(asked).toEqual([]);
  });
});

describe('CA-L8-12 bascule résultat / statistiques', () => {
  it('statistiques désactivées avant toute exécution et après une modification', async () => {
    const { controller } = setup(async sql =>
      /^select/i.test(sql) ? RESULT() : RESULT('write', 1)
    );
    expect(controller.canStats).toBe(false);
    controller.setView('stats');
    expect(controller.view).toBe('result');
    await controller.run('SELECT 1');
    expect(controller.canStats).toBe(true);
    await controller.run('UPDATE t SET a = 1', 10).catch(() => undefined);
    expect(controller.canStats).toBe(false);
  });

  it('les statistiques portent sur la requête exécutée, pas sur le texte courant', async () => {
    const { controller, statsCalls } = setup(async () => RESULT());
    await controller.run('SELECT n FROM t WHERE n > 1');
    controller.setView('stats');
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.view).toBe('stats');
    expect(statsCalls).toEqual(['SELECT n FROM t WHERE n > 1']);
    expect(controller.stats?.target.sql).toBe('SELECT n FROM t WHERE n > 1');
    expect(controller.stats?.target.label).toBe('Résultat SQL');
    // repasser au résultat puis revenir : pas de nouveau calcul
    controller.setView('result');
    controller.setView('stats');
    await Promise.resolve();
    expect(statsCalls).toHaveLength(1);
  });

  it('une nouvelle exécution remplace les statistiques et revient au résultat', async () => {
    const { controller, statsCalls } = setup(async () => RESULT());
    await controller.run('SELECT 1');
    controller.setView('stats');
    await Promise.resolve();
    await controller.run('SELECT 2');
    expect(controller.view).toBe('result');
    expect(controller.stats?.status).toBe('idle');
    controller.setView('stats');
    await Promise.resolve();
    expect(statsCalls).toEqual(['SELECT 1', 'SELECT 2']);
  });

  it('le mode complet d’une requête n’a pas d’estimation de taille', async () => {
    let estimated = false;
    const api = {
      estimateRows: async () => {
        estimated = true;
        return 1;
      },
      computeSqlStats: async () => ({ columns: [] })
    } as unknown as IExplorerApi & ISqlApi;
    const asked: (number | null)[] = [];
    const stats = new StatsController(
      {
        api,
        target: { connection: 'c', schema: '', object: '', sql: 'SELECT 1' },
        getTimeoutSeconds: () => 1,
        getMaxSampleRows: () => 10,
        confirmFull: async estimate => {
          asked.push(await estimate());
          return false;
        }
      },
      5
    );
    await stats.requestFull();
    expect(asked).toEqual([null]);
    expect(estimated).toBe(false);
  });
});

describe('lot 14 : authentification interactive', () => {
  const authError = () =>
    new ApiError(401, { code: 'AUTH_FAILED', message: 'refuse', detail: '' });

  it('AUTH_FAILED : ouvre la boite puis rejoue la requete', async () => {
    let first = true;
    const asked: [string, boolean][] = [];
    const { controller, calls } = setup(
      async () => {
        if (first) {
          first = false;
          throw authError();
        }
        return RESULT();
      },
      async () => true,
      async (c, w) => {
        asked.push([c, w]);
        return true;
      }
    );
    await controller.run('SELECT 1');
    expect(asked).toEqual([['prod', false]]);
    expect(calls).toHaveLength(2);
    expect(controller.status).toBe('done');
  });

  it('boite annulee : l’erreur reste affichee, un seul appel', async () => {
    const { controller, calls } = setup(
      async () => {
        throw authError();
      },
      async () => true,
      async () => false
    );
    await controller.run('SELECT 1');
    expect(calls).toHaveLength(1);
    expect(controller.status).toBe('error');
    expect(controller.error?.code).toBe('AUTH_FAILED');
  });

  it('un seul essai : un second AUTH_FAILED n’ouvre pas une nouvelle boite', async () => {
    let asked = 0;
    const { controller, calls } = setup(
      async () => {
        throw authError();
      },
      async () => true,
      async () => {
        asked += 1;
        return true;
      }
    );
    await controller.run('SELECT 1');
    expect(asked).toBe(1);
    expect(calls).toHaveLength(2);
    expect(controller.status).toBe('error');
  });

  it('session d’ecriture : la boite est demandee avec write=true', async () => {
    const asked: boolean[] = [];
    let n = 0;
    const { controller } = setup(
      async (_sql, confirm) => {
        if (!confirm) {
          throw new ApiError(409, {
            code: 'CONFIRMATION_REQUIRED',
            message: 'confirmer',
            detail: ''
          });
        }
        n += 1;
        if (n === 1) {
          throw authError();
        }
        return RESULT('write');
      },
      async () => true,
      async (_c, w) => {
        asked.push(w);
        return true;
      }
    );
    await controller.run('DELETE FROM t');
    expect(asked).toEqual([true]);
    expect(controller.status).toBe('done');
  });
});

describe('CA-L8-21 exécution en masse (E-02, D-108)', () => {
  const items = (...sqls: string[]) =>
    sqls.map((sql, i) => ({ sql, offset: i * 10 }));

  it('exécute dans l’ordre et affiche le résultat du dernier SELECT', async () => {
    const { controller, calls } = setup(async sql =>
      sql.startsWith('INSERT')
        ? RESULT('write', 0)
        : RESULT('read', sql.endsWith('2') ? 5 : 3)
    );
    const starts: number[] = [];
    await controller.runMany(
      items('SELECT 1', 'SELECT 2', 'INSERT INTO t VALUES (1)'),
      100,
      (_i, index) => starts.push(index)
    );
    expect(calls.map(c => c.sql)).toEqual([
      'SELECT 1',
      'SELECT 2',
      'INSERT INTO t VALUES (1)'
    ]);
    expect(starts).toEqual([0, 1, 2]);
    expect(controller.status).toBe('done');
    expect(controller.result?.kind).toBe('read'); // le dernier SELECT, pas l’INSERT
    expect(controller.result?.rowCount).toBe(5);
    expect(controller.lastSql).toBe('SELECT 2');
    expect(controller.batchSummary).toEqual({
      done: 3,
      total: 3,
      stoppedAt: null
    });
    expect(controller.batch).toBeNull();
  });

  it('s’arrête à la première erreur : les suivantes ne partent pas', async () => {
    const { controller, calls } = setup(async sql => {
      if (sql === 'BAD') {
        throw new ApiError(400, {
          code: 'SQL_ERROR',
          message: 'x',
          detail: ''
        });
      }
      return RESULT();
    });
    await controller.runMany(items('SELECT 1', 'BAD', 'SELECT 3'));
    expect(calls.map(c => c.sql)).toEqual(['SELECT 1', 'BAD']);
    expect(controller.status).toBe('error');
    expect(controller.batchSummary).toEqual({
      done: 1,
      total: 3,
      stoppedAt: 2
    });
  });

  it('une seule confirmation pour tout le script, demandée avant la première requête (D-110)', async () => {
    const ask = jest.fn(
      async (
        _sql: string,
        _c: string,
        _b?: { writes: number; total: number }
      ) => true
    );
    const c2 = setup(async (sql, confirm) => {
      if (!sql.startsWith('SELECT') && !confirm) {
        throw confirmationRequired();
      }
      return RESULT(sql.startsWith('SELECT') ? 'read' : 'write', 1);
    }, ask);
    await c2.controller.runMany(
      items(
        'INSERT INTO t VALUES (1)',
        'INSERT INTO t VALUES (2)',
        'DELETE FROM t WHERE x = 3',
        'SELECT * FROM t'
      )
    );
    expect(ask).toHaveBeenCalledTimes(1); // pas une par requête
    expect(ask.mock.calls[0][2]).toEqual({ writes: 3, total: 4 });
    expect(c2.calls.map(x => x.confirmWrite)).toEqual([true, true, true, true]);
    expect(c2.controller.status).toBe('done');
    expect(c2.controller.batchSummary).toEqual({
      done: 4,
      total: 4,
      stoppedAt: null
    });
  });

  it('confirmation refusée : aucune requête n’est lancée', async () => {
    const ask = jest.fn(async (_sql: string, _c: string) => false);
    const { controller, calls } = setup(async () => RESULT(), ask);
    await controller.runMany(items('SELECT 1', 'INSERT INTO t VALUES (1)'));
    expect(calls).toEqual([]);
    expect(controller.batchSummary).toEqual({
      done: 0,
      total: 2,
      stoppedAt: 0
    });
  });

  it('un script de lectures ne demande aucune confirmation', async () => {
    const ask = jest.fn(async (_sql: string, _c: string) => true);
    const { controller } = setup(async () => RESULT(), ask);
    await controller.runMany(
      items('SELECT 1', '-- note\n(SELECT 2)', 'SHOW x')
    );
    expect(ask).not.toHaveBeenCalled();
    expect(controller.status).toBe('done');
  });

  it('sans SELECT, le résultat est celui de la dernière requête', async () => {
    const { controller } = setup(async () => RESULT('write', 0));
    await controller.runMany(items('UPDATE a SET x=1', 'UPDATE b SET y=2'));
    expect(controller.result?.kind).toBe('write');
    expect(controller.lastSql).toBe('UPDATE b SET y=2');
  });
});
