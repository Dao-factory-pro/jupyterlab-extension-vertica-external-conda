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
  **portée** (sélecteur « Filtrer sur ») et **schémas épinglés** (menu contextuel, section en tête de liste, sélecteur de périmètre à côté de « Filtrer sur » ;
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
- **EXG-L3-05** — La zone de recherche filtre l'arbre en direct (sous-chaîne, insensible à la casse) selon une **portée** choisie dans un **sélecteur « Filtrer sur »** à **un seul choix** : *Tout* (défaut), *Tables*, *Vues*, *Schémas* ou *Colonnes* (pas de combinaisons ni de cases à cocher). Un nœud est affiché s'il correspond à la portée ou contient un descendant qui correspond. Avec le périmètre *Tous les schémas* (EXG-L3-14), à partir de 2 caractères et après 300 ms, le filtre propose aussi les résultats globaux du serveur (`/search` pour les tables et vues selon la portée, `/columns/search` pour les colonnes), qui s'ouvrent à leur emplacement dans l'arbre. **La portée *Schémas* ne filtre que la liste des schémas** : le contenu d'un schéma ouvert n'est jamais filtré par le texte saisi, et les schémas ne s'ouvrent pas d'eux-mêmes. **De même, les portées *Tables* et *Vues* ne filtrent pas les colonnes** : une table ou une vue ouverte montre toutes ses colonnes.
- **EXG-L3-11** — **Schémas épinglés et périmètre du filtre** (D-100, qui remplace D-52/D-53) : l'action **« Épingler ce schéma » du menu contextuel** (clic droit sur un schéma, une table, une vue ou une colonne : elle retient le schéma du nœud ; « Désépingler ce schéma » quand il l'est déjà) épingle un schéma. Les schémas épinglés forment, **tout en haut de la liste, une section à part « Épinglés »** (dans l'ordre de la liste, repérés par une punaise) ; les autres schémas suivent sous « Autres schémas » (aucune section tant que rien n'est épinglé). Les épingles sont **propres à la connexion et mémorisées** (réglage utilisateur `pinnedSchemas`) ; un schéma épinglé qui disparaît après une actualisation est retiré. À côté de l'indication « Filtrer sur », un **sélecteur de périmètre** remplace l'ancienne indication « Tous les schémas » : *Tous les schémas* (défaut) ou *Schémas épinglés (n)* (inactif tant que rien n'est épinglé ; retour à *Tous* quand la dernière épingle est retirée). Avec *Schémas épinglés*, **seuls les schémas épinglés sont listés**, avec ou sans texte saisi ; leur contenu est filtré par le texte selon la portée (jamais avec la portée *Schémas*, qui filtre alors le nom des schémas épinglés). Le périmètre ne survit pas à un changement de connexion.
- **EXG-L3-17** — **Droits sur les schémas** (E-06, D-115, D-118) : un schéma modifiable (`write`) porte, **devant son nom**, un petit crayon gris (✎) avec une info-bulle ; les schémas en lecture seule (`read`) ou sans accès (`none`) n'ont **aucune marque** (D-118 : remplace le cadenas de D-115, trop présent quand la plupart des schémas sont en lecture seule). Le sélecteur de périmètre propose, en plus de « Tous » et « Épinglés », **« Schémas en écriture (n) »** : seuls ces schémas sont listés et la recherche du serveur leur est limitée (même mécanisme que les épingles) ; l'option est inactive quand aucun schéma n'est modifiable ou que les droits sont inconnus. Les épingles restent actives dans ce périmètre.
- **EXG-L3-18** — **Authentification automatique** (E-07, D-119) : quand l'ouverture d'une connexion échoue en `AUTH_FAILED` (ticket Kerberos absent ou expiré) et que la boîte d'authentification existe, **elle s'ouvre d'elle-même**, une seule fois par tentative d'ouverture ; réussie, l'arbre est relu ; annulée ou refusée, elle ne revient pas (pas de boucle) et les boutons « Réessayer », « Reconnecter » et « Se connecter » restent. Elle peut se rouvrir lors d'un échec ultérieur après une authentification réussie. Seule l'ouverture de la connexion dans l'arbre est concernée.
- **EXG-L3-12** — Avec le périmètre *Schémas épinglés* et une portée *Tout*, *Tables* ou *Vues*, chaque schéma épinglé est **chargé en entier** (toutes ses pages, plafond de 20 000 objets) puis filtré localement ; une progression (« n objets chargés ») est affichée ; au-delà du plafond, un message le dit et le filtre porte sur les objets chargés.
- **EXG-L3-13** — Avec le périmètre *Schémas épinglés* et la portée *Colonnes* ou *Tout* (au moins 2 caractères, 300 ms), la recherche porte sur les colonnes **de tous les schémas épinglés** (une requête serveur par schéma, plafond 200 colonnes au total) ; l'arbre n'affiche que les **tables et vues concernées, dépliées sur leurs colonnes correspondantes** (au plus 30 dépliées automatiquement ; au-delà, un message invite à préciser le filtre).
- **EXG-L3-14** — Avec le périmètre *Tous les schémas*, le filtre local porte sur les nœuds déjà chargés (aucun chargement complet) et le serveur est interrogé pour les tables et vues (plafond 100) et les colonnes (plafond 100) : les résultats sont listés sous le filtre (« schéma.objet », ou « schéma.objet.colonne (type) »).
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
- **CA-L3-21** — Portée *Schémas* : la saisie `pub` ne laisse dans la liste que les schémas dont le nom la contient ; le contenu d'un schéma ouvert (tables, vues) reste entier, aucun schéma ne s'ouvre de lui-même (EXG-L3-05).
- **CA-L3-25** — Droits (E-06, D-115) : chaque schéma porte son droit (`write`, `read`, `none`) ; seul un schéma `write` porte un crayon gris devant son nom, avec info-bulle ; les autres n'ont aucune marque (D-118) ; le périmètre « Schémas en écriture (n) » ne liste que les schémas modifiables et limite la recherche à ceux-ci ; il est refusé quand aucun schéma n'est modifiable.
- **CA-L3-26** — Une liste des schémas refusée en `AUTH_FAILED` ouvre la boîte une fois et relit l'arbre si elle réussit ; annulée ou échouée, « Réessayer » ne la rouvre pas ; une autre erreur ne l'ouvre pas (EXG-L3-18).
- **CA-L3-24** — Avec plusieurs schémas épinglés, déplier le premier ne répète pas la section « Épinglés » : les enfants d'un schéma portent la section de leur schéma, un seul en-tête par section (R-01, D-112).
- **CA-L3-22** — Les schémas épinglés restent en tête de liste et gardent leur contenu : épingler `ventes` le place avant `public` ; la portée *Schémas* avec la saisie `pub` ne garde que `public` et laisse son contenu entier ; l'ordre des épingles suit celui de la liste (EXG-L3-11).
- **CA-L3-23** — Portées *Tables* et *Vues* : la saisie `clients` ne retient que les tables (ou les vues) concernées ; une table ouverte montre toutes ses colonnes (`id`, `nom`), aucune table ne s'ouvre d'elle-même ; seule la portée *Colonnes* filtre les colonnes (EXG-L3-05).
- **CA-L3-20** — « Replier tout » ferme tous les nœuds ouverts sans appel réseau, conserve les données chargées et la sélection, et est désactivé sans connexion (EXG-L3-16).
- **CA-L3-19** — Un schéma créé après le premier chargement apparaît après l'actualisation, **même quand une table ou une colonne est sélectionnée** ; les schémas et tables ouverts gardent leur état ouvert et leur sélection ; les listes d'auto-complétion sont vidées (EXG-L3-06).
- **CA-L3-07** — Une erreur de chargement affiche le message et « Réessayer » sur le nœud ; un clic relance l'appel (EXG-L3-07).
- **CA-L3-08** — Sur `AUTH_FAILED`, le bouton « Reconnecter » appelle `close` puis recharge (EXG-L3-07).
- **CA-L3-09** — Au clavier, on peut ouvrir un schéma, descendre sur une table, l'ouvrir et la refermer sans souris ; les attributs ARIA sont corrects (EXG-L3-09).
- **CA-L3-10** — Pendant un chargement lent (réponse retardée de 2 s), l'interface reste réactive et le nœud affiche un indicateur (EXG-L3-10).
- **CA-L3-11** — Les états vide (schéma sans objet) et erreur ont un affichage dédié (EXG-L3-07, RT-15).
- **CA-L3-12** — Portée : avec *Tables* seule, `pub` ne retient pas le schéma `public` mais les tables dont le nom contient `pub`, et pas les vues ; avec *Vues*, l'inverse ; avec *Schémas*, le schéma `public` est retenu et aucune table ; avec *Colonnes*, les noms de tables et de schémas ne comptent pas ; avec *Tout*, chacun compte (EXG-L3-05).
- **CA-L3-13** — Rien d'épinglé : aucune section ; « Épingler ce schéma » (clic droit sur `ventes`, ou sur une de ses tables) l'affiche sous « Épinglés » avant `public` (sous « Autres schémas ») ; « Désépingler » le remet en place ; l'épingle est mémorisée pour la connexion (EXG-L3-11).
- **CA-L3-14** — Le sélecteur de périmètre est inactif sans épingle ; avec `public` épinglé, *Schémas épinglés (1)* n'affiche que `public`, même sans saisie ; une table d'un schéma non épinglé n'est pas trouvée, elle l'est avec *Tous les schémas* ; retirer la dernière épingle ramène à *Tous* ; épingles propres à chaque connexion, retirées si le schéma disparaît ; le double-clic sur un schéma ne les modifie pas (EXG-L3-11).
- **CA-L3-15** — Chargement complet : dans un schéma de 450 objets (pageSize 200), le filtre d'un nom de la 3ᵉ page le retrouve sans avoir cliqué sur « Charger plus » ; la progression est visible ; le plafond de 20 000 est respecté (EXG-L3-12).
- **CA-L3-16** — Colonnes avec périmètre *Schémas épinglés* : la saisie `nom` n'affiche que les tables des schémas épinglés qui ont une colonne dont le nom contient `nom`, dépliées sur ces colonnes ; au-delà de 30 tables, un message le signale (EXG-L3-13).
- **CA-L3-17** — Avec *Tous les schémas*, la portée *Colonnes* liste jusqu'à 100 colonnes `schéma.objet.colonne (type)` ; un clic déplie l'arbre jusqu'à la table (EXG-L3-14).
- **CA-L3-18** — Une erreur du serveur lors de la recherche affiche son message et « Réessayer » ; le filtre local fonctionne toujours (EXG-L3-15).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L3-01 à 18, 24 à 26 | jest (modèle d'arbre) + e2e Galata avec API simulée | non |
| smoke | e2e avec connexion réelle (ouvrir un schéma, voir des colonnes) | oui |

## Questions ouvertes liées

Q-02, Q-03.
