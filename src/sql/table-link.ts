import { Decoration, DecorationSet, EditorView } from '@codemirror/view';
import { StateEffect, StateField } from '@codemirror/state';

import {
  ICompletionData,
  chainBefore,
  inLiteralOrComment,
  parseTables,
  splitChain,
  statementBounds,
  unquote
} from './completion';

/** Table ou vue designee par un Ctrl + clic dans l'editeur SQL (E-04, D-109). */
export interface ITableLink {
  schema: string;
  name: string;
  kind: 'table' | 'view';
  /** Bornes du texte souligne : la chaine `schema.table` ou l'alias, sous le curseur. */
  from: number;
  to: number;
}

const IDENT_CHAR = /[A-Za-z_0-9$]/;

/**
 * Chaine d'identifiants sous la position `pos` : `public.clients` quand on est sur `clients`, `c` sur un
 * alias. La chaine se termine a la fin du mot sous `pos` : cliquer `clients` dans `public.clients.id`
 * donne `public.clients`, cliquer `id` donne `public.clients.id`. `null` sur un blanc, une chaine ou un
 * commentaire.
 */
export function chainAt(
  text: string,
  pos: number
): { chain: string; from: number; to: number } | null {
  if (pos < 0 || pos > text.length || inLiteralOrComment(text, pos)) {
    return null;
  }
  // Fin du mot : dans un identifiant entre guillemets, jusqu'au guillemet fermant.
  let quotes = 0;
  for (let i = 0; i < pos; i++) {
    if (text[i] === '"') {
      quotes++;
    }
  }
  let end = pos;
  if (quotes % 2 === 1) {
    const close = text.indexOf('"', pos);
    if (close < 0) {
      return null;
    }
    end = close + 1;
  } else if (text[pos] === '"') {
    const close = text.indexOf('"', pos + 1);
    if (close < 0) {
      return null;
    }
    end = close + 1;
  } else {
    while (end < text.length && IDENT_CHAR.test(text[end])) {
      end++;
    }
  }
  const chain = chainBefore(text.slice(0, end));
  if (chain === '' || chain.endsWith('.')) {
    return null;
  }
  return { chain, from: end - chain.length, to: end };
}

async function findObject(
  data: ICompletionData,
  schema: string,
  name: string
): Promise<{ schema: string; name: string; kind: 'table' | 'view' } | null> {
  try {
    const rows = await data.objects(schema, name);
    const same = rows.find(r => r.name.toLowerCase() === name.toLowerCase());
    return same ? { schema, name: same.name, kind: same.kind } : null;
  } catch {
    return null;
  }
}

async function canonicalSchema(
  data: ICompletionData,
  name: string
): Promise<string | null> {
  try {
    const schemas = await data.schemas();
    return schemas.find(s => s.toLowerCase() === name.toLowerCase()) ?? null;
  } catch {
    return null;
  }
}

/** Table sans schema : schema par defaut d'abord, puis les autres (recherche globale), comme l'auto-completion. */
async function findUnqualified(
  data: ICompletionData,
  name: string,
  defaultSchema: string
): Promise<{ schema: string; name: string; kind: 'table' | 'view' } | null> {
  const first = await canonicalSchema(data, defaultSchema);
  if (first) {
    const found = await findObject(data, first, name);
    if (found) {
      return found;
    }
  }
  if (data.search) {
    try {
      const rows = await data.search(name);
      const match = rows.find(
        r =>
          r.name.toLowerCase() === name.toLowerCase() &&
          r.schema.toLowerCase() !== (first ?? defaultSchema).toLowerCase()
      );
      if (match) {
        return match;
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Table ou vue designee par le texte a la position `pos` (E-04, D-109), ou `null` : on ne fait alors
 * rien. Regles :
 * - `schema.table` : le schema et la table doivent exister (casse ignoree, guillemets retires) ;
 * - un nom seul : un **alias** de la requete (renvoie sa table), sinon une table de la requete sans
 *   alias, sinon une table du schema par defaut puis des autres schemas ;
 * - une colonne (`c.nom`), un mot-cle, une chaine ou un commentaire ne designent rien.
 */
export async function resolveTableAt(
  text: string,
  pos: number,
  data: ICompletionData,
  defaultSchema: string
): Promise<ITableLink | null> {
  const at = chainAt(text, pos);
  if (!at) {
    return null;
  }
  const parts = splitChain(at.chain).map(unquote);
  const link = (
    found: { schema: string; name: string; kind: 'table' | 'view' } | null
  ): ITableLink | null =>
    found ? { ...found, from: at.from, to: at.to } : null;
  if (parts.length === 2) {
    const schema = await canonicalSchema(data, parts[0]);
    return schema ? link(await findObject(data, schema, parts[1])) : null;
  }
  if (parts.length !== 1 || parts[0] === '') {
    return null;
  }
  const q = parts[0].toLowerCase();
  const bounds = statementBounds(text, pos);
  const refs = parseTables(text.slice(bounds.start, bounds.end));
  const ref =
    refs.find(r => r.alias?.toLowerCase() === q) ??
    refs.find(r => !r.alias && r.table.toLowerCase() === q);
  if (ref) {
    if (ref.schema) {
      const schema = await canonicalSchema(data, ref.schema);
      return schema ? link(await findObject(data, schema, ref.table)) : null;
    }
    return link(await findUnqualified(data, ref.table, defaultSchema));
  }
  return link(await findUnqualified(data, parts[0], defaultSchema));
}

const setTableLink = StateEffect.define<{ from: number; to: number } | null>();

const linkMark = Decoration.mark({ class: 'jp-VerticaExplorer-tableLink' });

const tableLinkField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let next = value.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setTableLink)) {
        next = effect.value
          ? Decoration.set([linkMark.range(effect.value.from, effect.value.to)])
          : Decoration.none;
      }
    }
    return next;
  },
  provide: field => EditorView.decorations.from(field)
});

export interface ITableLinkOptions {
  getData(): ICompletionData;
  getDefaultSchema(): string;
  /** Ouvre l'apercu de la table (`schema`, `name`). */
  open(link: ITableLink): void;
}

/**
 * Extension CodeMirror : avec Ctrl (ou Cmd) enfonce, le nom de table ou l'alias sous la souris est souligne
 * et le curseur devient une main ; Ctrl + clic ouvre l'apercu de la table (E-04, D-109).
 */
export function tableLinkExtension(options: ITableLinkOptions) {
  let hover = 0; // numero de la derniere demande de survol : les reponses tardives sont ignorees
  const clear = (view: EditorView): void => {
    hover++;
    if (view.state.field(tableLinkField).size > 0) {
      view.dispatch({ effects: setTableLink.of(null) });
    }
  };
  const resolve = (view: EditorView, event: MouseEvent) => {
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos === null) {
      return Promise.resolve(null);
    }
    return resolveTableAt(
      view.state.doc.toString(),
      pos,
      options.getData(),
      options.getDefaultSchema()
    );
  };
  const modifier = (event: MouseEvent | KeyboardEvent): boolean =>
    event.ctrlKey || event.metaKey;
  return [
    tableLinkField,
    EditorView.domEventHandlers({
      mousemove(event, view) {
        if (!modifier(event)) {
          clear(view);
          return false;
        }
        const id = ++hover;
        void resolve(view, event).then(found => {
          if (id !== hover || !view.dom.isConnected) {
            return;
          }
          view.dispatch({
            effects: setTableLink.of(
              found ? { from: found.from, to: found.to } : null
            )
          });
        });
        return false;
      },
      mouseleave(_event, view) {
        clear(view);
        return false;
      },
      keyup(event, view) {
        if (!modifier(event)) {
          clear(view);
        }
        return false;
      },
      mousedown(event, view) {
        if (event.button !== 0 || !modifier(event)) {
          return false;
        }
        event.preventDefault(); // pas de curseur ni de selection : le clic ne fait qu'ouvrir
        void resolve(view, event).then(found => {
          if (found) {
            options.open(found);
          }
        });
        return true;
      }
    })
  ];
}
