# Lot 30 — Aides refondues

- **Statut** : livré ; à valider (B63)
- **MVP** : non
- **Dépend de** : lots 25 à 29 (l'aide décrit le comportement final)
- **Origine** : passe de revue de l'utilisateur (point 11 : aides trop complexes, à refaire entièrement). Décision D-125.

## Exigences

- **EXG-L30-01** — Chaque aide (panneau, aperçu, statistiques, éditeur SQL) tient en **5 ou 6 lignes essentielles** (`! `), suivies d'une **seule** section
  repliée « En savoir plus » (« Learn more »). Même structure en français et en anglais.
- **EXG-L30-02** — Les textes décrivent le comportement réel : double-clic, Alt + double-clic, glisser-déposer, épingles, crayon d'écriture,
  chargement des colonnes et point vert, filtres, comptage d'une vue, plafonds (1 000 lignes par défaut, 100 000 au plus), export sur le disque du
  serveur Jupyter, point Kerberos, sélecteur de suggestions, jointures. L'aide de l'éditeur SQL ne décrit plus les boutons de fichiers.

## Critères d'acceptation

- **CA-L30-01** — Pour chaque écran et chaque langue : 5 à 6 lignes essentielles, une seule section « En savoir plus », structures identiques,
  aucune ligne vide (c'est le test CA-L0-15, mis à jour).
- **CA-L30-02** — Les aides citent les raccourcis (Alt + double-clic), les plafonds et le bouton « Compter » (EXG-L30-02).

## Complément (D-134)

- **EXG-L30-04** — Présentation : chaque ligne d'aide, essentielle ou détail, commence par son **sujet en gras** (`**sujet**`) et s'affiche en **puces** ; `code` s'affiche en police de code ; le balisage est lu par `formatHelpLine` (aucun HTML).
- **CA-L30-03** — Toutes les lignes des huit aides (FR et EN) commencent par un sujet en gras ; l'aide est rendue en puces avec gras et code (EXG-L30-04).
