# Lot 4 — Copie et insertion de noms

- **Statut** : terminé
- **MVP** : oui
- **Dépend de** : lot 3
- **Règles transverses applicables** : RT-10, RT-11, RT-14, RT-15, RT-16

## Objectif

Depuis un nœud de l'arbre, l'utilisateur copie un nom ou l'insère dans la cellule
de notebook active, par double-clic ou menu contextuel.

## Périmètre

### Inclus
- Actions : copier le nom, copier le nom avec schéma (nom qualifié), insérer dans la cellule active.
- Sélection multiple de colonnes (Ctrl/Cmd+clic, Maj+clic) et insertion en liste.
- Menu contextuel par type de nœud (les lots 3, 5 à 8 y ajoutent « Épingler ce schéma », « Générer un SELECT »,
  « Prévisualiser », « Statistiques » et « Requête SQL ») ; action de double-clic réglable : **aperçu par défaut**,
  insertion ou copie (EXG-L4-04).
- Insertion dans une cellule de notebook active et dans un éditeur de fichier actif ; repli sur la copie quand rien n'est actif.
- Règle de quoting à l'affichage (RT-11).

### Exclus
- Glisser-déposer (D-02).
- Génération de `SELECT` (lot 5).

## Exigences

- **EXG-L4-01** — Menu contextuel : schéma → « Copier le nom », « Insérer » ; table/vue → ces deux actions plus « Copier le nom avec schéma » ; colonne → « Copier le nom », « Copier le nom avec schéma », « Insérer ». Ordre du menu : « Copier le nom », « Copier le nom avec schéma », puis « Générer un SELECT » (lot 5), « Insérer » et « Prévisualiser » (lot 6) ; libellé renommé (D-29).
- **EXG-L4-02** — Nom qualifié : `schéma.table` pour une table ou une vue, `schéma.table.colonne` pour une colonne ; chaque partie est quotée seulement si nécessaire (RT-11).
- **EXG-L4-03** — « Insérer » place le texte dans le **dernier notebook ou éditeur de fichier utilisé** (celui qui a eu le focus le plus récemment et qui est encore ouvert), **même si un autre onglet est au premier plan** (aperçu, statistiques, lanceur…). Dans un notebook, le texte est placé à la position du curseur de la cellule active (remplace la sélection éventuelle) ; dans un éditeur de fichier, au curseur. Sur un schéma, il insère le nom du schéma ; sur une table ou une vue, le nom qualifié ; sur une colonne, le nom de colonne seul. Après l'insertion, le document cible est amené au premier plan et reçoit le focus.
- **EXG-L4-04** — *(remplacée par EXG-L26-02 : le défaut est `insert`, la valeur `preview` n'existe plus, l'aperçu passe par Alt + double-clic)* Le double-clic exécute l'action `doubleClickAction` : `preview` (**défaut**) ouvre l'aperçu d'une table ou vue ; `insert` insère le nom ; `copy` le copie. Sur un **schéma** ou une **colonne**, `preview` se comporte comme `insert`. (Le filtre de recherche se limite à un schéma par le menu contextuel, EXG-L3-11, et non par le double-clic : D-53.) Le double-clic ne déplie pas le nœud.
- **EXG-L4-05** — Avec plusieurs colonnes de la même table sélectionnées, « Insérer » place leurs noms séparés par `, ` dans l'ordre de position, et « Copier » fait de même.
- **EXG-L4-06** — Sans notebook ni éditeur ouvert, « Insérer » copie dans le presse-papiers et affiche une notification explicite : « Aucun notebook ni éditeur ouvert : copié dans le presse-papiers (Ctrl+V pour coller) ».
- **EXG-L4-07** — Toute copie ou insertion affiche une confirmation discrète (notification brève). Pour une insertion, elle dit **où** : fichier et cellule (« Inséré dans analyse.ipynb, cellule 3 : public.clients ») ou, pour un éditeur de fichier, le nom du fichier.
- **EXG-L4-08** — Le quoting est le même que celui du backend (RT-10) : la règle est implémentée une seule fois et testée avec les mêmes cas.
- **EXG-L4-09** — Les actions sont aussi enregistrées comme commandes JupyterLab (`vertica-explorer:copy-name`, `copy-qualified-name`, `insert-name`), utilisables par la palette et les raccourcis.

## Contrat

Règle de quoting (RT-11) : un identifiant est écrit tel quel s'il correspond à
`^[a-z_][a-z0-9_$]*$` et n'est pas un mot réservé ; sinon il est entouré de
guillemets doubles avec doublement des guillemets internes.

Source des mots réservés : à trancher par Q-13. Choix consigné dans `decisions.md`.

## Critères d'acceptation

- **CA-L4-01** — Le menu contextuel de chaque type de nœud propose exactement les actions de EXG-L4-01.
- **CA-L4-02** — Copie de `clients` du schéma `public` : `public.clients` ; table `Mes Clients` : `public."Mes Clients"` ; colonne `col"x` de `t` : `public.t."col""x"` (EXG-L4-02).
- **CA-L4-03** — Un mot réservé (par exemple `order`) est quoté ; un nom simple en minuscules ne l'est pas (EXG-L4-02).
- **CA-L4-04** — Cellule de code active avec curseur au milieu d'un texte : l'insertion s'y place sans écraser le reste ; avec une sélection, elle la remplace (EXG-L4-03).
- **CA-L4-05** — Insertion depuis un schéma, une table, une colonne : respectivement nom du schéma, nom qualifié, nom de colonne seul (EXG-L4-03).
- **CA-L4-06** — Le double-clic sur une table ou vue ouvre l'aperçu par défaut ; avec `doubleClickAction = insert`, il insère ; avec `copy`, il copie ; sur une colonne ou un schéma, `preview` insère ; il ne déplie jamais le nœud (EXG-L4-04).
- **CA-L4-07** — Trois colonnes sélectionnées dans le désordre sont insérées dans l'ordre de leur position, séparées par `, ` (EXG-L4-05).
- **CA-L4-08** — Aucune sélection de colonnes appartenant à des tables différentes n'est possible : la sélection précédente est remplacée (EXG-L4-05).
- **CA-L4-09** — Sans notebook ni éditeur ouvert, « Insérer » copie dans le presse-papiers et affiche la notification explicite de EXG-L4-06 (EXG-L4-06).
- **CA-L4-10** — Une notification brève confirme chaque copie ou insertion ; pour une insertion elle indique le document et la cellule (EXG-L4-07).
- **CA-L4-13** — Un notebook est ouvert, puis un onglet d'aperçu est au premier plan : « Insérer » depuis l'arbre place le texte dans ce notebook (pas de simple copie), l'amène au premier plan et la notification nomme le notebook et la cellule (EXG-L4-03, 07).
- **CA-L4-14** — Avec deux notebooks ouverts, l'insertion va dans celui qui a eu le focus le plus récemment (EXG-L4-03).
- **CA-L4-11** — Le jeu de cas de quoting du lot 2 (CA-L2-11) donne les mêmes résultats côté frontend pour les noms à quoter (EXG-L4-08).
- **CA-L4-12** — Les trois commandes sont présentes dans la palette de commandes (EXG-L4-09).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L4-02, 03, 07, 08, 11 | jest | non |
| CA-L4-01, 04, 05, 06, 09, 10, 12, 13, 14 | e2e Galata, API simulée | non |

## Questions ouvertes liées

Q-05, Q-13.
