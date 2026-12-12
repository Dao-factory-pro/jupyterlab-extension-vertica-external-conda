import { Observable } from './observable';

/** Nombre de tentatives d'annulation et délai entre deux (le serveur peut ne pas connaître encore l'exécution). */
const CANCEL_ATTEMPTS = 10;
const CANCEL_DELAY_MS = 300;

/**
 * Base des contrôleurs qui lancent une exécution asynchrone côté serveur (aperçu, statistiques, SQL) :
 * identifiant courant, numéro de séquence (ignore les réponses périmées) et annulation.
 */
export abstract class RunController extends Observable {
  abstract status: string;
  protected _currentId: string | null = null;
  protected _cancelRequested = false;
  protected _seq = 0;

  /** Demande l'annulation d'une exécution au serveur ; vrai si elle a été prise en compte. */
  protected abstract _cancelExecution(id: string): Promise<boolean>;

  /** Une annulation a un sens (par défaut : une exécution est en cours). */
  protected _canCancel(): boolean {
    return this.status === 'running';
  }

  /** Annule l'exécution en cours ; retente brièvement tant que le serveur l'ignore. */
  async cancel(): Promise<void> {
    const id = this._currentId;
    if (!this._canCancel() || id === null) {
      return;
    }
    this._cancelRequested = true;
    for (let attempt = 0; attempt < CANCEL_ATTEMPTS; attempt++) {
      let cancelled = false;
      try {
        cancelled = await this._cancelExecution(id);
      } catch {
        return;
      }
      if (cancelled || this._currentId !== id) {
        return;
      }
      await new Promise(resolve => setTimeout(resolve, CANCEL_DELAY_MS));
    }
  }

  dispose(): void {
    this._seq++;
    this._clearListeners();
  }
}
