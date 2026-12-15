# Lot 25 — Arbre et visuel : crayon, alignement, icône, pastille Kerberos, comptage des vues

- **Statut** : livré ; à valider (B58)
- **MVP** : non
- **Dépend de** : lot 3 (panneau et arbre), lot 6 (aperçu), lot 22 (état du ticket)
- **Règles transverses applicables** : RT-03, RT-12
- **Origine** : passe de revue de l'utilisateur (points 1 à 5 et 20). Décision D-120.

## Objectif

Rendre l'arbre lisible : crayon des schémas en écriture à droite du nom, lignes qui ne dépassent plus du panneau, icône de colonne
reconnaissable, état Kerberos discret, comptage d'une vue seulement à la demande, schémas système toujours masqués.

## Exigences

- **EXG-L25-01** — Le crayon ✎ des schémas en écriture est placé **à droite du nom** du schéma ; aucun repère pour les schémas en lecture.
- **EXG-L25-02** — Une ligne de l'arbre ne dépasse jamais la largeur du panneau : pas de défilement horizontal, le nom s'abrège par « … », le type
  (texte secondaire) se réduit en premier ; le nom complet est au survol.
- **EXG-L25-03** — L'icône d'une colonne est faite de **trois points verticaux**.
- **EXG-L25-04** — Un ticket Kerberos sain n'affiche plus de ligne de texte : seulement un **point** dont le survol dit la durée de validité restante.
  Un ticket qui expire bientôt, absent ou non renouvelable garde la ligne de texte et « Se connecter ».
- **EXG-L25-05** — Dans l'aperçu d'une **vue**, le nombre de lignes n'est pas compté tout seul (compter exécute la vue) : un bouton « Compter »
  le lance à la demande. Une table se compte toujours à l'ouverture (D-93).
- **EXG-L25-06** — Les schémas système sont **toujours masqués** : le réglage `hideSystemSchemas` n'existe plus et la liste, la recherche et
  l'auto-complétion n'en contiennent aucun.

## Critères d'acceptation

- **CA-L25-01** — Le crayon suit le nom du schéma dans le DOM de l'arbre (EXG-L25-01).
- **CA-L25-02** — La feuille de style interdit le défilement horizontal de l'arbre et abrège le nom (EXG-L25-02).
- **CA-L25-03** — L'icône de colonne est composée de trois cercles alignés verticalement (EXG-L25-03).
- **CA-L25-04** — Un ticket sain donne un texte de survol avec la durée restante et aucun bouton ; un ticket absent garde le bouton (EXG-L25-04).
- **CA-L25-05** — Une vue n'est pas comptée à l'ouverture de la fiche, l'est sur demande ; une table l'est toujours à l'ouverture (EXG-L25-05).
- **CA-L25-06** — Le schéma des réglages ne contient plus `hideSystemSchemas` et l'arbre ne demande jamais les schémas système (EXG-L25-06).

## Définition de terminé

`make check` vert ; B58 à valider à la main (rendu visuel).
