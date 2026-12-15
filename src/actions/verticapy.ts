/**
 * Insertion de code VerticaPy dans un notebook (lot 28) : logique pure, sans JupyterLab.
 * On lit seulement les cellules **au-dessus** (et la cellule active) pour ne pas répéter
 * l'import, le `%load_ext` ni la connexion déjà présents (EXG-L28-03).
 */

export type VerticaPyMode = 'vdf' | 'magic';

export interface IVerticaPyPlan {
  /** Cellule de préparation (import, connexion, `%load_ext`), ou null si tout est déjà là. */
  setup: string | null;
  /** Cellule de code à insérer ensuite. */
  body: string;
}

/** Alias sous lequel `verticapy` est importé dans le code lu (`vp` par défaut), ou null. */
export function verticapyAlias(code: string): string | null {
  const m =
    /^[ \t]*import[ \t]+verticapy(?:[ \t]+as[ \t]+(\w+))?[ \t]*(?:#.*)?$/m.exec(
      code
    );
  if (!m) {
    return null;
  }
  return m[1] ?? 'verticapy';
}

/** Nom de la dernière connexion ouverte par `<alias>.connect("…")` dans le code lu, ou null. */
export function lastConnection(code: string, alias: string): string | null {
  const re = new RegExp(
    `\\b${alias}\\.connect\\(\\s*(["'])((?:\\\\.|(?!\\1).)*)\\1`,
    'g'
  );
  let name: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) {
    name = m[2].replace(/\\(.)/g, '$1');
  }
  return name;
}

export function hasLoadExt(code: string): boolean {
  return /^[ \t]*%load_ext[ \t]+verticapy\.sql\b/m.test(code);
}

function pyString(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Code à insérer pour `qualified` (`schéma.table`, noms déjà quotés si besoin) sur `connection`.
 * `above` : code des cellules au-dessus de la position d'insertion, cellule active comprise.
 */
export function planVerticaPy(
  mode: VerticaPyMode,
  options: {
    connection: string;
    qualified: string;
    above: string;
    limit: number;
  }
): IVerticaPyPlan {
  const { connection, qualified, above, limit } = options;
  const existing = verticapyAlias(above);
  const alias = existing ?? 'vp';
  const lines: string[] = [];
  if (existing === null) {
    lines.push('import verticapy as vp');
  }
  if (existing === null || lastConnection(above, alias) !== connection) {
    lines.push(`${alias}.connect(${pyString(connection)})`);
  }
  if (mode === 'magic' && !hasLoadExt(above)) {
    lines.push('%load_ext verticapy.sql');
  }
  const body =
    mode === 'magic'
      ? `%%sql\nSELECT * FROM ${qualified} LIMIT ${limit};`
      : `vdf = ${alias}.vDataFrame(${pyString(qualified)})\nvdf`;
  return { setup: lines.length > 0 ? lines.join('\n') : null, body };
}
