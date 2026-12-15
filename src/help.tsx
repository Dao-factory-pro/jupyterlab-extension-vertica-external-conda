import { Dialog, ReactWidget, showDialog } from '@jupyterlab/apputils';
import { Message } from '@lumino/messaging';
import * as React from 'react';

import { labels } from './labels';

export type HelpTopic = 'panel' | 'preview' | 'stats' | 'sql';

const TOPICS: Record<HelpTopic, () => { title: string; body: string }> = {
  panel: () => ({ title: labels.helpPanelTitle, body: labels.helpPanelBody }),
  preview: () => ({
    title: labels.helpPreviewTitle,
    body: labels.helpPreviewBody
  }),
  stats: () => ({ title: labels.helpStatsTitle, body: labels.helpStatsBody }),
  sql: () => ({ title: labels.helpSqlTitle, body: labels.helpSqlBody })
};

/** Une aide, decoupee : l'essentiel d'abord, puis des sections repliables (P-16). */
interface IHelpContent {
  essentials: string[];
  sections: { heading: string; items: string[] }[];
}

/**
 * Lit le libelle d'une aide : une ligne `! ...` est un point essentiel, `## ...` ouvre une
 * section, les autres lignes sont des details de la section courante.
 */
function parseHelp(body: string): IHelpContent {
  const content: IHelpContent = { essentials: [], sections: [] };
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (line === '') {
      continue;
    }
    if (line.startsWith('! ')) {
      content.essentials.push(line.slice(2));
    } else if (line.startsWith('## ')) {
      content.sections.push({ heading: line.slice(3), items: [] });
    } else if (content.sections.length > 0) {
      content.sections[content.sections.length - 1].items.push(line);
    } else {
      content.sections.push({ heading: '', items: [line] });
    }
  }
  return content;
}

/**
 * Met en forme une ligne d'aide : `**sujet**` en gras (ce sur quoi porte la ligne) et `code` en
 * police de code ; le reste est du texte brut (jamais du HTML).
 */
export function formatHelpLine(line: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const pattern = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > last) {
      parts.push(line.slice(last, match.index));
    }
    parts.push(
      match[1] !== undefined ? (
        <strong key={match.index}>{match[1]}</strong>
      ) : (
        <code key={match.index}>{match[2]}</code>
      )
    );
    last = match.index + match[0].length;
  }
  if (last < line.length) {
    parts.push(line.slice(last));
  }
  return parts;
}

function helpContent(topic: HelpTopic): IHelpContent {
  return parseHelp(TOPICS[topic]().body);
}

/** Corps de l'aide : l'essentiel en tête (5 à 6 lignes), puis « En savoir plus », replié (lot 30). */
function HelpBody(props: { content: IHelpContent }): JSX.Element {
  const { content } = props;
  return (
    <div className="jp-VerticaExplorer-help">
      <ul
        className="jp-VerticaExplorer-helpEssentials"
        aria-label={labels.helpEssentials}
      >
        {content.essentials.map(item => (
          <li key={item}>{formatHelpLine(item)}</li>
        ))}
      </ul>
      {content.sections.map((section, index) => (
        <details
          key={`${index}-${section.heading}`}
          className="jp-VerticaExplorer-helpSection"
        >
          {section.heading !== '' && <summary>{section.heading}</summary>}
          <ul>
            {section.items.map(item => (
              <li key={item}>{formatHelpLine(item)}</li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

/** Corps de l'aide : le focus reste dans la boîte pour qu'Échap la ferme (comme SELECT). */
class HelpWidget extends ReactWidget {
  constructor(private readonly _content: IHelpContent) {
    super();
  }

  protected render(): JSX.Element {
    return <HelpBody content={this._content} />;
  }

  protected onAfterAttach(msg: Message): void {
    super.onAfterAttach(msg);
    this.node.tabIndex = -1;
    this.node.focus();
    // La boîte peut reprendre le focus après l'attachement : on le redonne dans la boîte.
    window.setTimeout(() => {
      if (!this.node.contains(document.activeElement)) {
        this.node.focus();
      }
    }, 50);
  }
}

/** Ouvre l'aide d'un ecran dans une boite de dialogue (EXG-L0-11, P-16). */
async function openHelp(topic: HelpTopic): Promise<void> {
  const { title } = TOPICS[topic]();
  await showDialog({
    title: `${labels.help} — ${title}`,
    body: new HelpWidget(helpContent(topic)),
    buttons: [Dialog.okButton({ label: labels.helpClose })],
    defaultButton: 0
  });
}

/** Petit bouton « ? » qui ouvre l'aide de l'ecran (EXG-L0-11). */
export function HelpButton(props: { topic: HelpTopic }): JSX.Element {
  return (
    <button
      type="button"
      className="jp-VerticaExplorer-btn jp-VerticaExplorer-helpBtn"
      title={labels.help}
      aria-label={labels.help}
      onClick={() => void openHelp(props.topic)}
    >
      ?
    </button>
  );
}
