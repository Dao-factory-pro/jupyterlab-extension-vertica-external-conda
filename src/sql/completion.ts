import { IExplorerApi, toApiError } from '../api';
import { catalogGeneration } from '../catalog-generation';
import { labels } from '../labels';
import { quoteIdent, quoteIfNeeded } from '../quoting';
import { IColumnInfo, joinPairs, makeAlias } from './join-suggest';

/** Logique d'auto-completion SQL, independante de CodeMirror et donc testable (EXG-L8-12). */

export type CompletionKind =
  | 'keyword'
  | 'function'
  | 'schema'
  | 'table'
  | 'view'
  | 'column'
  | 'snippet'
  | 'join';

interface ISqlCompletion {
  label: string;
  /** Texte insere (identifiant quote si necessaire). */
  apply: string;
  kind: CompletionKind;
  detail?: string;
  /** Nom seul de la table, pour classer d'abord ceux qui commencent par la saisie (lot 27). */
  matchName?: string;
  /** 0 : schema deja utilise dans la requete, 1 : schema par defaut, 2 : autre (lot 27). */
  schemaRank?: number;
  /** Debut du remplacement propre a cette entree (sinon celui du resultat), par exemple `schema.table` (lot 13). */
  from?: number;
}

export interface ICompletionResult {
  /** Debut du mot a remplacer (apres le dernier point). */
  from: number;
  items: ISqlCompletion[];
  /** Explication affichee quand rien n'est proposé à cause d'une erreur (P-20). */
  notice?: string;
}

/** Erreurs rencontrees pendant un calcul : la premiere est affichee si la liste est vide. */
interface ICompletionNotes {
  unavailable?: string;
}

/** Acces aux noms de la base ; chaque methode peut echouer sans consequence. */
export interface ICompletionData {
  schemas(): Promise<string[]>;
  objects(
    schema: string,
    prefix: string
  ): Promise<{ name: string; kind: 'table' | 'view' }[]>;
  columns(
    schema: string,
    table: string
  ): Promise<{ name: string; type: string }[]>;
  /** Tables et vues de tous les schemas dont le nom contient `prefix` (recherche globale) ; facultatif (lot 13). */
  search?(
    prefix: string
  ): Promise<{ schema: string; name: string; kind: 'table' | 'view' }[]>;
}

/** Table ou vue trouvee, avec le schema ou l'auto-completion l'a trouvee. */
interface IFoundTable {
  schema: string;
  name: string;
  kind: 'table' | 'view';
}

export const MAX_COMPLETIONS = 100;
const MAX_QUERY_TABLES = 5;

const SQL_KEYWORDS = (
  'SELECT FROM WHERE GROUP BY HAVING ORDER LIMIT OFFSET DISTINCT ALL AS ON USING JOIN INNER LEFT RIGHT FULL OUTER ' +
  'CROSS NATURAL UNION INTERSECT EXCEPT MINUS WITH RECURSIVE AND OR NOT IN EXISTS BETWEEN LIKE ILIKE IS NULL TRUE ' +
  'FALSE CASE WHEN THEN ELSE END ASC DESC NULLS FIRST LAST OVER PARTITION ROWS RANGE UNBOUNDED PRECEDING FOLLOWING ' +
  'CURRENT ROW INSERT INTO VALUES UPDATE SET DELETE MERGE CREATE TABLE VIEW TEMPORARY TEMP GLOBAL LOCAL DROP ALTER ' +
  'TRUNCATE ADD COLUMN PRIMARY KEY FOREIGN REFERENCES DEFAULT CONSTRAINT INDEX SCHEMA IF COMMENT ON COMMIT PRESERVE ' +
  'EXPLAIN SHOW COPY GRANT REVOKE TO WITHIN INTERVAL TIMESTAMP DATE TIME VARCHAR INTEGER NUMERIC BOOLEAN FLOAT'
).split(' ');

const SQL_FUNCTIONS = (
  'COUNT SUM AVG MIN MAX STDDEV VARIANCE MEDIAN COALESCE NULLIF NVL NVL2 DECODE CAST TO_CHAR TO_DATE TO_TIMESTAMP ' +
  'TO_NUMBER DATE_TRUNC DATEDIFF DATEADD TIMESTAMPADD TIMESTAMPDIFF NOW SYSDATE CURRENT_DATE CURRENT_TIMESTAMP ' +
  'EXTRACT SUBSTR SUBSTRING LENGTH UPPER LOWER INITCAP TRIM LTRIM RTRIM REPLACE SPLIT_PART REGEXP_LIKE ' +
  'REGEXP_SUBSTR REGEXP_REPLACE CONCAT LPAD RPAD POSITION ROUND TRUNC FLOOR CEIL ABS MOD POWER SQRT LN LOG EXP ' +
  'GREATEST LEAST ROW_NUMBER RANK DENSE_RANK NTILE LAG LEAD FIRST_VALUE LAST_VALUE PERCENTILE_CONT ' +
  'APPROXIMATE_COUNT_DISTINCT ARRAY_AGG LISTAGG'
).split(' ');

/** Mots qui ne peuvent pas etre un alias de table apres FROM / JOIN. */
const NOT_ALIAS = new Set(
  (
    'WHERE ON JOIN INNER LEFT RIGHT FULL OUTER CROSS NATURAL GROUP ORDER LIMIT OFFSET HAVING UNION INTERSECT EXCEPT ' +
    'MINUS USING SET WINDOW FETCH TABLESAMPLE FOR'
  ).split(' ')
);

export interface ITableRef {
  schema?: string;
  table: string;
  alias?: string;
}

export function unquote(part: string): string {
  if (part.startsWith('"')) {
    const body =
      part.endsWith('"') && part.length > 1 ? part.slice(1, -1) : part.slice(1);
    return body.replace(/""/g, '"');
  }
  return part;
}

/** Vrai si `pos` est dans une chaine `'…'`, un `$$…$$` ou un commentaire. */
export function inLiteralOrComment(text: string, pos: number): boolean {
  let i = 0;
  while (i < pos) {
    const c = text[i];
    if (c === "'") {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "'") {
          if (text[j + 1] === "'") {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      if (pos <= j) {
        return true;
      }
      i = j + 1;
    } else if (c === '"') {
      const j = text.indexOf('"', i + 1);
      if (j < 0 || pos <= j) {
        return false; // identifiant quote : la completion y reste possible
      }
      i = j + 1;
    } else if (c === '-' && text[i + 1] === '-') {
      const j = text.indexOf('\n', i);
      if (j < 0 || pos <= j) {
        return true;
      }
      i = j + 1;
    } else if (c === '/' && text[i + 1] === '*') {
      const j = text.indexOf('*/', i + 2);
      if (j < 0 || pos < j + 2) {
        return true;
      }
      i = j + 2;
    } else {
      i++;
    }
  }
  return false;
}

/**
 * Chaine d'identifiants qui se termine au curseur (`a."B c".d`), lue en tenant compte des guillemets :
 * un guillemet fermant n'est jamais pris pour un guillemet ouvrant (D-89). Une lecture « depuis la
 * fin » par expression reguliere confondait `"Schema" ` suivi d'un espace avec une saisie commencee.
 */
export function chainBefore(before: string): string {
  // Appariement des guillemets, de gauche a droite : `""` dans un identifiant est un guillemet echappe.
  const opened = new Map<number, number>(); // guillemet fermant -> guillemet ouvrant
  let open = -1;
  for (let i = 0; i < before.length; i++) {
    if (before[i] !== '"') {
      continue;
    }
    if (open < 0) {
      open = i;
    } else if (before[i + 1] === '"') {
      i++;
    } else {
      opened.set(i, open);
      open = -1;
    }
  }
  const IDENT_CHAR = /[A-Za-z_0-9$]/;
  let start = before.length;
  if (open >= 0) {
    start = open; // identifiant entre guillemets en cours de saisie
  } else if (opened.has(before.length - 1)) {
    start = opened.get(before.length - 1) as number; // guillemet fermant juste avant le curseur
  } else {
    while (start > 0 && IDENT_CHAR.test(before[start - 1])) {
      start--;
    }
  }
  // Parties precedentes : `<partie>.` collees les unes aux autres.
  while (start > 0 && before[start - 1] === '.') {
    const end = start - 1;
    let from = end;
    if (end > 0 && opened.has(end - 1)) {
      from = opened.get(end - 1) as number;
    } else {
      while (from > 0 && IDENT_CHAR.test(before[from - 1])) {
        from--;
      }
      if (from === end || /^[0-9]/.test(before.slice(from, end))) {
        break;
      }
    }
    start = from;
  }
  return before.slice(start);
}

/** Decoupe `a."b.c".d` en parties, sans retirer les guillemets. */
export function splitChain(chain: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quoted = false;
  for (const ch of chain) {
    if (ch === '"') {
      quoted = !quoted;
      current += ch;
    } else if (ch === '.' && !quoted) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

/** Remplace chaines et commentaires par des espaces (les identifiants entre guillemets restent). */
function maskText(text: string): string {
  const out = text.split('');
  const blank = (a: number, b: number): void => {
    for (let k = a; k < Math.min(b, text.length); k++) {
      if (out[k] !== '\n') {
        out[k] = ' ';
      }
    }
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "'") {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "'") {
          if (text[j + 1] === "'") {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      blank(i, j + 1);
      i = j + 1;
    } else if (c === '"') {
      const j = text.indexOf('"', i + 1);
      i = j < 0 ? text.length : j + 1;
    } else if (c === '-' && text[i + 1] === '-') {
      const j = text.indexOf('\n', i);
      blank(i, j < 0 ? text.length : j);
      i = j < 0 ? text.length : j;
    } else if (c === '/' && text[i + 1] === '*') {
      const j = text.indexOf('*/', i + 2);
      blank(i, j < 0 ? text.length : j + 2);
      i = j < 0 ? text.length : j + 2;
    } else {
      i++;
    }
  }
  return out.join('');
}

const IDENT = '(?:"(?:[^"]|"")+"|[A-Za-z_][A-Za-z0-9_$]*)';
const REF = new RegExp(
  `(${IDENT})(?:\\s*\\.\\s*(${IDENT}))?(?:\\s+(?:AS\\s+)?(${IDENT}))?`,
  'iy'
);

function makeRef(first: string, second?: string, alias?: string): ITableRef {
  const ref: ITableRef = second
    ? { schema: unquote(first), table: unquote(second) }
    : { table: unquote(first) };
  if (alias && !NOT_ALIAS.has(alias.toUpperCase())) {
    ref.alias = unquote(alias);
  }
  return ref;
}

/** Tables des clauses FROM et JOIN du texte, avec leurs alias (EXG-L8-12). */
export function parseTables(text: string): ITableRef[] {
  const masked = maskText(text);
  const refs: ITableRef[] = [];
  const from = /\b(?:from|join)\s+/gi;
  let m: RegExpExecArray | null;
  while ((m = from.exec(masked))) {
    let at = m.index + m[0].length;
    for (;;) {
      REF.lastIndex = at;
      const r = REF.exec(masked);
      if (!r || /^\s*\(/.test(masked.slice(at, at + 2))) {
        break;
      }
      refs.push(makeRef(r[1], r[2], r[3]));
      at = REF.lastIndex;
      const comma = /^\s*,\s*/.exec(masked.slice(at));
      if (!comma) {
        break;
      }
      at += comma[0].length;
    }
  }
  return refs;
}

function rank(items: ISqlCompletion[], prefix: string): ISqlCompletion[] {
  const p = prefix.toLowerCase();
  const kept = items.filter(i => i.label.toLowerCase().includes(p));
  const starts = (i: ISqlCompletion) =>
    (i.matchName ?? i.label).toLowerCase().startsWith(p);
  const order: Record<CompletionKind, number> = {
    join: -1,
    column: 0,
    table: 1,
    view: 1,
    snippet: 1.5,
    schema: 2,
    function: 3,
    keyword: 4
  };
  kept.sort(
    (a, b) =>
      Number(starts(b)) - Number(starts(a)) ||
      order[a.kind] - order[b.kind] ||
      (a.schemaRank ?? 0) - (b.schemaRank ?? 0) ||
      a.label.localeCompare(b.label)
  );
  const seen = new Set<string>();
  return kept
    .filter(i => {
      const key = `${i.kind}|${i.label}|${i.apply}`;
      return seen.has(key) ? false : (seen.add(key), true);
    })
    .slice(0, MAX_COMPLETIONS);
}

async function safe<T>(
  call: () => Promise<T>,
  fallback: T,
  notes?: ICompletionNotes
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    // jamais d'erreur bloquante (CA-L8-14) ; mais la cause est gardée pour l'utilisateur (P-20)
    if (notes && notes.unavailable === undefined) {
      notes.unavailable = toApiError(error).message;
    }
    return fallback;
  }
}

export interface ICompletionOptions {
  /** Schema suppose pour une table sans schema (defaut `public`). */
  defaultSchema?: string;
  /** Schemas proposes (lot 27) : tous si absent ; sinon seulement ceux-ci (epingles ou un seul). */
  scope?: string[] | null;
  /** Demande explicite (Ctrl+Espace) : propose aussi sans debut de mot. */
  explicit?: boolean;
}

/** Nombre maximal de requetes completes proposees (EXG-L13-03) et de conditions de jointure (EXG-L13-05). */
const MAX_SELECT_ALL = 20;
const MAX_JOIN_ITEMS = 5;

const RESERVED = new Set([...SQL_KEYWORDS, ...NOT_ALIAS]);

/**
 * Debut et fin (exclue) de la requete qui contient `pos`, d'apres les `;` hors chaines et
 * commentaires (le masquage garde les positions).
 */
export function statementBounds(
  text: string,
  pos: number
): { start: number; end: number } {
  const masked = maskText(text);
  const start = masked.lastIndexOf(';', Math.max(0, pos - 1)) + 1;
  const next = masked.indexOf(';', pos);
  return { start, end: next < 0 ? text.length : next };
}

/** Position de la requete courante : le texte avant le curseur ne contient que l'identifiant saisi (EXG-L13-01). */
function atQueryStart(text: string, pos: number, chain: string): boolean {
  const masked = maskText(text);
  const before = masked.slice(0, pos - chain.length);
  const afterSemicolon = before.slice(before.lastIndexOf(';') + 1);
  if (afterSemicolon.trim() !== '') {
    return false;
  }
  const rest = masked.slice(pos);
  const end = rest.indexOf(';');
  return (end < 0 ? rest : rest.slice(0, end)).trim() === '';
}

/**
 * Colonnes d'une table ecrite dans la requete (D-89). Vertica ne distingue pas les majuscules des
 * minuscules et une table sans schema peut etre dans n'importe quel schema : on cherche donc
 * (1) dans le schema indique, sinon le schema par defaut, sans tenir compte de la casse ;
 * (2) pour une table sans schema, dans les autres schemas (recherche globale). Le message d'erreur
 * n'est garde que si rien n'est trouve.
 */
async function loadColumns(
  ref: { schema?: string; table: string },
  data: ICompletionData,
  defaultSchema: string,
  notes: ICompletionNotes,
  /** Recoit le schema ou la table a ete trouvee (pour ecrire `schema.table.colonne`). */
  resolved?: { schema?: string }
): Promise<IColumnInfo[]> {
  const silent: ICompletionNotes = {};
  const schemas = await safe(() => data.schemas(), [] as string[], silent);
  const canonical = (name: string): string =>
    schemas.find(s => s.toLowerCase() === name.toLowerCase()) ?? name;
  const tryIn = async (schema: string): Promise<IColumnInfo[] | null> => {
    if (resolved) {
      resolved.schema = schema;
    }
    try {
      return await data.columns(schema, ref.table);
    } catch {
      // meme nom a la casse pres ?
    }
    const rows = await safe(
      () => data.objects(schema, ref.table),
      [] as { name: string; kind: 'table' | 'view' }[],
      silent
    );
    const same = rows.find(
      r => r.name.toLowerCase() === ref.table.toLowerCase()
    );
    if (!same) {
      return null;
    }
    try {
      return await data.columns(schema, same.name);
    } catch {
      return null;
    }
  };
  const first = canonical(ref.schema ?? defaultSchema);
  const found = await tryIn(first);
  if (found) {
    return found;
  }
  if (ref.schema === undefined && data.search) {
    const matches = (
      await safe(
        () =>
          (data.search as NonNullable<ICompletionData['search']>)(ref.table),
        [] as IFoundTable[],
        silent
      )
    ).filter(
      m =>
        m.name.toLowerCase() === ref.table.toLowerCase() &&
        m.schema.toLowerCase() !== first.toLowerCase()
    );
    for (const m of matches) {
      try {
        const found = await data.columns(m.schema, m.name);
        if (resolved) {
          resolved.schema = m.schema;
        }
        return found;
      } catch {
        // on essaie la suivante
      }
    }
  }
  // Rien trouve : on garde la cause (par exemple catalogue en cours de chargement).
  return safe(() => data.columns(first, ref.table), [] as IColumnInfo[], notes);
}

interface IJoinContext {
  /** Table qui vient d'etre jointe (derniere reference du texte). */
  table: ITableRef;
  /** `none` : pas d'alias saisi ; `on` : le curseur suit deja le mot ON. */
  state: 'noAlias' | 'alias' | 'afterOn';
}

const JOIN_TAIL = new RegExp(
  `\\bjoin\\s+(${IDENT})(?:\\s*\\.\\s*(${IDENT}))?(?:\\s+(?:AS\\s+)?(${IDENT}))?\\s+(ON\\s+)?$`,
  'i'
);

/** Reconnait `JOIN table[ alias] ` ou `JOIN table[ alias] ON ` juste avant le curseur (EXG-L13-05). */
function joinContext(maskedBefore: string): IJoinContext | null {
  const m = JOIN_TAIL.exec(maskedBefore);
  if (!m) {
    return null;
  }
  let alias: string | undefined = m[3];
  let afterOn = Boolean(m[4]);
  if (alias && NOT_ALIAS.has(alias.toUpperCase())) {
    if (alias.toUpperCase() === 'ON' && !afterOn) {
      alias = undefined;
      afterOn = true;
    } else {
      return null;
    }
  }
  const table = makeRef(m[1], m[2], alias);
  return {
    table,
    state: afterOn ? 'afterOn' : table.alias ? 'alias' : 'noAlias'
  };
}

/**
 * Tables et vues dont le nom commence par `prefix` : celles du schema par defaut, puis celles des autres
 * schemas (recherche globale), chacune avec le schema ou elle a ete trouvee (EXG-L13-02 et 15).
 */
async function findTables(
  data: ICompletionData,
  defaultSchema: string,
  prefix: string,
  notes: ICompletionNotes,
  scope: string[] | null = null,
  used: string[] = []
): Promise<IFoundTable[]> {
  const wanted = prefix.toLowerCase();
  const allowed = (schema: string): boolean =>
    scope === null || scope.some(x => x.toLowerCase() === schema.toLowerCase());
  const usedLower = used.map(u => u.toLowerCase());
  const schemaRank = (schema: string): number =>
    usedLower.includes(schema.toLowerCase())
      ? 0
      : schema === defaultSchema
        ? 1
        : 2;
  const own = (
    await safe(() => data.objects(defaultSchema, prefix), [], notes)
  ).map(r => ({ schema: defaultSchema, name: r.name, kind: r.kind }));
  const others = data.search
    ? await safe(
        () => (data.search as NonNullable<ICompletionData['search']>)(prefix),
        [],
        notes
      )
    : [];
  const seen = new Set<string>();
  const out: IFoundTable[] = [];
  for (const r of [...own, ...others.filter(o => o.schema !== defaultSchema)]) {
    const key = `${r.schema}\u0000${r.name}`;
    if (
      r.name.toLowerCase().includes(wanted) &&
      allowed(r.schema) &&
      !seen.has(key)
    ) {
      seen.add(key);
      out.push(r);
    }
  }
  // Schemas deja utilises dans la requete d'abord, puis le schema par defaut (lot 27, D-122).
  return out
    .map((r, i) => ({ r, i }))
    .sort(
      (a, b) => schemaRank(a.r.schema) - schemaRank(b.r.schema) || a.i - b.i
    )
    .map(x => x.r);
}

/** `SELECT * FROM schema.table` pour chaque table ou vue, sans LIMIT (EXG-L13-01 a 03). */
function selectAllItems(
  rows: IFoundTable[],
  from: number,
  aliasOf: (table: string) => string
): ISqlCompletion[] {
  return rows.slice(0, MAX_SELECT_ALL).map(r => ({
    label: `SELECT * FROM ${quoteIfNeeded(r.schema)}.${quoteIfNeeded(r.name)} ${aliasOf(r.name)}`,
    apply: `SELECT * FROM ${quoteIfNeeded(r.schema)}.${quoteIfNeeded(r.name)} ${aliasOf(r.name)}`,
    kind: 'snippet' as const,
    detail: labels.completionSelectAll,
    from
  }));
}

function sameRef(a: ITableRef, b: ITableRef): boolean {
  return (
    a.table.toLowerCase() === b.table.toLowerCase() &&
    (a.alias ?? '').toLowerCase() === (b.alias ?? '').toLowerCase()
  );
}

/** Conditions de jointure proposees pour la table qui vient d'etre jointe (EXG-L13-05 a 09, 13). */
async function joinItems(
  join: IJoinContext,
  refs: ITableRef[],
  data: ICompletionData,
  defaultSchema: string,
  notes: ICompletionNotes
): Promise<ISqlCompletion[]> {
  let index = -1;
  refs.forEach((r, i) => {
    if (sameRef(r, join.table)) {
      index = i;
    }
  });
  if (index <= 0) {
    return [];
  }
  const target = refs[index];
  const targetColumns = await loadColumns(target, data, defaultSchema, notes);
  if (targetColumns.length === 0) {
    return [];
  }
  const taken = new Set(refs.map(r => (r.alias ?? r.table).toLowerCase()));
  const unaliased = refs
    .filter(r => r !== target && !r.alias)
    .map(r => r.table);
  const alias =
    join.state === 'noAlias'
      ? makeAlias(target.table, taken, unaliased, RESERVED)
      : undefined;
  const targetName = target.alias ?? alias ?? target.table;
  const others = refs.slice(0, index).slice(-(MAX_QUERY_TABLES - 1));
  const found: { score: number; condition: string; detail: string }[] = [];
  for (const other of others) {
    const otherName = other.alias ?? other.table;
    if (otherName.toLowerCase() === targetName.toLowerCase()) {
      continue; // ambigu : meme nom sans alias
    }
    const columns = await loadColumns(other, data, defaultSchema, notes);
    for (const p of joinPairs(
      other.table,
      columns,
      target.table,
      targetColumns
    )) {
      const reason =
        p.reason === 'key'
          ? `${p.left.name} \u2194 ${p.right.name}`
          : p.reason === 'same'
            ? labels.completionJoinSame
            : p.reason === 'plural'
              ? labels.completionJoinPlural
              : labels.completionJoinCheck;
      found.push({
        score: p.score,
        condition: `${quoteIfNeeded(otherName)}.${quoteIfNeeded(p.left.name)} = ${quoteIfNeeded(targetName)}.${quoteIfNeeded(p.right.name)}`,
        detail:
          `${reason} \u00b7 ${p.left.type} / ${p.right.type}` +
          (others.length > 1 ? ` \u00b7 ${otherName}` : '')
      });
    }
  }
  found.sort((a, b) => b.score - a.score);
  return found.slice(0, MAX_JOIN_ITEMS).map(f => {
    const apply =
      join.state === 'noAlias'
        ? `${quoteIfNeeded(alias as string)} ON ${f.condition}`
        : join.state === 'alias'
          ? `ON ${f.condition}`
          : f.condition;
    return { label: apply, apply, kind: 'join' as const, detail: f.detail };
  });
}

/** Propositions a la position `pos` de `text` (EXG-L8-12). */
/**
 * Suggestions au curseur. Si rien n'est proposé à cause d'une erreur (catalogue en cours de
 * chargement, serveur injoignable…), l'explication est renvoyée dans `notice` (P-20).
 */
export async function computeCompletions(
  text: string,
  pos: number,
  data: ICompletionData,
  options: ICompletionOptions = {}
): Promise<ICompletionResult> {
  const notes: ICompletionNotes = {};
  const result = await computeInner(text, pos, data, options, notes);
  if (result.items.length === 0 && notes.unavailable !== undefined) {
    return {
      ...result,
      notice: `${labels.completionUnavailable} : ${notes.unavailable}`
    };
  }
  return result;
}

async function computeInner(
  text: string,
  pos: number,
  data: ICompletionData,
  options: ICompletionOptions,
  notes: ICompletionNotes
): Promise<ICompletionResult> {
  const none = { from: pos, items: [] };
  if (inLiteralOrComment(text, pos)) {
    return none;
  }
  const before = text.slice(0, pos);
  const chain = chainBefore(before);
  const parts = splitChain(chain);
  const last = parts[parts.length - 1];
  const prefix = unquote(last);
  const quoted = last.startsWith('"');
  const qualifiers = parts.slice(0, -1).map(unquote);
  const from = pos - last.length;
  const defaultSchema = options.defaultSchema || 'public';
  const name = (n: string): string =>
    quoted ? quoteIdent(n) : quoteIfNeeded(n);
  const tableItems = (
    rows: { name: string; kind: 'table' | 'view' }[]
  ): ISqlCompletion[] =>
    rows.map(r => ({
      label: r.name,
      apply: name(r.name),
      kind: r.kind,
      detail: r.kind === 'view' ? labels.completionView : labels.completionTable
    }));
  /** Table ajoutee a la requete : le schema est toujours ecrit devant (`public.clients`). */
  const scope = options.scope ?? null;
  const usedSchemas: string[] = [];
  for (const ref of parseTables(text)) {
    if (ref.schema) {
      usedSchemas.push(ref.schema);
    }
  }
  const qualifiedTableItems = (rows: IFoundTable[]): ISqlCompletion[] =>
    rows.map(r => ({
      // Hors schema par defaut, le schema fait partie du libelle : deux tables de meme nom restent distinctes.
      label: r.schema === defaultSchema ? r.name : `${r.schema}.${r.name}`,
      apply: `${quoteIfNeeded(r.schema)}.${name(r.name)} ${aliasOf(r.name)}`,
      kind: r.kind,
      detail: `${r.kind === 'view' ? labels.completionView : labels.completionTable} \u00b7 ${r.schema}`,
      matchName: r.name,
      schemaRank: usedSchemas.some(
        u => u.toLowerCase() === r.schema.toLowerCase()
      )
        ? 0
        : r.schema === defaultSchema
          ? 1
          : 2
    }));
  const columnItems = (
    rows: { name: string; type: string }[],
    owner: string
  ): ISqlCompletion[] =>
    rows.map(r => ({
      label: r.name,
      apply: name(r.name),
      kind: 'column' as const,
      detail: `${r.type} · ${owner}`
    }));

  if (qualifiers.length > 2) {
    return none;
  }
  if (qualifiers.length === 2) {
    const [schema, table] = qualifiers;
    const cols = await loadColumns(
      { schema, table },
      data,
      defaultSchema,
      notes
    );
    return { from, items: rank(columnItems(cols, table), prefix) };
  }
  // Le mot en cours de saisie ne compte pas comme une table de la requete.
  // Tables de la requête courante seulement : celles des requêtes précédentes ne comptent pas (P-13).
  const bounds = statementBounds(text, pos);
  const refs = parseTables(
    text.slice(bounds.start, pos - chain.length) +
      ' ' +
      text.slice(pos, bounds.end)
  );
  const maskedBefore = maskText(text.slice(0, pos - chain.length));
  // Alias court ajoute a toute table inseree : jamais un nom deja pris par la requete (D-106).
  const aliasOf = (table: string): string =>
    makeAlias(
      table,
      new Set(refs.map(r => (r.alias ?? r.table).toLowerCase())),
      refs.filter(r => !r.alias).map(r => r.table),
      RESERVED
    );
  if (qualifiers.length === 0 && prefix === '') {
    const join = joinContext(maskedBefore);
    if (join) {
      const joins = await joinItems(join, refs, data, defaultSchema, notes);
      if (joins.length > 0) {
        return { from: pos, items: joins };
      }
    }
  }
  if (qualifiers.length === 1) {
    const q = qualifiers[0].toLowerCase();
    const ref =
      refs.find(r => r.alias?.toLowerCase() === q) ??
      refs.find(r => !r.alias && r.table.toLowerCase() === q) ??
      refs.find(r => r.table.toLowerCase() === q);
    if (ref) {
      const cols = await loadColumns(ref, data, defaultSchema, notes);
      return { from, items: rank(columnItems(cols, ref.table), prefix) };
    }
    const schemas = await safe(() => data.schemas(), [] as string[], notes);
    const schema = schemas.find(s => s.toLowerCase() === q);
    if (schema) {
      const rows = await safe(() => data.objects(schema, prefix), [], notes);
      const wanted = rows.filter(r =>
        r.name.toLowerCase().includes(prefix.toLowerCase())
      );
      const snippets = atQueryStart(text, pos, chain)
        ? selectAllItems(
            wanted.map(r => ({ ...r, schema })),
            pos - chain.length,
            aliasOf
          )
        : [];
      const exact = new Set(
        snippets
          .filter(s =>
            wanted.some(
              r =>
                r.name.toLowerCase() === prefix.toLowerCase() &&
                s.label.includes(
                  ` ${quoteIfNeeded(schema)}.${quoteIfNeeded(r.name)}`
                )
            )
          )
          .map(s => s.label)
      );
      // Table ajoutee apres FROM / JOIN : l'alias suit le nom (D-106).
      const asTable = /\b(?:from|join)\s+$/i.test(maskedBefore);
      const tables = tableItems(rows).map(i =>
        asTable ? { ...i, apply: `${i.apply} ${aliasOf(i.label)}` } : i
      );
      const ranked = rank([...tables, ...snippets], prefix);
      ranked.sort(
        (a, b) => Number(exact.has(b.label)) - Number(exact.has(a.label))
      );
      return { from, items: ranked };
    }
    const cols = await loadColumns(
      { table: qualifiers[0] },
      data,
      defaultSchema,
      notes
    );
    return { from, items: rank(columnItems(cols, qualifiers[0]), prefix) };
  }

  // Mot isole : mots-cles, fonctions, schemas, tables de la requete et leurs colonnes.
  if (prefix === '' && !options.explicit) {
    return none;
  }
  const items: ISqlCompletion[] = [
    ...SQL_KEYWORDS.map(k => ({
      label: k,
      apply: k,
      kind: 'keyword' as const
    })),
    ...SQL_FUNCTIONS.map(f => ({
      label: f,
      apply: f,
      kind: 'function' as const
    }))
  ];
  const schemas = await safe(() => data.schemas(), [] as string[], notes);
  items.push(
    ...schemas
      .filter(
        s =>
          scope === null || scope.some(x => x.toLowerCase() === s.toLowerCase())
      )
      .map(s => ({
        label: s,
        apply: name(s),
        kind: 'schema' as const,
        detail: labels.completionSchema
      }))
  );
  // Debut de requete : table seule -> « SELECT * » ; apres FROM / JOIN : noms de tables (EXG-L13-01, 14).
  const startQuery = qualifiers.length === 0 && atQueryStart(text, pos, chain);
  const tablePosition = /\b(?:from|join)\s+$/i.test(maskedBefore);
  const exactSnippets: string[] = []; // dans l'ordre de findTables : schema par defaut d'abord
  if ((startQuery || tablePosition) && prefix !== '') {
    const rows = await findTables(
      data,
      defaultSchema,
      prefix,
      notes,
      scope,
      usedSchemas
    );
    items.push(...qualifiedTableItems(rows));
    if (startQuery) {
      const snippets = selectAllItems(rows, from, aliasOf);
      items.push(...snippets);
      rows.forEach((r, i) => {
        if (r.name.toLowerCase() === prefix.toLowerCase() && snippets[i]) {
          exactSnippets.push(snippets[i].label);
        }
      });
    }
  }
  for (const ref of refs.slice(0, MAX_QUERY_TABLES)) {
    items.push({
      label: ref.alias ?? ref.table,
      apply: name(ref.alias ?? ref.table),
      kind: 'table',
      detail: ref.alias
        ? `${labels.completionAliasOf} ${ref.table}`
        : labels.completionQueryTable
    });
    const resolved: { schema?: string } = {};
    const cols = await loadColumns(ref, data, defaultSchema, notes, resolved);
    // Colonne ecrite avec son origine : l'alias s'il existe, sinon `schema.table` (D-105).
    const qualifier = ref.alias
      ? quoteIfNeeded(ref.alias)
      : `${quoteIfNeeded(ref.schema ?? resolved.schema ?? defaultSchema)}.${quoteIfNeeded(ref.table)}`;
    items.push(
      ...columnItems(cols, ref.table).map(i => ({
        ...i,
        apply: `${qualifier}.${i.apply}`
      }))
    );
  }
  const ranked = rank(items, prefix);
  ranked.sort((a, b) => {
    const ia = exactSnippets.indexOf(a.label);
    const ib = exactSnippets.indexOf(b.label);
    return (ia < 0 ? Infinity : ia) - (ib < 0 ? Infinity : ib) || 0;
  });
  return { from, items: ranked };
}

/** Donnees d'auto-completion lues par l'API du lot 2, avec cache par connexion. */
export class ApiCompletionData implements ICompletionData {
  private _generation = catalogGeneration();
  private _schemas = new Map<string, Promise<string[]>>();
  private _objects = new Map<
    string,
    Promise<{ name: string; kind: 'table' | 'view' }[]>
  >();
  private _search = new Map<
    string,
    Promise<{ schema: string; name: string; kind: 'table' | 'view' }[]>
  >();
  private _columns = new Map<
    string,
    Promise<{ name: string; type: string }[]>
  >();

  constructor(
    private readonly _api: IExplorerApi,
    private readonly _getConnection: () => string
  ) {}

  /** Vide le cache (changement de connexion ou de base). */
  clear(): void {
    this._schemas.clear();
    this._objects.clear();
    this._columns.clear();
    this._search.clear();
  }

  private _cached<T>(
    cache: Map<string, Promise<T>>,
    key: string,
    load: () => Promise<T>
  ): Promise<T> {
    if (this._generation !== catalogGeneration()) {
      this.clear();
      this._generation = catalogGeneration();
    }
    let hit = cache.get(key);
    if (!hit) {
      hit = load();
      cache.set(key, hit);
      hit.catch(() => cache.delete(key)); // un echec n'est pas conserve
    }
    return hit;
  }

  schemas(): Promise<string[]> {
    const c = this._getConnection();
    return this._cached(this._schemas, c, () =>
      this._api.listSchemas(c, false).then(list => list.map(s => s.name))
    );
  }

  objects(
    schema: string,
    prefix: string
  ): Promise<{ name: string; kind: 'table' | 'view' }[]> {
    const c = this._getConnection();
    return this._cached(
      this._objects,
      `${c}\u0000${schema}\u0000${prefix.toLowerCase()}`,
      async () =>
        (
          await this._api.listObjects(c, schema, {
            offset: 0,
            limit: MAX_COMPLETIONS,
            q: prefix
          })
        ).items.map(i => ({ name: i.name, kind: i.kind }))
    );
  }

  search(
    prefix: string
  ): Promise<{ schema: string; name: string; kind: 'table' | 'view' }[]> {
    if (prefix.length < 2) {
      return Promise.resolve([]); // la recherche globale demande au moins 2 caracteres
    }
    const c = this._getConnection();
    return this._cached(
      this._search,
      `${c}\u0000${prefix.toLowerCase()}`,
      async () =>
        (await this._api.search(c, prefix, MAX_COMPLETIONS, false))
          .filter(i => i.kind === 'table' || i.kind === 'view')
          .map(i => ({
            schema: i.schema,
            name: i.name,
            kind: i.kind as 'table' | 'view'
          }))
    );
  }

  columns(
    schema: string,
    table: string
  ): Promise<{ name: string; type: string }[]> {
    const c = this._getConnection();
    return this._cached(
      this._columns,
      `${c}\u0000${schema}\u0000${table}`,
      async () =>
        (await this._api.listColumns(c, schema, table)).map(col => ({
          name: col.name,
          type: col.type
        }))
    );
  }
}
