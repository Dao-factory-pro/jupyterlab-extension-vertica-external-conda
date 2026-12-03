import { RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate
} from '@codemirror/view';

import { IApiError } from '../api';
import { splitStatements, statementRangeAt } from './split';

/**
 * Position (1 = premier caractere) donnee par Vertica dans un message d'erreur
 * (« ... at character 8 », « Position: 8 »), ou `null` (F1).
 */
export function errorPosition(
  error: Pick<IApiError, 'message' | 'detail'>
): number | null {
  const text = `${error.message}\n${error.detail}`;
  const found =
    /at character (\d+)/i.exec(text) ?? /\bposition:?\s*(\d+)/i.exec(text);
  const position = found ? Number(found[1]) : NaN;
  return Number.isInteger(position) && position >= 1 ? position : null;
}

/** Fin du « mot » commencant a `from` : on souligne l'element fautif, pas toute la ligne. */
export function wordEnd(text: string, from: number): number {
  const rest = /^[A-Za-z0-9_."$]+|^[^\s]/.exec(text.slice(from));
  return from + (rest ? rest[0].length : 1);
}

export const setErrorMark = StateEffect.define<{
  from: number;
  to: number;
} | null>();

const errorMark = Decoration.mark({
  class: 'vexp-sql-error',
  attributes: { title: '' }
});

/** Souligne la zone fautive d'une requete ; disparait des que le texte est modifie. */
export const errorMarkField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    if (tr.docChanged) {
      return Decoration.none;
    }
    for (const effect of tr.effects) {
      if (effect.is(setErrorMark)) {
        const mark = effect.value;
        const size = tr.state.doc.length;
        return mark && mark.from < size
          ? Decoration.set([
              errorMark.range(mark.from, Math.min(mark.to, size))
            ])
          : Decoration.none;
      }
    }
    return value;
  },
  provide: field => EditorView.decorations.from(field)
});

const activeLine = Decoration.line({ class: 'vexp-active-statement' });

function activeStatementDecorations(view: EditorView): DecorationSet {
  const state = view.state;
  const selection = state.selection.main;
  const text = state.doc.toString();
  if (!selection.empty || splitStatements(text).length < 2) {
    return Decoration.none;
  }
  const range = statementRangeAt(text, selection.head);
  if (!range) {
    return Decoration.none;
  }
  const builder = new RangeSetBuilder<Decoration>();
  const first = state.doc.lineAt(range.from).number;
  const last = state.doc.lineAt(range.to).number;
  for (let n = first; n <= last; n++) {
    builder.add(state.doc.line(n).from, state.doc.line(n).from, activeLine);
  }
  return builder.finish();
}

/** Marque, dans la marge, les lignes de la requete qui sera lancee (F3) ; seulement s'il y en a plusieurs. */
export const activeStatementPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = activeStatementDecorations(view);
    }
    update(update: ViewUpdate): void {
      if (update.docChanged || update.selectionSet) {
        this.decorations = activeStatementDecorations(update.view);
      }
    }
  },
  { decorations: plugin => plugin.decorations }
);
