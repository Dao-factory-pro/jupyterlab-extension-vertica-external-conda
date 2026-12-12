import type { Page, Route } from '@playwright/test';

/** API REST simulee (pas de Vertica) : schemas -> objets -> colonnes. */
export interface IMock {
  calls: string[];
  delayMs: number;
  failObjectsWith: { status: number; code: string } | null;
  /** Corps JSON recus par POST /sql/select. */
  selectBodies: Record<string, unknown>[];
  /** Corps JSON recus par POST /preview. */
  previewBodies: Record<string, unknown>[];
  /** Corps JSON recus par POST /stats. */
  statsBodies: Record<string, unknown>[];
  /** Nombre d'appels a GET /stats/estimate. */
  estimateCalls: number;
  /** Schemas renvoyes par GET /schemas : modifiable pour simuler un nouveau schema (P-02). */
  schemas: string[];
  /** Corps JSON recus par POST /sql/run et POST /sql/stats (lot 8). */
  sqlBodies: Record<string, unknown>[];
  sqlStatsBodies: Record<string, unknown>[];
  /** Lot 14 : vrai = /schemas repond AUTH_FAILED jusqu'a une authentification reussie. */
  authRequired: boolean;
  /** Corps JSON recus par POST /connections/<nom>/authenticate. */
  authBodies: Record<string, unknown>[];
  /** Mot de passe accepte par le faux serveur. */
  authAccepted: string;
  /** Chiffrement annonce par GET .../auth-info. */
  encrypted: boolean;
  /** Etat du ticket Kerberos renvoye par GET .../kerberos-ticket (lot 22). */
  ticket: {
    available: boolean;
    reason: 'no_config' | 'no_library' | null;
    state: 'ok' | 'expiring' | 'absent' | null;
    principal: string | null;
    expiresInS: number | null;
    renewalFailed: boolean;
  };
}

export async function mockApi(page: Page): Promise<IMock> {
  const mock: IMock = {
    calls: [],
    delayMs: 0,
    failObjectsWith: null,
    selectBodies: [],
    previewBodies: [],
    statsBodies: [],
    estimateCalls: 0,
    sqlBodies: [],
    sqlStatsBodies: [],
    schemas: ['public', 'ventes'],
    authRequired: false,
    authBodies: [],
    authAccepted: 'bon-mot-de-passe-fictif',
    encrypted: true,
    // Par defaut : pas de Kerberos sur le serveur, donc aucune ligne d'etat du ticket.
    ticket: {
      available: false,
      reason: 'no_config',
      state: null,
      principal: null,
      expiresInS: null,
      renewalFailed: false
    }
  };
  // Apercus lents en attente d'une annulation : identifiant d'execution -> liberation.
  const pending = new Map<string, () => void>();
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body)
    });
  await page.route('**/vertica-explorer/api/**', async route => {
    const url = new URL(route.request().url());
    const path = decodeURIComponent(
      url.pathname.split('/vertica-explorer/api/')[1]
    );
    mock.calls.push(`${route.request().method()} ${path}`);
    if (mock.delayMs) {
      await new Promise(r => setTimeout(r, mock.delayMs));
    }
    if (path === 'health') {
      return json(route, { status: 'ok', version: 'test' });
    }
    if (path === 'connections') {
      return json(route, { connections: ['dev', 'prod'] });
    }
    if (path.endsWith('/kerberos-ticket')) {
      return json(route, mock.ticket);
    }
    if (path.endsWith('/auth-info')) {
      return json(route, {
        login: 'alice',
        method: mock.ticket.available ? 'kerberos' : 'password',
        kerberos: {
          available: mock.ticket.available,
          reason: mock.ticket.reason,
          realm: null,
          ticket:
            mock.ticket.state === null ? null : mock.ticket.state !== 'absent',
          state: mock.ticket.state,
          expiresInS: mock.ticket.expiresInS,
          renewalFailed: mock.ticket.renewalFailed
        },
        encrypted: mock.encrypted
      });
    }
    if (path.endsWith('/authenticate')) {
      const body = JSON.parse(route.request().postData() ?? '{}');
      mock.authBodies.push(body);
      if (body.password !== mock.authAccepted) {
        return json(
          route,
          {
            code: 'AUTH_REFUSED',
            message: 'Mot de passe refusé par le serveur.',
            detail: ''
          },
          401
        );
      }
      mock.authRequired = false;
      return json(route, { method: 'password', connected: true });
    }
    if (mock.authRequired && path === 'schemas') {
      return json(
        route,
        {
          code: 'AUTH_FAILED',
          message: 'Authentification refusée.',
          detail: ''
        },
        401
      );
    }
    if (path.endsWith('/catalog') && route.request().method() === 'GET') {
      return json(route, {
        status: 'ready',
        loadedAt: 1_700_000_000,
        expiresAt: 1_700_086_400,
        counts: { schemas: 2, objects: 3, columns: 9 }
      });
    }
    if (path.endsWith('/catalog/refresh')) {
      return json(route, {
        status: 'loading',
        loadedAt: null,
        expiresAt: null,
        counts: null
      });
    }
    if (path.endsWith('/close')) {
      return json(route, { closed: true });
    }
    if (path === 'sql/run') {
      const body = JSON.parse(route.request().postData() ?? '{}');
      mock.sqlBodies.push(body);
      const sql = String(body.sql ?? '');
      const write = !/^\s*(select|with|explain|show)\b/i.test(sql);
      if (write && body.confirmWrite !== true) {
        return json(
          route,
          {
            code: 'CONFIRMATION_REQUIRED',
            message: 'Cette requête modifie la base : confirmation requise.',
            detail: ''
          },
          409
        );
      }
      if (/boum/i.test(sql)) {
        return json(
          route,
          {
            code: 'QUERY_FAILED',
            message: 'Syntax error at or near "boum" at character 8',
            detail: 'Severity: ERROR, Sqlstate: 42601, Position: 8'
          },
          400
        );
      }
      return json(route, {
        executionId: body.executionId,
        kind: write ? 'write' : 'read',
        columns: write
          ? [{ name: 'OUTPUT', type: 'Integer' }]
          : [
              { name: 'id', type: 'Integer' },
              { name: 'nom', type: 'Varchar' }
            ],
        rows: write
          ? [[2]]
          : [
              [1, 'Adam'],
              [2, 'Zoé'],
              [3, null]
            ],
        rowCount: write ? 1 : 3,
        limit: body.rows,
        truncated: false,
        truncatedCells: [],
        elapsedMs: 12,
        message: write ? '2 ligne(s) affectée(s).' : null
      });
    }
    if (path === 'sql/stats') {
      mock.sqlStatsBodies.push(JSON.parse(route.request().postData() ?? '{}'));
    }
    if (path === 'objects/info') {
      const object = url.searchParams.get('object') ?? '';
      return json(route, {
        kind: object.startsWith('vue') ? 'view' : 'table',
        temporary: object === 'temporaire',
        createdAt: '2026-03-04T05:06:07+00:00'
      });
    }
    if (path === 'search') {
      return json(route, {
        items: [{ schema: 'ventes', name: 'clients_vip', kind: 'table' }]
      });
    }
    if (path === 'columns/search') {
      const schema = url.searchParams.get('schema');
      const items = [
        {
          schema: 'public',
          object: 'clients',
          kind: 'table',
          column: 'nom',
          type: 'varchar(80)',
          position: 2
        }
      ].filter(i => !schema || i.schema === schema);
      return json(route, { items });
    }
    if (path === 'schemas') {
      return json(route, { schemas: mock.schemas.map(name => ({ name })) });
    }
    if (path === 'schemas/public/objects') {
      if (mock.failObjectsWith) {
        const f = mock.failObjectsWith;
        mock.failObjectsWith = null;
        return json(
          route,
          { code: f.code, message: 'Échec simulé', detail: '' },
          f.status
        );
      }
      return json(route, {
        items: [
          { name: 'clients', kind: 'table', comment: null },
          { name: 'large', kind: 'table', comment: null },
          { name: 'vide', kind: 'table', comment: null },
          { name: 'erreur', kind: 'table', comment: null },
          { name: 'lente', kind: 'table', comment: null },
          { name: 'vue_clients', kind: 'view', comment: null }
        ],
        offset: 0,
        limit: 200,
        hasMore: false
      });
    }
    if (path === 'schemas/ventes/objects') {
      return json(route, { items: [], offset: 0, limit: 200, hasMore: false });
    }
    if (path === 'schemas/public/objects/clients/columns') {
      return json(route, {
        columns: [
          { name: 'id', type: 'int', nullable: false, position: 1 },
          { name: 'nom', type: 'varchar(80)', nullable: true, position: 2 }
        ]
      });
    }
    if (path === 'schemas/public/objects/commandes/columns') {
      return json(route, {
        columns: [
          { name: 'id', type: 'integer', nullable: false, position: 1 },
          { name: 'client_id', type: 'integer', nullable: false, position: 2 },
          {
            name: 'montant',
            type: 'numeric(12,2)',
            nullable: true,
            position: 3
          },
          { name: 'created_at', type: 'timestamp', nullable: true, position: 4 }
        ]
      });
    }
    if (path === 'schemas/public/objects/large/columns') {
      return json(route, {
        columns: Array.from({ length: 250 }, (_, i) => ({
          name: `col_${String(i).padStart(3, '0')}`,
          type: 'int',
          nullable: true,
          position: i + 1
        }))
      });
    }
    if (path.startsWith('executions/') && path.endsWith('/cancel')) {
      const id = path.split('/')[1];
      const release = pending.get(id);
      if (!release) {
        return json(
          route,
          { code: 'OBJECT_NOT_FOUND', message: 'inconnue', detail: '' },
          404
        );
      }
      release();
      return json(route, { cancelled: true });
    }
    if (path === 'stats/estimate') {
      mock.estimateCalls++;
      return json(route, { estimatedRows: 1234567 });
    }
    if (path === 'stats' || path === 'sql/stats') {
      const body = JSON.parse(route.request().postData() ?? '{}');
      mock.statsBodies.push(body);
      if (body.mode === 'full' && body.confirm !== true) {
        return json(
          route,
          {
            code: 'INVALID_REQUEST',
            message: 'Confirmation requise',
            detail: ''
          },
          400
        );
      }
      if (body.object === 'erreur') {
        return json(
          route,
          { code: 'TIMEOUT', message: 'Délai simulé dépassé', detail: '' },
          408
        );
      }
      if (body.object === 'lente') {
        await new Promise<void>(resolve => {
          pending.set(body.executionId, resolve);
          setTimeout(resolve, 20000);
        });
        pending.delete(body.executionId);
        return json(
          route,
          { code: 'CANCELLED', message: 'Exécution annulée.', detail: '' },
          499
        );
      }
      const full = body.mode === 'full';
      return json(route, {
        executionId: body.executionId,
        mode: body.mode,
        method: full ? 'full' : 'limit',
        sampleRows: full ? 1234567 : body.sampleRows,
        requestedSampleRows: full ? null : body.sampleRows,
        exact: full,
        queries: 1,
        elapsedMs: 830,
        columns: [
          {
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
            stddev: '12.3'
          },
          {
            name: 'nom',
            type: 'varchar(80)',
            family: 'text',
            nonNull: 100000,
            nulls: 0,
            nullRate: 0,
            distinct: 5000,
            min: 'Adam',
            max: 'Zoé',
            minLength: 2,
            maxLength: 40
          },
          {
            name: 'photo',
            type: 'varbinary(100)',
            family: 'other',
            nonNull: 10,
            nulls: 99990,
            nullRate: 0.9999,
            distinct: null
          },
          {
            name: 'ref',
            type: 'int',
            family: 'numeric',
            nonNull: 100000,
            nulls: 0,
            nullRate: 0,
            distinct: 100000,
            min: '1',
            max: '100000',
            avg: '50000.5',
            stddev: '28867.5'
          }
        ]
      });
    }
    if (path === 'preview') {
      const body = JSON.parse(route.request().postData() ?? '{}');
      mock.previewBodies.push(body);
      if (body.rows > 1000) {
        return json(
          route,
          { code: 'LIMIT_EXCEEDED', message: 'Aperçu limité', detail: '' },
          400
        );
      }
      if (body.object === 'erreur') {
        return json(
          route,
          { code: 'CONNECTION_FAILED', message: 'Échec simulé', detail: '' },
          502
        );
      }
      if (body.object === 'lente') {
        await new Promise<void>(resolve => {
          pending.set(body.executionId, resolve);
          setTimeout(resolve, 20000);
        });
        pending.delete(body.executionId);
        return json(
          route,
          { code: 'CANCELLED', message: 'Exécution annulée.', detail: '' },
          499
        );
      }
      const base = {
        executionId: body.executionId,
        limit: body.rows,
        elapsedMs: 142
      };
      if (body.object === 'vide') {
        return json(route, {
          ...base,
          columns: [{ name: 'id', type: 'int' }],
          rows: [],
          rowCount: 0,
          truncatedCells: []
        });
      }
      if (body.object === 'large') {
        const columns = Array.from({ length: 200 }, (_, j) => ({
          name: `c${j}`,
          type: 'int'
        }));
        const rows = Array.from({ length: body.rows }, (_, r) =>
          Array.from({ length: 200 }, (_, j) => r * 1000 + j)
        );
        return json(route, {
          ...base,
          columns,
          rows,
          rowCount: rows.length,
          truncatedCells: []
        });
      }
      // Table de 250 lignes : les paquets suivants (offset) en renvoient de moins en moins.
      const offset = body.offset ?? 0;
      const count = Math.max(0, Math.min(body.rows, 250 - offset));
      const rows = Array.from({ length: count }, (_, k) => {
        const i = offset + k;
        return [
          i + 1,
          i === 0 ? null : i === 1 ? 'NULL' : `Nom ${i}`,
          i === 2 ? 'x'.repeat(1000) : 'court'
        ];
      });
      return json(route, {
        ...base,
        columns: [
          { name: 'id', type: 'int' },
          { name: 'nom', type: 'varchar(80)' },
          { name: 'commentaire', type: 'long varchar(5000)' }
        ],
        rows,
        rowCount: rows.length,
        offset,
        truncatedCells: offset === 0 && rows.length > 2 ? [[2, 2]] : []
      });
    }
    if (path === 'sql/select') {
      const body = JSON.parse(route.request().postData() ?? '{}');
      mock.selectBodies.push(body);
      const all: Record<string, string[]> = {
        clients: ['id', 'nom'],
        large: Array.from(
          { length: 250 },
          (_, i) => `col_${String(i).padStart(3, '0')}`
        )
      };
      const known = all[body.object] ?? [];
      const wanted: string[] = body.columns.length ? body.columns : known;
      const names = known.filter(c => wanted.includes(c));
      const lines = [
        'SELECT',
        ...names.map((c, i) => `    "${c}"${i < names.length - 1 ? ',' : ''}`),
        `FROM "${body.schema}"."${body.object}"`
      ];
      if (body.limit !== null) {
        lines.push(`LIMIT ${body.limit}`);
      }
      return json(route, { sql: lines.join('\n') });
    }
    return json(
      route,
      { code: 'OBJECT_NOT_FOUND', message: path, detail: '' },
      404
    );
  });
  return mock;
}
