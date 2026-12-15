# Questions ouvertes

Format : `Q-nn` — lot — question — proposition par défaut — où ça se suit. Les agents ajoutent ici leurs doutes (voir
[AGENTS](../AGENTS.md)). Une question **résolue** quitte le haut de cette page : elle est reprise dans le tableau « Résolues » avec la
décision qui l'a tranchée dans le [journal des décisions](decisions.md).

Retour : [synthèse](synthese.md).

## Ouvertes

| Q | Lot | Question | Par défaut (comportement actuel) | Suivi |
|---|---|---|---|---|
| Q-11 | 1, 6 | Utiliser le timeout de session `RUNTIMECAP` en plus du timeout client ? | non utilisé : timeout client et annulation | à décider si un besoin apparaît |
| Q-12 | 2 | Colonnes `comment`, nullabilité des vues, tables temporaires et externes : que renvoie Vertica ? | `comment` toujours `null` ; nullabilité d'une vue = `true` (prudent) | [exploration du catalogue](exploration-catalogue.md), `tools/explore_catalog.py` |
| Q-13 | 4 | Liste des mots réservés : `v_catalog.keywords` ou liste statique ? | liste statique (`src/quoting.ts`, D-19) | à comparer à `v_catalog.keywords` sur le Vertica réel |
| Q-18 | 9 | L'historique des requêtes SQL est conservé dans un fichier de l'espace de travail du serveur : faut-il l'interdire ou le chiffrer si des requêtes contiennent des valeurs sensibles ? | conservé, avec « Effacer l'historique » (D-55) | à trancher par l'utilisateur |
| Q-21 | 13 | Jointures sur plusieurs colonnes (clés composées) et clés étrangères Vertica ? | reporté, l'heuristique actuelle suffit | à rouvrir si elle ne suffit pas |
| Q-27 | — | Quel critère pour passer de la 0.x (pré-versions) à une **1.0** ? | toutes les versions 0.x sont des pré-versions (`RELEASE.md`) | à décider |
| Q-28 | 2 | **Catalogue** : (a) la lecture des colonnes d'un schéma attend la lecture globale des colonnes (même voie du catalogue) ; faut-il découper la lecture globale par schéma ? (b) que faire d'un catalogue de plus de 2 000 000 lignes, tronqué sans message ? (c) durée et mémoire réelles du chargement | voie du catalogue séparée de la voie utilisateur (D-73) ; lecture globale en une requête ; plafond de 2 000 000 lignes | [cache du catalogue](cache-catalogue.md), B25, B26, B34 : **à mesurer avant de décider** |
| Q-29 | — | Le **dépôt d'intégration** (Codespace, tests sur Vertica 25.4 Community) est-il toujours utilisé ? Son état n'est pas consigné ici | décrit au § A de [A-TESTER](A-TESTER.md) | à confirmer |
| Q-51 | 15, 2 | **Chargement du catalogue derrière un proxy** : les GET qui attendent le premier chargement (arbre, recherche) restent ouverts jusqu'à la fin du chargement ; sur un très gros catalogue, un proxy qui coupe à 30–60 s les interromprait comme les POST d'avant le lot 18 | non traité (l'actualisation `POST …/catalog/refresh` rend aussitôt) ; à traiter si le symptôme apparaît | à décider après B39 |
| Q-52 | 4, 8, 13 | Les noms en **majuscules** (ou accentués) sont écrits **entre guillemets** (`"Ventes"."Clients"`) alors que Vertica ne distingue pas la casse et accepte les lettres accentuées sans guillemets : faut-il ne guillemeter que les espaces, caractères spéciaux, chiffre initial et mots réservés ? | non : la règle actuelle (RT-10) est conservée, elle est valide mais bruyante | à décider ; toucherait aussi le `SELECT` généré et les noms copiés |
| Q-53 | 22 | **Cœur Kerberos partagé** avec l'extension SMB : extraire `login_valid`, `classify_kinit_error`, `current_ticket`, `renew_if_needed` et `causes.py` dans un fichier identique des deux dépôts, avec un test qui compare son empreinte à la copie de référence ? | non fait : le lot 22 aligne le comportement et le vocabulaire (`docs/kerberos-commun.md`) mais le code reste dupliqué à la main | à décider (copie synchronisée choisie sur le principe) |

## Évolutions notées (non spécifiées, rien n'est codé)

Demandes de l'utilisateur du 2026-12-11, à spécifier (fiche de lot, critères CA) avant tout développement.

| # | Lot | Évolution demandée | Points à trancher (proposition) |
|---|---|---|---|
| E-01 (faite, D-106) | 8, 13 | **Alias automatique court** quand l'auto-complétion ajoute une table : alias court, formé si possible avec des lettres du nom de la table ; il vérifie qu'aucun alias (ou nom de table) identique n'existe déjà dans la requête ; sinon il prend une autre lettre et ajoute un complément. | Le lot 13 a déjà `makeAlias` pour les jointures (`src/sql/join-suggest.ts`) : l'étendre à l'ajout d'une table après FROM / JOIN plutôt que d'écrire un second générateur. Règle de départ : initiales des mots du nom (`clients_actifs` → `ca`), sinon première lettre, puis lettres suivantes, puis chiffre. |
| E-02 (faite, D-108) | 8 | **Exécution en masse de SQL** : sélectionner plusieurs requêtes dans l'éditeur et les exécuter d'un coup, ou bouton « Tout exécuter » pour l'ensemble du script. | Comportement en cas d'erreur (arrêt ou poursuite) ; affichage des résultats (un onglet par requête, ou le dernier) ; lecture seule / écriture et confirmations ; annulation ; plafond de lignes par requête ; historique. |
| E-03 (faite, D-107) | 8, 9 | **Onglets SQL nommés** : l'onglet prend le nom du script **sans `.sql`** quand on enregistre, et le nom du fichier sans `.sql` quand on charge un script. En cas de doublon (deux onglets enregistrés sous le même nom), un numéro est ajouté. | Le doublon vise-t-il le nom du fichier (déjà géré par `uniqueName` à l'enregistrement) ou seulement le titre d'onglet ? Renommage manuel de l'onglet en plus ? Titre conservé après redémarrage ? |
| E-04 (faite, D-109) | 6, 8 | **Aperçu d'une table par Ctrl + clic** : dans l'éditeur SQL, un Ctrl + clic (ou Cmd + clic) sur un nom de table ouvre la fenêtre d'**aperçu existante** (lot 6, la même que « Prévisualiser »). | « L'explorateur SQL » est compris comme l'**éditeur SQL** (nom de table dans le texte de la requête) ; à confirmer, car dans l'arbre Ctrl + clic sert déjà à la sélection multiple de colonnes (EXG-L3). Reste à trancher : résolution du nom (alias, `schéma.table`, schéma par défaut, casse, guillemets) ; une vue aussi ; curseur « main » et souligné au survol de Ctrl ; que faire si le nom n'est pas une table connue (rien, ou message). |
| R-01 (corrigé, D-112) | 3 | **Retour utilisateur — bug** : avec plusieurs schémas épinglés, quand on déplie le **premier**, la section « Épinglés » apparaît **deux fois** ; rien de tel en dépliant le deuxième ou le troisième. | Non reproduit, rien n'est corrigé. Piste : rendu de `TreeView.tsx` (sections par `IVisibleNode.section`, D-100) — l'en-tête de section est sans doute émis à chaque rupture de section dans la liste aplatie, et l'ouverture du premier épinglé change l'ordre ou la section de ses enfants ; à vérifier aussi dans `visibleNodes` (`src/tree/model.ts`). |
| E-05 (faite, D-111) | 9, 11 | **Export CSV contrôlé** : vérifier que le CSV produit se relit correctement (séparateur ou guillemets dans les données, caractères spéciaux) et, sinon, proposer des solutions à l'utilisateur : changer de séparateur, tout mettre entre guillemets, échapper les caractères spéciaux (les supprimer, ou les remplacer par un code HTML ou URL). | L'export actuel (`src/files/csv.ts`) cite déjà selon la RFC 4180 : virgule, guillemet (doublé), retour à la ligne et espaces en bordure. Ce qui casse ensuite vient du **lecteur** (Excel français : `;` et accents sans BOM ; lecteurs qui ne gèrent pas un champ sur plusieurs lignes ; caractères de contrôle ; formules `=…`). Solutions envisagées, à choisir : séparateur (`,` `;` tabulation `|`, avec proposition de celui qui n'apparaît pas dans les données) ; tout entre guillemets ; guillemet échappé `""` ou `\"` ; retours à la ligne et caractères de contrôle conservés, supprimés, remplacés par une espace, par `\n` littéral, par un code HTML (`&#10;`) ou URL (`%0A`) ; UTF-8 avec BOM (Excel ; abandonné, D-124) ; neutraliser les formules ; autre format (TSV, JSON Lignes). Détection : relire le CSV produit avec un analyseur et le comparer aux lignes d'origine, plus un contrôle des caractères à risque. À trancher : quand la boîte s'ouvre (toujours, ou seulement si un risque est détecté) ; réglages mémorisés ; quoi faire des données déjà sûres. |
| E-06 (faite, D-115) | 2, 3 | **Droits sur les schémas** : distinguer dans la liste les schémas où l'utilisateur peut écrire de ceux en lecture seule, avec un filtre. | Une seule requête (colonnes `HAS_SCHEMA_PRIVILEGE` ajoutées au chargement des schémas) ; `CREATE` = écriture, `USAGE` seul = lecture ; cadenas + périmètre « Schémas en écriture ». Droit `INSERT` par table : non fait (à ajouter à la requête des tables seulement si besoin, après mesure du temps de chargement). |
| E-07 (faite, D-119) | 3, 14 | **Boîte Kerberos automatique** : à l'ouverture d'une connexion qui demande Kerberos, ouvrir seule la fenêtre de connexion. | Une seule ouverture par tentative, pas de boucle après annulation ; limité à l'arbre (l'éditeur SQL a déjà sa propre invite). |
| E-08 | 31 | **Charger des fichiers (CSV, Parquet) dans Vertica** : retiré de l'extension (D-131), à reprendre dans un autre périmètre. | Si repris : Parquet exige une bibliothèque de lecture comme `pyarrow` ou **DuckDB** (aperçu et types) ; CSV compressé zst exige `zstandard` ; un seul `COPY … FROM STDIN` en flux ; plafond de taille ; confirmation. Le code et la fiche (lot 31, release 0.8.0 à 0.8.1) servent de point de départ. |

## Résolues

| Q | Sujet | Résolution | Décision |
|---|---|---|---|
| Q-01 | gabarit d'insertion du `SELECT` | SQL brut par défaut, gabarit configurable (`{sql}`) | D-23 |
| Q-02 | langue de l'interface | français et anglais, réglage `language` | D-47 |
| Q-03 | schémas système dans l'arbre | masqués par défaut, réglage `hideSystemSchemas` | D-14 |
| Q-04 | ticket ou jeton expiré en cours de session | pas de reconnexion automatique ; erreur `AUTH_FAILED` avec « Reconnecter », puis « S'authentifier… » | D-13, D-65 |
| Q-05 | cible de l'insertion | d'abord le dernier document utilisé, puis (P-14) **la fenêtre active seulement**, notebook ou fenêtre SQL | D-37, D-70 |
| Q-10 | session en lecture seule | `SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY`, validé sur Vertica 26.2 | D-26 |
| Q-14 | méthode d'annulation | `Connection.cancel()` puis fermeture de la session, validé sur 25.4 | D-25, D-33 |
| Q-15 | méthode d'échantillonnage | `LIMIT` conservé (`TABLESAMPLE` accepté mais plus lent) ; limite connue : premières lignes, non aléatoires | D-42 |
| Q-16 | estimation de la taille sans parcours | remplacée par `SELECT COUNT(*)` automatique (plus rapide, plus de projections) | D-42, D-70, D-93 |
| Q-17 | droit de créer un schéma de test | oui avec `dbadmin` sur 25.4 Community | D-33 |
| Q-19 | alias généré pour une table jointe | oui, alias générés | EXG-L13-13 |
| Q-20 | table saisie sans schéma | cherchée dans tous les schémas ; le schéma où elle est trouvée est écrit | D-63 |
| Q-26 | versions de Vertica à garantir | **Vertica 26 et plus** ; les tests automatiques tournent sur 25.4 Community, hors cible | D-73 |
| Q-22 | variables d'environnement d'authentification | `kerberos_user_name`, `KERBEROS_DEFAULT_REALM`, `KRB5_CONFIG` | D-65 |
| Q-23 | connexion non chiffrée avant d'envoyer un mot de passe | avertir sans bloquer | D-65 |
| Q-24 | module `kerberos` dans le wheel « tout compris » | non : seulement dans `environment.yml` | D-65 |
| Q-30 | blocage navigateur par CSP (`connect-src 'self'`) | **non** : l'extension signale les requêtes extérieures sans bloquer, pour ne pas casser notebooks et autres extensions (décision de l'utilisateur) | D-72 |
| Q-25 | cache de tickets Kerberos | cache par défaut de l'utilisateur | D-65 |

Les numéros Q-06 à Q-09 n'ont jamais été attribués.
