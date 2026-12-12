/**
 * Base des modèles observés par React (`useSyncExternalStore`) : un compteur de version et des
 * abonnés prévenus à chaque changement.
 */
export class Observable {
  version = 0;
  private _listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  protected _emit(): void {
    this.version++;
    this._listeners.forEach(l => l());
  }

  protected _clearListeners(): void {
    this._listeners.clear();
  }
}
