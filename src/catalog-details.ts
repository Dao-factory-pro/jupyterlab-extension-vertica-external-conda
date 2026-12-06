/**
 * Menu « Etat du catalogue » (lot 19, D-88) : lignes affichees, sans dependance a JupyterLab.
 * Les effectifs (schemas, objets, colonnes) et la taille ne sont plus dans la ligne d'etat du
 * panneau : ils sont ici.
 */
import type { ICatalogStatus } from './api';

export interface IDetailsLabels {
  status: string;
  loaded: string;
  expires: string;
  schemas: string;
  objects: string;
  columns: string;
  columnsSchemas: string;
  none: string;
  size: string;
  unit: string;
  measuring: string;
}

export interface IDetailRow {
  label: string;
  value: string;
}

/** Taille en ko (1 ko = 1024 octets), au moins 1 ko pour un cache non vide. */
export function formatKo(
  bytes: number,
  format: (n: number) => string = n => n.toLocaleString()
): string {
  const ko = bytes > 0 ? Math.max(1, Math.round(bytes / 1024)) : 0;
  return format(ko);
}

/** Lignes du menu d'etat ; `statusText` est le libelle deja traduit du statut. */
export function detailRows(
  status: ICatalogStatus,
  statusText: string,
  labels: IDetailsLabels,
  options: {
    format?: (n: number) => string;
    time?: (epochSeconds: number) => string;
  } = {}
): IDetailRow[] {
  const format = options.format ?? ((n: number) => n.toLocaleString());
  const time =
    options.time ?? ((t: number) => new Date(t * 1000).toLocaleString());
  const rows: IDetailRow[] = [{ label: labels.status, value: statusText }];
  if (status.loadedAt !== null) {
    rows.push({ label: labels.loaded, value: time(status.loadedAt) });
  }
  if (status.expiresAt !== null) {
    rows.push({ label: labels.expires, value: time(status.expiresAt) });
  }
  if (status.counts) {
    rows.push(
      { label: labels.schemas, value: format(status.counts.schemas) },
      { label: labels.objects, value: format(status.counts.objects) },
      { label: labels.columns, value: format(status.counts.columns) }
    );
  }
  if (status.counts && status.columnsSchemas !== undefined) {
    rows.push({
      label: labels.columnsSchemas,
      value:
        status.columnsSchemas.length > 0
          ? status.columnsSchemas.join(', ')
          : labels.none
    });
  }
  if (status.sizeBytes !== undefined && status.sizeBytes !== null) {
    rows.push({
      label: labels.size,
      value: `${formatKo(status.sizeBytes, format)} ${labels.unit}`
    });
  } else if (status.counts) {
    rows.push({ label: labels.size, value: labels.measuring });
  }
  return rows;
}
