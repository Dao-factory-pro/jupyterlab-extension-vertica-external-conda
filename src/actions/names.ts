import { quoteIfNeeded } from '../quoting';
import { INodePath, ITreeNode, NodeType } from '../tree/model';

export type NameAction = 'copy-name' | 'copy-qualified-name' | 'insert-name';

export const NAME_ACTIONS: readonly NameAction[] = [
  'copy-name',
  'copy-qualified-name',
  'insert-name'
];

const ACTIONABLE: ReadonlySet<NodeType> = new Set([
  'schema',
  'table',
  'view',
  'column'
]);

/** Actions proposees par type de noeud (EXG-L4-01). */
export function actionsFor(type: NodeType): NameAction[] {
  switch (type) {
    case 'schema':
      return ['copy-name', 'insert-name'];
    case 'table':
    case 'view':
      return ['copy-name', 'insert-name', 'copy-qualified-name'];
    case 'column':
      return ['copy-name', 'copy-qualified-name', 'insert-name'];
    default:
      return [];
  }
}

export function isActionable(type: NodeType): boolean {
  return ACTIONABLE.has(type);
}

/** Nom simple (derniere partie du chemin), quote seulement si necessaire (EXG-L4-02). */
export function simpleName(path: INodePath, type: NodeType): string {
  const part =
    type === 'schema'
      ? path.schema
      : type === 'column'
        ? path.column
        : path.object;
  return quoteIfNeeded(part as string);
}

/** `schema.table` ou `schema.table.colonne`, chaque partie quotee si necessaire. */
export function qualifiedName(path: INodePath, type: NodeType): string {
  const parts: string[] = [];
  if (path.schema !== undefined) {
    parts.push(quoteIfNeeded(path.schema));
  }
  if (type !== 'schema' && path.object !== undefined) {
    parts.push(quoteIfNeeded(path.object));
  }
  if (type === 'column' && path.column !== undefined) {
    parts.push(quoteIfNeeded(path.column));
  }
  return parts.join('.');
}

/** Texte d'une action pour un seul noeud, ou null si l'action ne s'y applique pas. */
export function textForNode(
  action: NameAction,
  node: Pick<ITreeNode, 'type' | 'path'>
): string | null {
  if (!actionsFor(node.type).includes(action)) {
    return null;
  }
  switch (action) {
    case 'copy-name':
      return simpleName(node.path, node.type);
    case 'copy-qualified-name':
      return qualifiedName(node.path, node.type);
    case 'insert-name':
      // Schema ou table/vue : nom qualifie ; colonne : nom de colonne seul (EXG-L4-03).
      return node.type === 'column'
        ? simpleName(node.path, node.type)
        : qualifiedName(node.path, node.type);
  }
}

/**
 * Texte d'une action pour une selection (EXG-L4-05) : les noms sont separes par `, `
 * dans l'ordre donne (l'appelant fournit les noeuds dans l'ordre de position).
 */
export function textForNodes(
  action: NameAction,
  nodes: Pick<ITreeNode, 'type' | 'path'>[]
): string | null {
  const parts = nodes.map(n => textForNode(action, n));
  if (parts.length === 0 || parts.some(p => p === null)) {
    return null;
  }
  return (parts as string[]).join(', ');
}
