import { ServerConnection } from '@jupyterlab/services';

import { ApiError, requestAPI } from '../api';
import { isSameOrigin, watchExternalRequests } from '../network-guard';

describe('D-72 : même origine', () => {
  const base = 'http://localhost:8888/lab';
  it.each([
    ['/vertica-explorer/api/health', true],
    ['http://localhost:8888/api/x', true],
    ['https://exemple.invalid/a', false],
    ['http://localhost:9999/a', false],
    ['//exemple.invalid/a', false]
  ])('%s -> %s', (url, expected) => {
    expect(isSameOrigin(url, base)).toBe(expected);
  });

  it('une URL illisible est traitée comme extérieure', () => {
    expect(isSameOrigin('http://[::', base)).toBe(false);
  });
});

describe('D-72 : requestAPI refuse tout sauf le serveur Jupyter', () => {
  afterEach(() => jest.restoreAllMocks());

  it('une autre origine est refusée sans émettre la requête', async () => {
    const spy = jest.spyOn(ServerConnection, 'makeRequest');
    const settings = ServerConnection.makeSettings({
      baseUrl: 'https://exemple.invalid/'
    });
    await expect(requestAPI('health', {}, settings)).rejects.toMatchObject({
      status: 0,
      error: { code: 'NETWORK_BLOCKED', detail: 'exemple.invalid' }
    });
    await expect(requestAPI('health', {}, settings)).rejects.toBeInstanceOf(
      ApiError
    );
    expect(spy).not.toHaveBeenCalled();
  });

  it('le serveur Jupyter de la page passe', async () => {
    const spy = jest.spyOn(ServerConnection, 'makeRequest').mockResolvedValue({
      ok: true,
      text: async () => '{"status":"ok"}'
    } as unknown as Response);
    const settings = ServerConnection.makeSettings({
      baseUrl: `${window.location.origin}/`
    });
    await expect(requestAPI('health', {}, settings)).resolves.toEqual({
      status: 'ok'
    });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('D-72 : surveillance des requêtes de la page', () => {
  const entry = (name: string, initiatorType: string) =>
    ({ name, initiatorType }) as unknown as PerformanceEntry;

  function run(entries: PerformanceEntry[]) {
    const seen: string[] = [];
    let callback: (list: { getEntries(): PerformanceEntry[] }) => void = () =>
      undefined;
    const disconnect = jest.fn();
    const stop = watchExternalRequests(r => seen.push(r.host), {
      base: 'http://localhost:8888/lab',
      createObserver: cb => {
        callback = cb;
        return { observe: () => undefined, disconnect };
      }
    });
    callback({ getEntries: () => entries });
    return { seen, stop, disconnect };
  }

  it('signale une fois par hôte une requête de données extérieure', () => {
    const { seen } = run([
      entry('http://localhost:8888/api/contents', 'fetch'),
      entry('https://exemple.invalid/a', 'fetch'),
      entry('https://exemple.invalid/b', 'xmlhttprequest'),
      entry('https://autre.invalid/c', 'beacon')
    ]);
    expect(seen).toEqual(['exemple.invalid', 'autre.invalid']);
  });

  it('ignore les images et feuilles de style, et la même origine', () => {
    const { seen } = run([
      entry('https://cdn.exemple.invalid/logo.png', 'img'),
      entry('https://cdn.exemple.invalid/a.css', 'css'),
      entry('http://localhost:8888/static/x.js', 'script')
    ]);
    expect(seen).toEqual([]);
  });

  it('peut être arrêtée', () => {
    const { stop, disconnect } = run([]);
    stop();
    expect(disconnect).toHaveBeenCalled();
  });
});
