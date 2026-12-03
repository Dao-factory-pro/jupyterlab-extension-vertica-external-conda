import { IColumn } from '../api';
import { labels } from '../labels';

export interface IFormColumn {
  name: string;
  type: string;
  checked: boolean;
}

export interface ISelectForm {
  columns: IFormColumn[];
  /** Texte du champ de limite (valide a la soumission). */
  limit: string;
  unlimited: boolean;
}

/** Etat initial : toutes les colonnes cochees, limite par defaut, « Sans limite » decoche. */
export function initialForm(
  columns: IColumn[],
  defaultLimit: number
): ISelectForm {
  return {
    columns: columns.map(c => ({ name: c.name, type: c.type, checked: true })),
    limit: String(defaultLimit),
    unlimited: false
  };
}

/** Message d'erreur du champ de limite, ou null (entier >= 1 ; ignore si « Sans limite »). */
export function limitError(form: ISelectForm): string | null {
  if (form.unlimited) {
    return null;
  }
  return /^[1-9][0-9]*$/.test(form.limit.trim())
    ? null
    : labels.selectLimitInvalid;
}

export function selectedColumns(form: ISelectForm): string[] {
  return form.columns.filter(c => c.checked).map(c => c.name);
}

/** « Insérer » et « Copier » sont actifs si au moins une colonne est cochee et la limite valide. */
export function canSubmit(form: ISelectForm): boolean {
  return selectedColumns(form).length > 0 && limitError(form) === null;
}

/** Limite a envoyer au backend : null si « Sans limite ». */
export function limitValue(form: ISelectForm): number | null {
  return form.unlimited ? null : Number(form.limit.trim());
}

export function setAll(form: ISelectForm, checked: boolean): ISelectForm {
  return { ...form, columns: form.columns.map(c => ({ ...c, checked })) };
}

export function toggleColumn(form: ISelectForm, name: string): ISelectForm {
  return {
    ...form,
    columns: form.columns.map(c =>
      c.name === name ? { ...c, checked: !c.checked } : c
    )
  };
}
