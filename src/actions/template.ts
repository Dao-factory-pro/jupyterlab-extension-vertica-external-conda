import { labels } from '../labels';

/** Gabarit par defaut : le SQL brut. */
export const RAW_TEMPLATE = 'raw';
const PLACEHOLDER = '{sql}';

/** Message d'erreur si le gabarit est refuse, sinon null (EXG-L5-07). */
export function validateTemplate(template: string): string | null {
  if (template === RAW_TEMPLATE || template.includes(PLACEHOLDER)) {
    return null;
  }
  return labels.templateInvalid;
}

/**
 * Applique le gabarit. `raw` renvoie le SQL tel quel ; sinon chaque `{sql}` est remplace.
 * La suite de deux caracteres antislash + n est lue comme un saut de ligne (saisie facile dans
 * l'editeur de parametres).
 */
export function applyTemplate(template: string, sql: string): string {
  if (template === RAW_TEMPLATE) {
    return sql;
  }
  return template.replace(/\\n/g, '\n').split(PLACEHOLDER).join(sql);
}
