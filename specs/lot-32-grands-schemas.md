# Lot 32 — Grands schémas : arbre fluide

- **Statut** : livré ; à valider (B65)
- **MVP** : non
- **Dépend de** : lot 3 (arbre), lot 25 (arbre visuel)
- **Origine** : retour de l'utilisateur : un schéma de plus de 3 500 vues « rame » à l'ouverture et la recherche fige l'interface (rechargement obligatoire). Décision D-132.

## Objectif

Que l'arbre reste fluide (ouverture, défilement, saisie dans la recherche) quel que soit le nombre d'objets d'un schéma. Cause : toutes les lignes visibles étaient dessinées
dans le DOM (des milliers de lignes, chacune avec deux icônes), à chaque frappe.

## Exigences

- **EXG-L32-01** — **Fenêtrage** : au-delà de 150 lignes visibles, seules les lignes à l'écran (plus 12 de marge de chaque côté) sont dessinées ; deux espaceurs
  conservent la hauteur totale et la barre de défilement. Sous ce seuil, rien ne change.
- **EXG-L32-02** — Les hauteurs variables (titre de section, message d'état) sont comptées : estimées, puis remplacées par la hauteur mesurée des lignes déjà dessinées.
- **EXG-L32-03** — Accessibilité et clavier inchangés : `aria-posinset` / `aria-setsize` sur l'ensemble de la liste ; une flèche vers une ligne hors fenêtre fait défiler
  jusqu'à elle puis lui donne le focus ; un arrêt de tabulation reste toujours sur une ligne dessinée.
- **EXG-L32-04** — La vue aplatie (`visibleNodes`) est **mémorisée par version** du modèle (plusieurs demandes par changement : panneau, clavier, actions) ; le texte
  cherché est mis en minuscules une fois ; les tables et vues ayant une colonne trouvée sont indexées (accès direct, au lieu d'un parcours par nœud).

## Critères d'acceptation

- **CA-L32-01** — Le calcul de la fenêtre ne garde que les lignes à l'écran, espaceurs compris (haut, milieu, bas d'une liste de 5 000 lignes) (EXG-L32-01).
- **CA-L32-02** — Les hauteurs variables sont comptées (EXG-L32-02).
- **CA-L32-03** — Le fenêtrage ne s'applique qu'aux longues listes, avec espaceurs masqués et ARIA sur la liste entière (EXG-L32-01, 03).
- **CA-L32-04** — Un schéma de 3 500 vues s'ouvre, se filtre et se recalcule en un temps borné ; la vue aplatie est mémorisée tant que rien ne change (EXG-L32-04).

## Définition de terminé

`make check` vert ; B65 à valider à l'écran sur un schéma de plus de 3 500 vues (ouverture, défilement, recherche, flèches, Fin/Début).
