/**
 * Executions longues en arriere-plan (lot 18, D-87).
 *
 * Le POST rend aussitot (202) ; le resultat se lit par de courtes requetes `GET /executions/<id>`.
 * Aucune connexion HTTP ne reste ouverte pendant l'execution : un proxy qui coupe les connexions
 * inactives au bout de 30 a 60 s ne gene plus. Module sans dependance a JupyterLab (testable).
 */
import type { IApiError } from './api';

/** Etat renvoye par `GET /executions/<id>`. */
export type ExecutionState<T> =
  | { status: 'running' }
  | { status: 'done'; result: T }
  | { status: 'error'; error: IApiError };

/** Attentes successives entre deux interrogations (ms), puis la derniere se repete. */
export const POLL_DELAYS_MS = [150, 300, 600, 1000, 1500];
/** Echecs reseau consecutifs toleres pendant l'interrogation avant d'abandonner. */
export const MAX_POLL_FAILURES = 5;

export interface ILongRunTransport<T> {
  /** Lance l'execution (POST avec `async: true`). */
  start(): Promise<unknown>;
  /** Lit l'etat de l'execution. */
  poll(): Promise<ExecutionState<T>>;
  /** Attend `ms` millisecondes. */
  sleep(ms: number): Promise<void>;
  /** Transforme l'erreur du serveur en exception. */
  toError(error: IApiError): Error;
  /** Vrai pour une erreur reseau (nouvel essai) et non une reponse du serveur. */
  isNetworkError(error: unknown): boolean;
}

/** Lance puis attend la fin d'une execution ; rend le resultat ou leve l'erreur du serveur. */
export async function runLong<T>(transport: ILongRunTransport<T>): Promise<T> {
  await transport.start();
  let attempt = 0;
  let failures = 0;
  for (;;) {
    await transport.sleep(
      POLL_DELAYS_MS[Math.min(attempt, POLL_DELAYS_MS.length - 1)]
    );
    attempt++;
    let state: ExecutionState<T>;
    try {
      state = await transport.poll();
      failures = 0;
    } catch (error) {
      if (transport.isNetworkError(error) && ++failures < MAX_POLL_FAILURES) {
        continue;
      }
      throw error;
    }
    if (state.status === 'done') {
      return state.result;
    }
    if (state.status === 'error') {
      throw transport.toError(state.error);
    }
  }
}
