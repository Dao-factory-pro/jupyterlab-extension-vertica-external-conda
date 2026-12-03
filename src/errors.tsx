import * as React from 'react';

import { IApiError } from './api';
import { labels } from './labels';

/**
 * Erreur d'une action : message, code, detail technique repliable, nouvel essai (F1). Pas de copie (D-75).
 * Remplace les blocs d'erreur sans detail ni copie.
 */
export function ErrorBlock(props: {
  error: IApiError;
  onRetry?: () => void;
  /** Boutons supplementaires (par exemple « Reconnecter »). */
  extra?: React.ReactNode;
}): JSX.Element {
  const { error, onRetry, extra } = props;
  return (
    <div className="jp-VerticaExplorer-error" role="alert">
      <span className="jp-VerticaExplorer-errorMain">
        {labels.errorPrefix} : {error.message}
        {error.code && (
          <code className="jp-VerticaExplorer-errorCode">{error.code}</code>
        )}
      </span>
      {error.detail && (
        <details className="jp-VerticaExplorer-errorDetails">
          <summary>{labels.errorDetails}</summary>
          <pre>{error.detail}</pre>
        </details>
      )}
      <span className="jp-VerticaExplorer-actions">
        {onRetry && (
          <button
            type="button"
            className="jp-mod-styled jp-VerticaExplorer-btn"
            onClick={onRetry}
          >
            {labels.retry}
          </button>
        )}
        {extra}
      </span>
    </div>
  );
}
