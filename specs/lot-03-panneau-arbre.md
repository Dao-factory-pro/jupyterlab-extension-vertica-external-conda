# Lot 3 — Panneau arbre (frontend)

- **Statut** : terminé ; smoke sur Vertica réel réussi (A1 de `docs/A-TESTER.md`) ; portée par type, limitation du filtre à un schéma par le menu contextuel (D-52, D-53) et actualisation complète (P-01, P-02, P-05 à P-07) livrés
- **MVP** : oui
- **Dépend de** : lots 0 et 2
- **Règles transverses applicables** : RT-09, RT-13, RT-14, RT-15, RT-16, RT-17

## Objectif

L'utilisateur choisit une connexion, parcourt schémas, tables, vues et colonnes
dans le panneau latéral, et retrouve un objet par son nom.

## Périmètre

### Inclus
- Sélecteur de connexion, bouton d'actualisation, bouton de reconnexion.
- Arbre : schéma → (Tables, Vues) → objet → colonnes (nom + type).
- Chargement paresseux et pagination (« Charger plus »).
- Recherche : filtre local sur les nœuds chargés et recherche globale via `/search` et `/columns/search` ;
  **portée** (sélecteur « Filtrer sur ») et **limitation à un schéma** (menu contextuel, indication et ✕ à côté de « Filtrer sur » ;
  EXG-L3-05, EXG-L3-11 à 15).
- Bouton « SQL » du panneau : ouvre un onglet d'éditeur SQL (lot 8).
- États chargement, vide, erreur (RT-15) ; mémorisation de la dernière connexion.
- Navigation au clavier et rôles ARIA.

### Exclus
- Actions sur les nœuds (lots 4, 5, 6, 7).
- Édition, création ou suppression d'objets.

## Exigences

- **EXG-L3-01** — Le panneau liste les connexions (`/connections`) et charge les schémas de la connexion choisie ; la dernière connexion utilisée (ou `defaultConnection`) est présélectionnée.
- **EXG-L3-02** — Un schéma s'ouvre en chargeant ses tables et vues à la première expansion, pas avant.
- **EXG-L3-03** — Une table ou une vue s'ouvre en chargeant ses colonnes (nom et type).
- **EXG-L3-04** — Quand un schéma a plus d'objets que `pageSize`, un nœud « Charger plus » apparaît et charge la page suivante.
- **EXG-L3-05** — La zone de recherche filtre l'arbre en direct (sous-chaîne, insensible à la casse) selon une **portée** choisie dans un **sélecteur « Filtrer sur »** à **un seul choix** : *Tout* (défaut), *Tables*, *Vues*, *Schémas* ou *Colonnes* (pas de combinaisons ni de cases à cocher). Un nœud est affiché s'il correspond à la portée ou contient un descendant qui correspond. Sans contexte de schéma (EXG-L3-14), à partir de 2 caractères et après 300 ms, le filtre propose aussi les résultats globaux du serveur (`/search` pour les tables et vues selon la portée, `/columns/search` pour les colonnes), qui s'ouvrent à leur emplacement dans l'arbre.
- **EXG-L3-11** — **Limitation du filtre à un schéma** (D-52, D-53) : à côté de l'indication « Filtrer sur », au-dessus de la liste du type, apparaît entre parenthèses le périmètre du filtre : *(tous les schémas)* par défaut. L'action **« Limiter le filtre à ce schéma » du menu contextuel** (clic droit sur un schéma, une table, une vue ou une colonne : elle retient le schéma du nœud) le choisit : l'indication devient *(nom du schéma)* suivie d'une **petite croix ✕** qui le retire (retour à *tous les schémas*). C'est le **seul** moyen de le choisir (pas de double-clic, pas d'interrupteur). Pendant un filtrage, seul ce schéma est affiché (la portée *Schémas* est alors sans effet). Le choix ne dépend pas de la sélection dans l'arbre, ne survit pas à un changement de connexion, et est levé si le schéma disparaît après une actualisation.
- **EXG-L3-12** — Avec un contexte de schéma et une portée *Tout*, *Tables* ou *Vues*, le schéma est **chargé en entier** (toutes ses pages, plafond de 20 000 objets) puis filtré localement ; une progression (« n objets chargés ») est affichée ; au-delà du plafond, un message le dit et le filtre porte sur les objets chargés.
- **EXG-L3-13** — Avec un contexte de schéma et la portée *Colonnes* ou *Tout* (au moins 2 caractères, 300 ms), la recherche porte sur les colonnes **de tout le schéma** en une requête serveur (plafond 200 colonnes) ; l'arbre n'affiche que les **tables et vues concernées, dépliées sur leurs colonnes correspondantes** (au plus 30 dépliées automatiquement ; au-delà, un message invite à préciser le filtre).
- **EXG-L3-14** — Sans contexte (*Tous les schémas*), le filtre local porte sur les nœuds déjà chargés (aucun chargement complet) et le serveur est interrogé pour les tables et vues (plafond 100) et les colonnes (plafond 100) : les résultats sont listés sous le filtre (« schéma.objet », ou « schéma.objet.colonne (type) »).
- **EXG-L3-15** — Une erreur de recherche affiche le **message du serveur** (pas seulement « Erreur ») et un bouton « Réessayer » ; le filtre local continue de fonctionner.
- **EXG-L3-06** — Le bouton d'actualisation (⟳) **relit la liste des schémas** puis recharge, en conservant l'état ouvert et la sélection, tous les schémas déjà chargés (toutes leurs pages) et toutes les tables et vues dont les colonnes sont chargées ; une erreur sur un niveau n'empêche pas les autres. Il vide aussi les listes mises en cache par l'auto-complétion de l'éditeur SQL, pour que les nouveaux schémas et tables y apparaissent (P-01, P-02).
- **EXG-L3-07** — Chaque erreur du backend s'affiche à l'endroit concerné avec un message lisible et un bouton « Réessayer » ; `AUTH_FAILED` propose « Reconnecter » (appel à `close` puis nouvel essai).
- **EXG-L3-08** — Une icône distingue schéma, table, vue et colonne ; le type de colonne s'affiche en texte secondaire.
- **EXG-L3-09** — Navigation au clavier : flèches haut/bas, droite/gauche pour ouvrir/fermer, Entrée pour l'action par défaut ; rôles ARIA `tree`, `treeitem`, `aria-expanded`.
- **EXG-L3-10** — Aucun appel réseau ne bloque l'interface ; un indicateur de chargement s'affiche sur le nœud concerné.
- **EXG-L3-16** — L'option **« Replier tout »** (menu ⋯ de l'en-tête) ferme tous les nœuds ouverts (schémas, tables, vues, groupes) sans rien recharger ni effacer : les données déjà chargées restent en mémoire, la sélection reste inchangée et l'option ne fait aucun appel réseau. Elle est désactivée sans connexion. Pendant un filtre actif, les résultats du filtre restent affichés (le filtre prime sur le repli) ; le repli prend effet à la fin du filtre.

## Contrat

Composants (indicatifs) : `ExplorerPanel`, `ConnectionPicker`, `SearchBox`, `TreeView`.
Les nœuds exposent leur type (`schema`, `group`, `table`, `view`, `column`) et leur
chemin qualifié pour que les lots 4 à 7 y accrochent leurs actions.
Point d'extension : registre de commandes JupyterLab `vertica-explorer:<action>`,
avec le nœud sélectionné passé en argument.

## Critères d'acceptation

- **CA-L3-01** — Au démarrage, la liste des connexions s'affiche ; la dernière connexion utilisée est préselectionnée (EXG-L3-01).
- **CA-L3-02** — Aucun appel `/objects` n'est émis avant l'expansion du schéma ; un seul est émis à la première expansion (EXG-L3-02).
- **CA-L3-03** — L'expansion d'une table affiche ses colonnes avec leur type (EXG-L3-03, 08).
- **CA-L3-04** — Avec 450 objets et `pageSize` à 200, « Charger plus » apparaît deux fois puis disparaît ; les 450 objets sont affichés sans doublon (EXG-L3-04).
- **CA-L3-05** — La saisie `cli` filtre les nœuds chargés immédiatement ; les résultats globaux apparaissent après 300 ms d'inactivité ; un clic sur un résultat déplie l'arbre jusqu'à l'objet (EXG-L3-05).
- **CA-L3-06** — L'actualisation d'un schéma ouvert recharge son contenu sans refermer les tables déjà ouvertes (EXG-L3-06).
- **CA-L3-20** — « Replier tout » ferme tous les nœuds ouverts sans appel réseau, conserve les données chargées et la sélection, et est désactivé sans connexion (EXG-L3-16).
- **CA-L3-19** — Un schéma créé après le premier chargement apparaît après l'actualisation, **même quand une table ou une colonne est sélectionnée** ; les schémas et tables ouverts gardent leur état ouvert et leur sélection ; les listes d'auto-complétion sont vidées (EXG-L3-06).
- **CA-L3-07** — Une erreur de chargement affiche le message et « Réessayer » sur le nœud ; un clic relance l'appel (EXG-L3-07).
- **CA-L3-08** — Sur `AUTH_FAILED`, le bouton « Reconnecter » appelle `close` puis recharge (EXG-L3-07).
- **CA-L3-09** — Au clavier, on peut ouvrir un schéma, descendre sur une table, l'ouvrir et la refermer sans souris ; les attributs ARIA sont corrects (EXG-L3-09).
- **CA-L3-10** — Pendant un chargement lent (réponse retardée de 2 s), l'interface reste réactive et le nœud affiche un indicateur (EXG-L3-10).
- **CA-L3-11** — Les états vide (schéma sans objet) et erreur ont un affichage dédié (EXG-L3-07, RT-15).
- **CA-L3-12** — Portée : avec *Tables* seule, `pub` ne retient pas le schéma `public` mais les tables dont le nom contient `pub`, et pas les vues ; avec *Vues*, l'inverse ; avec *Schémas*, le schéma `public` est retenu et aucune table ; avec *Colonnes*, les noms de tables et de schémas ne comptent pas ; avec *Tout*, chacun compte (EXG-L3-05).
- **CA-L3-13** — Par défaut l'indication à côté de « Filtrer sur » est *(tous les schémas)* et la saisie d'un filtre affiche tous les schémas ; « Limiter le filtre à ce schéma » (clic droit sur le schéma `public`) la change en *(public)* avec une croix, et la saisie n'affiche plus que `public` ; la même action sur `ventes` remplace `public` par `ventes` ; sur une table, elle retient le schéma de la table (EXG-L3-11).
- **CA-L3-14** — La croix retire le schéma et rétablit *(tous les schémas)* ; changer la sélection dans l'arbre ne change pas la limitation, un changement de connexion la lève ; le double-clic sur un schéma ne la modifie pas ; il n'existe ni interrupteur ni bouton « épingler » (EXG-L3-11).
- **CA-L3-15** — Chargement complet : dans un schéma de 450 objets (pageSize 200), le filtre d'un nom de la 3ᵉ page le retrouve sans avoir cliqué sur « Charger plus » ; la progression est visible ; le plafond de 20 000 est respecté (EXG-L3-12).
- **CA-L3-16** — Colonnes avec contexte : la saisie `nom` n'affiche que les tables du schéma qui ont une colonne dont le nom contient `nom`, dépliées sur ces colonnes ; au-delà de 30 tables, un message le signale (EXG-L3-13).
- **CA-L3-17** — Sans contexte, la portée *Colonnes* liste jusqu'à 100 colonnes `schéma.objet.colonne (type)` ; un clic déplie l'arbre jusqu'à la table (EXG-L3-14).
- **CA-L3-18** — Une erreur du serveur lors de la recherche affiche son message et « Réessayer » ; le filtre local fonctionne toujours (EXG-L3-15).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L3-01 à 18 | jest (modèle d'arbre) + e2e Galata avec API simulée | non |
| smoke | e2e avec connexion réelle (ouvrir un schéma, voir des colonnes) | oui |

## Questions ouvertes liées

Q-02, Q-03.
