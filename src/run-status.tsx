import * as React from 'react';

import { Elapsed } from './elapsed';
import { ErrorBlock } from './errors';
import { IApiError } from './api';
import { labels } from './labels';

/** État d'une exécution commune à l'aperçu, aux statistiques et à l'éditeur SQL : en cours, annulée, en erreur. */
export function RunStatus(props: {
  status: string;
  error: IApiError | null;
  onRetry?: () => void;
}): JSX.Element {
  return (
    <>
      {props.status === 'running' && (
        <div
          className="jp-VerticaExplorer-status"
          role="status"
          aria-live="polite"
        >
          <span className="jp-VerticaExplorer-spinner" aria-hidden="true" />
          {labels.previewRunning} <Elapsed />
        </div>
      )}
      {props.status === 'cancelled' && (
        <div className="jp-VerticaExplorer-empty" role="status">
          {labels.previewCancelled}
        </div>
      )}
      {props.status === 'error' && props.error && (
        <ErrorBlock error={props.error} onRetry={props.onRetry} />
      )}
    </>
  );
}
