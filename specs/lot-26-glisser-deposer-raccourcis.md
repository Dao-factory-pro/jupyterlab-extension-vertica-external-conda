# Lot 26 — Glisser-déposer et raccourcis du double-clic

- **Statut** : livré ; à valider (B59)
- **MVP** : non
- **Dépend de** : lot 3 (arbre), lot 4 (copie et insertion), lot 8 (éditeur SQL)
- **Règles transverses applicables** : RT-03, RT-12
- **Origine** : passe de revue de l'utilisateur (points 6, 7, 8, 16, 17, 18). Décision D-121.

## Objectif

Un vrai glisser-déposer des noms vers un notebook ou l'éditeur SQL (jusqu'ici seul le glisser natif du texte, capricieux et copiant
aussi le type), un double-clic cohérent pour tous les objets, et deux raccourcis réservés aux tables et vues.

## Exigences

- **EXG-L26-01** — Les lignes schéma, table, vue et colonne se **glissent** : le texte déposé est celui de l'action « Insérer » (`schéma.table` pour
  une table ou une vue, le nom pour un schéma ou une colonne). Si la ligne glissée fait partie de la sélection, toute la sélection est déposée,
  noms séparés par `, ` dans l'ordre de l'arbre ; sinon seule la ligne glissée l'est. Rien d'autre (ni type, ni commentaire) n'est déposé.
- **EXG-L26-02** — Le double-clic **insère** (ou copie) le nom de n'importe quel objet : schéma, table, vue, colonne. `doubleClickAction` vaut
  `insert` (défaut) ou `copy` ; l'ancienne valeur `preview` n'existe plus et est lue comme `insert`. Remplace EXG-L4-04.
- **EXG-L26-03** — Sur une **table ou une vue** seulement : **Alt + double-clic** ouvre l'aperçu ; **Ctrl (Cmd) + Alt + double-clic** insère
  `schéma.table` dans l'éditeur SQL (la fenêtre SQL active, sinon la dernière ouverte), avec un avertissement s'il n'y en a aucune.
  Ctrl et Maj + clic gardent la sélection multiple.

## Critères d'acceptation

- **CA-L26-01** — Le texte glissé suit EXG-L26-01 (nom qualifié, sélection multiple en colonnes séparées par des virgules, ligne hors sélection seule).
- **CA-L26-02** — Le double-clic insère le nom d'une table et d'une colonne sans ouvrir d'aperçu.
- **CA-L26-03** — Alt + double-clic ouvre l'aperçu d'une table ; Ctrl + Alt l'insère dans l'éditeur SQL ou avertit ; sur un schéma, Alt ne change rien.
- **CA-L26-04** — Le réglage `doubleClickAction` propose `insert` et `copy` seulement, `insert` par défaut.
