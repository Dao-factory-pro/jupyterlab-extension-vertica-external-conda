import { LabIcon } from '@jupyterlab/ui-components';

// Les icones utilisent les classes de theme de JupyterLab (RT-13) : aucune couleur codee en dur
// hors la valeur de repli de `fill` que le theme surcharge via la classe jp-iconN.
const make = (name: string, body: string): LabIcon =>
  new LabIcon({
    name,
    svgstr: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16">${body}</svg>`
  });

export const verticaIcon = make(
  'vertica-explorer:icon',
  '<g class="jp-icon3" fill="#616161"><path d="M12 3C7.58 3 4 4.34 4 6v12c0 1.66 3.58 3 8 3s8-1.34 8-3V6c0-1.66-3.58-3-8-3zm0 2c3.87 0 6 1.07 6 1s-2.13 1-6 1-6-.93-6-1 2.13-1 6-1zm0 14c-3.87 0-6-1.07-6-1v-2.2C7.5 16.5 9.6 17 12 17s4.5-.5 6-1.2V18c0 .07-2.13 1-6 1zm0-4c-3.87 0-6-1.07-6-1v-2.2C7.5 12.5 9.6 13 12 13s4.5-.5 6-1.2V14c0 .07-2.13 1-6 1zm0-4c-3.87 0-6-1.07-6-1V7.8C7.5 8.5 9.6 9 12 9s4.5-.5 6-1.2V10c0 .07-2.13 1-6 1z"/></g>'
);

export const schemaIcon = make(
  'vertica-explorer:schema',
  '<g class="jp-icon3" fill="#616161"><path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></g>'
);

export const tableIcon = make(
  'vertica-explorer:table',
  '<g class="jp-icon3" fill="#616161"><path d="M3 3h18v18H3V3zm2 2v3h6V5H5zm8 0v3h6V5h-6zM5 10v3h6v-3H5zm8 0v3h6v-3h-6zM5 15v4h6v-4H5zm8 0v4h6v-4h-6z"/></g>'
);

export const viewIcon = make(
  'vertica-explorer:view',
  '<g class="jp-icon3" fill="#616161"><path d="M12 5C7 5 2.7 8.1 1 12.5 2.7 16.9 7 20 12 20s9.3-3.1 11-7.5C21.3 8.1 17 5 12 5zm0 12.5a5 5 0 110-10 5 5 0 010 10zm0-8a3 3 0 100 6 3 3 0 000-6z"/></g>'
);

export const columnIcon = make(
  'vertica-explorer:column',
  '<g class="jp-icon3" fill="#616161"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></g>'
);
