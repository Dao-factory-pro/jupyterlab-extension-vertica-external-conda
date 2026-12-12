/** Noms de fichiers ecrits par l'extension (EXG-L9-01 a 03) : validation, extension, nom unique. */

const MAX_FILE_NAME_LENGTH = 150;

/** Message d'erreur (cle de libelle) si `name` est refuse, sinon null. */
export function fileNameError(name: string): 'empty' | 'invalid' | null {
  const trimmed = name.trim();
  if (trimmed === '') {
    return 'empty';
  }
  if (
    trimmed.length > MAX_FILE_NAME_LENGTH ||
    /[/\\]/.test(trimmed) ||
    trimmed.includes('..') ||
    trimmed.startsWith('.') ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return 'invalid';
  }
  return null;
}

/** Le nom porte-t-il l'extension `.ext` (insensible a la casse), avec un nom avant le point ? */
export function hasExtension(name: string, ext: 'sql' | 'csv'): boolean {
  const lower = name.trim().toLowerCase();
  return lower.length > ext.length + 1 && lower.endsWith(`.${ext}`);
}

/**
 * Filtre du selecteur de fichiers (`FileDialog`) : garde les dossiers (pour naviguer) et les seuls
 * fichiers de l'extension demandee (EXG-L10-06).
 */
export function extensionFilter(
  ext: 'sql' | 'csv'
): (model: { type: string; name: string }) => Record<string, never> | null {
  return model =>
    model.type === 'directory' || hasExtension(model.name, ext) ? {} : null;
}

/** Ajoute `.ext` si le nom ne le porte pas deja (insensible a la casse). */
export function withExtension(name: string, ext: 'sql' | 'csv'): string {
  const trimmed = name.trim();
  return trimmed.toLowerCase().endsWith(`.${ext}`)
    ? trimmed
    : `${trimmed}.${ext}`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** `AAAA-MM-JJ_HH-MM-SS` (heure locale) : lisible et triable par ordre alphabetique. */
export function timestamp(date: Date): string {
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_` +
    `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`
  );
}

/** Retire de `base` ce qu'un nom de fichier ne peut pas porter (`schema.objet` reste intact). */
export function safeBase(base: string): string {
  const cleaned = base
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._]+/, '')
    .slice(0, 100);
  return cleaned === '' ? 'export' : cleaned;
}

/** Nom propose : `<base>_<AAAAMMJJ-HHMMSS>.<ext>` (EXG-L9-01, EXG-L9-02). */
export function defaultFileName(
  base: string,
  ext: 'sql' | 'csv',
  date: Date = new Date()
): string {
  return `${safeBase(base)}_${timestamp(date)}.${ext}`;
}

/**
 * Premier nom libre : `nom.ext`, puis `nom-1.ext`, `nom-2.ext`... (jamais d'ecrasement, EXG-L9-03).
 * `exists` interroge le serveur.
 */
export async function uniqueName(
  name: string,
  exists: (candidate: string) => Promise<boolean>,
  maxTries = 1000
): Promise<string> {
  if (!(await exists(name))) {
    return name;
  }
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 1; i <= maxTries; i++) {
    const candidate = `${stem}-${i}${ext}`;
    if (!(await exists(candidate))) {
      return candidate;
    }
  }
  throw new Error('Aucun nom de fichier libre.');
}

/** Nom d'onglet d'un chemin de fichier : dernier element, sans l'extension `.sql` (E-03, D-107). */
export function tabNameOf(path: string): string {
  const file = path.split('/').pop() ?? '';
  return file.replace(/\.sql$/i, '');
}
