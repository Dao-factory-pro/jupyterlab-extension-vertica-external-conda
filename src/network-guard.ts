/**
 * Garde réseau côté navigateur (D-72) : l'extension ne parle qu'à son serveur Jupyter (même origine).
 *
 * - `isSameOrigin` sert à refuser toute requête de l'extension vers une autre origine (`requestAPI`) ;
 * - `watchExternalRequests` observe, sans rien modifier, les requêtes de données (`fetch`, XHR,
 *   `sendBeacon`) que la page envoie vers une autre origine, quelle qu'en soit la source, et les signale
 *   une fois par hôte.
 */

/** Même origine que `base` (par défaut, la page) ; une URL illisible est traitée comme extérieure. */
export function isSameOrigin(
  url: string,
  base: string = window.location.href
): boolean {
  try {
    return new URL(url, base).origin === new URL(base).origin;
  } catch {
    return false;
  }
}

export interface IExternalRequest {
  host: string;
  url: string;
  initiator: string;
}

/** Types de requêtes qui transportent des données (les images et feuilles de style ne comptent pas). */
const DATA_INITIATORS = new Set(['fetch', 'xmlhttprequest', 'beacon']);

interface IObserverLike {
  observe(options: PerformanceObserverInit): void;
  disconnect(): void;
}

export interface IWatchOptions {
  /** Origine de la page (défaut : l'origine courante). */
  base?: string;
  /** Fabrique d'observateur, remplaçable dans les tests. */
  createObserver?: (
    callback: (list: { getEntries(): PerformanceEntry[] }) => void
  ) => IObserverLike;
}

/**
 * Signale (une fois par hôte) chaque requête de données vers une autre origine.
 * Renvoie une fonction qui arrête la surveillance.
 */
export function watchExternalRequests(
  onExternal: (request: IExternalRequest) => void,
  options: IWatchOptions = {}
): () => void {
  const base = options.base ?? window.location.href;
  const seen = new Set<string>();
  const create =
    options.createObserver ??
    ((callback: (list: { getEntries(): PerformanceEntry[] }) => void) =>
      new PerformanceObserver(list => callback(list)));
  let observer: IObserverLike;
  try {
    observer = create(list => {
      for (const entry of list.getEntries()) {
        const resource = entry as PerformanceResourceTiming;
        if (
          !DATA_INITIATORS.has(resource.initiatorType) ||
          isSameOrigin(resource.name, base)
        ) {
          continue;
        }
        let host = resource.name;
        try {
          host = new URL(resource.name, base).host;
        } catch {
          // l'URL brute sert d'identifiant
        }
        if (!seen.has(host)) {
          seen.add(host);
          onExternal({
            host,
            url: resource.name,
            initiator: resource.initiatorType
          });
        }
      }
    });
    observer.observe({ type: 'resource', buffered: true });
  } catch {
    return () => undefined; // navigateur sans PerformanceObserver : pas de surveillance
  }
  return () => observer.disconnect();
}
