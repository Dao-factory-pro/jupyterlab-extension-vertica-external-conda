# Lot 27 — Auto-complétion : recherche par sous-chaîne, périmètre et schémas préférés

- **Statut** : livré ; à valider (B60)
- **MVP** : non
- **Dépend de** : lot 8 (éditeur SQL), lot 13 (suggestions de requêtes et jointures), lot 3 (schémas épinglés)
- **Origine** : passe de revue de l'utilisateur (points 13, 14, 15 et 20). Décision D-122.

## Exigences

- **EXG-L27-01** — Les tables et vues proposées sont celles dont le nom **contient** la saisie, sans tenir compte de la casse : `achat` propose
  `tvul_achat`. Celles qui **commencent** par la saisie passent d'abord.
- **EXG-L27-02** — L'éditeur SQL a un sélecteur « Suggestions » : **tous les schémas**, **les schémas épinglés**, ou **un seul schéma**. Hors
  périmètre, ni tables, ni vues, ni schémas ne sont proposés (un schéma tapé explicitement, `ventes.`, reste toujours complété).
- **EXG-L27-03** — À périmètre égal, les tables des schémas **déjà écrits dans la requête** passent avant celles du schéma par défaut, puis des autres.
- **EXG-L27-04** — Les schémas système ne sont jamais proposés (voir lot 25).

## Critères d'acceptation

- **CA-L27-01** — Une saisie trouve une table par une partie de son nom (casse ignorée), les préfixes d'abord (EXG-L27-01).
- **CA-L27-02** — Le périmètre limite tables et schémas proposés (EXG-L27-02).
- **CA-L27-03** — Le schéma déjà utilisé dans la requête passe avant le schéma par défaut (EXG-L27-03).
