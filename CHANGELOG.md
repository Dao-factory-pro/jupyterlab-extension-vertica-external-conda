# Journal des modifications

Les notes de chaque release GitHub reprennent la section de la version publiée
(voir `RELEASE.md`). Format : `## X.Y.Z — date`.

## 0.9.1 — 2026-12-16

### Corrigé
- **Recherche** (D-139) : un clic sur un résultat de la liste déroulante efface le filtre, déplie l'arbre et place la sélection sur l'élément, visible à l'écran ; un schéma exclu par le périmètre « Filtrer sur » ramène le périmètre à « Tout ».

## 0.9.0 — 2026-12-16

### Ajouté
- **Chargement de fichiers CSV** (lot 31, D-137) rétabli, formats compressés `gz`, `bz2`, `zst` inclus, sans Parquet : uniquement depuis le menu ⋯ (« Charger un fichier CSV… ») ; la boîte propose les schémas en écriture (épinglés d'abord) et le nom de la table.
- **Code d'une vue** (lot 34, D-137) : bouton « Code » dans l'aperçu d'une vue (définition, copie).
- **Langues** (lot 34, D-138) : allemand, espagnol et italien ; messages du serveur en anglais pour ces langues.

### Corrigé
- **Statut du catalogue** (D-137) : schémas, tables et vues chargés, colonnes en cours : icône ◐ fixe au lieu d'un chargement sans fin.

## 0.8.4 — 2026-12-15

### Modifié
- **Filtres du panneau** (lot 33, D-136) : « Filtrer sur » et « Chercher » ont la même présentation ; nouveau périmètre **« Schéma courant »**, qui suit le schéma sélectionné et limite aussi la recherche serveur.
- **Statut du catalogue** (D-136) : ligne courte « Catalogue ✓ 14:32 » (icône d'état et heure), phrase complète au survol, clic = état détaillé.
- **Pastille Kerberos** (D-135) : à droite du sélecteur de connexion, séparée du statut du catalogue.
- **Langue** (D-133) : les trois choix sont dans un sous-menu « Langue » du menu ⋯.
- **Aides** (D-134) : chaque ligne commence par son sujet en gras et s'affiche en puces.

### Retiré
- Le raccourci **Ctrl (Cmd) + Alt + double-clic** (insertion dans l'éditeur SQL) ; Alt + double-clic (aperçu) reste (D-134).

## 0.8.3 — 2026-12-15

### Corrigé
- **Grands schémas** (lot 32, D-132) : sur un schéma de plusieurs milliers de vues, l'ouverture ramait et la recherche figeait l'interface. L'arbre ne dessine plus que les lignes à l'écran (au-delà de 150 lignes) et la liste des lignes visibles est mémorisée ; clavier et accessibilité inchangés.

## 0.8.2 — 2026-12-15

### Retiré
- **Chargement de fichiers dans Vertica** (lot 31, D-131) : la commande « Charger un fichier… », ses routes serveur, le plafond `VEXP_LOAD_MAX_BYTES` et la dépendance `zstandard` disparaissent ; cette fonction, présente dans les versions 0.8.0 et 0.8.1, relèvera d'un autre périmètre.

## 0.8.1 — 2026-12-15

### Corrigé
- **Journaux plus propres** (D-129, D-130) : les avis du serveur Vertica (ex. 3791, vue sur une table absente) ne sont plus émis comme avertissements par le pilote ; les erreurs applicatives, dont l'absence de ticket Kerberos au premier lancement, n'écrivent plus qu'une ligne sans trace.

## 0.8.0 — 2026-12-15

### Ajouté
- **Charger un fichier local dans Vertica** (lot 31, D-126, D-127) : clic droit sur un schéma en écriture > « Charger un fichier… » ; CSV, TSV, TXT, PSV, compressés `gz`, `bz2` ou `zst` ou non (≤ 100 Mo, `VEXP_LOAD_MAX_BYTES`) ; aperçu, types proposés, SQL affiché et confirmation ; un seul `COPY … FROM STDIN` en flux, rejets bornés, annulable. Nouvelle dépendance : `zstandard`. Pas de Parquet (D-128, E-08).
- **Glisser-déposer et raccourcis** (lot 26) : lignes de l'arbre déplaçables, double-clic (insérer ou copier), Alt + double-clic (aperçu), Ctrl/Cmd + Alt + double-clic (insérer dans l'éditeur SQL).
- **Insertion VerticaPy** (lot 28) : « Insérer en VerticaPy » et « Insérer en %%sql » dans le menu contextuel.
- **Auto-complétion** (lot 27) : tables trouvées par sous-chaîne, schémas utilisés en premier, sélecteur de périmètre des suggestions.

### Modifié
- **Arbre visuel** (lot 25) : crayon après le nom du schéma, pas de défilement horizontal, icône de colonne, ticket Kerberos valide réduit à un point, nombre de lignes d'une vue à la demande ; les schémas système sont toujours masqués.
- **Plafonds et réglages** (lot 29) : plafonds serveur annoncés par `/health`, 100 000 lignes par défaut, 1000 lignes d'aperçu ; options BOM, `selectInsertTemplate` et `hideSystemSchemas` retirées ; choix de la langue dans le menu ⋯.
- **Aides refondues** (lot 30) : cinq ou six lignes essentielles et une section « En savoir plus » repliée.

## 0.7.13 — 2026-12-12

### Ajouté
- **Boîte d'authentification automatique** (EXG-L3-18, D-119) : quand l'ouverture d'une connexion est refusée faute d'authentification
  (ticket Kerberos absent ou expiré), la boîte de connexion s'ouvre d'elle-même, une seule fois ; annulée, elle ne revient pas.

## 0.7.12 — 2026-12-12

### Modifié
- **Droits sur les schémas** (D-118) : le cadenas des schémas en lecture seule est retiré ; un petit crayon gris est affiché devant
  les schémas où l'on peut écrire.

### Modifié (lot 24, D-117)

- Boîte de connexion réduite à l'identifiant, au mot de passe et aux deux boutons ; la ligne du ticket, le mode d'authentification et la consigne sur le secret disparaissent.
- « Se connecter » n'est plus mis en avant quand il n'y a pas de ticket.

## 0.7.11 — 2026-12-12

### Corrigé
- **Droits sur les schémas** (D-116) : le chargement des schémas échouait sur Vertica 25.4 (« Function HAS_SCHEMA_PRIVILEGE
  does not exist », erreur 3457). La fonction n'existe pas dans cette version ; les droits sont désormais lus dans
  `v_catalog.grants` et les rôles dans `v_catalog.users.all_roles`, dans la même requête. Le propriétaire et le superutilisateur
  ont tous les droits.

## 0.7.10 — 2026-12-12

### Ajouté
- **Droits sur les schémas** (EXG-L2-12, EXG-L3-17, D-115) : cadenas sur les schémas en lecture seule ou sans accès, et périmètre
  « Schémas en écriture » dans le filtre. Les droits (`HAS_SCHEMA_PRIVILEGE`) sont lus dans la requête de chargement des schémas :
  aucune requête de catalogue de plus.

## 0.7.9 — 2026-12-12

### Modifié (lot 23, D-114)

- Description des préférences en français et en anglais.

### Ajouté
- **État du ticket Kerberos** (lot 22, D-113) : une ligne sous la connexion dit si le ticket est valide, expire bientôt, est absent ou
  n'est pas renouvelable, avec « Se connecter » ; la boîte d'authentification affiche le même état. Route `kerberos-ticket`.
- **Renouvellement automatique** du ticket du login (`kinit -R`, sous 20 % de sa durée de vie, sans mot de passe).
- **Causes d'échec détaillées** : compte verrouillé ou expiré, délai dépassé, `kinit` introuvable, KDC injoignable, horloge décalée,
  login inconnu ; le message d'échec dit la raison de chaque méthode, en français et en anglais.
- Document `docs/kerberos-commun.md`, partagé avec l'extension SMB.

### Modifié
- Variable `KERBEROS_KINIT_TIMEOUT_SECONDS` pour le délai de `kinit` (l'ancien nom `VEXP_KINIT_TIMEOUT_SECONDS` reste lu).
- Un **compte verrouillé** arrête l'authentification, comme un mot de passe refusé (pas d'essai LDAP avec le même mot de passe).
- `auth-info` : raison `no_library` à la place de `no_module`.

### Corrigé
- Un login commençant par « - » était lu par `kinit` comme une option : il est refusé avant la sonde et `kinit`.

## 0.7.8 — 2026-12-11

### Corrigé
- **Section « Épinglés » répétée** quand on déplie le premier de plusieurs schémas épinglés (R-01, D-112, CA-L3-24).

## 0.7.7 — 2026-12-11

### Ajouté
- **Export CSV contrôlé** (EXG-L9-14, D-111) : si les données risquent de casser le CSV (retours à la ligne, caractères de contrôle,
  séparateur), une boîte propose le séparateur, tout entre guillemets, le traitement des caractères spéciaux et le BOM UTF-8.
  Réglages `csvAsk`, `csvDelimiter`, `csvQuoteAll`, `csvSpecial`, `csvBom`.

## 0.7.6 — 2026-12-11

### Ajouté
- **Exécution en masse de requêtes SQL** (EXG-L8-13, D-108, D-110) : « Tout exécuter », ou plusieurs requêtes sélectionnées, s'enchaînent ;
  arrêt à la première erreur, résultat du dernier SELECT, **une seule confirmation d'écriture** avant la première requête.
- **Alias automatique** à l'ajout d'une table par l'auto-complétion (EXG-L13-19, D-106) : alias court, jamais déjà pris dans la requête.
- **Ctrl + clic** sur une table, une vue ou un alias de l'éditeur SQL : ouvre son aperçu, dans son schéma (EXG-L8-14, D-109).
- **Titre de l'onglet SQL** = nom du fichier enregistré ou chargé, sans `.sql`, avec un numéro en cas de doublon (EXG-L9-13, D-107).
- **Kerberos installé avec le paquet conda** (`pykerberos`, `krb5`, D-101).

### Modifié
- **Authentification** : Kerberos en première intention, LDAP en secours, quelle que soit la réponse de la sonde (D-102).
- **Auto-complétion** : une colonne est écrite avec son alias, sinon `schéma.table.colonne` (EXG-L8-12, D-105).

### Corrigé
- **« Changer de dossier… »** (Enregistrer sous) n'empile plus les sélecteurs de dossiers (D-103).
- **Icône d'attente** pendant « Actualiser ce schéma », et styles des spinners de l'arbre, de l'aperçu et des requêtes (D-104).

## 0.7.5 — 2026-12-11

### Ajouté
- **Schémas épinglés** (EXG-L3-11, D-100) : « Épingler ce schéma » (clic droit) place le schéma dans une section « Épinglés » en tête
  de liste. Un sélecteur sous la recherche limite le filtre à *Tous les schémas* ou aux *Schémas épinglés*. Les épingles sont propres à
  chaque connexion et mémorisées dans le réglage utilisateur `pinnedSchemas`. Remplace « Limiter le filtre à ce schéma ».

### Corrigé
- **Filtre de l'arbre** (D-98, D-99) : la portée *Schémas* ne filtre plus le contenu des schémas ; les portées *Tables* et *Vues* ne
  masquent plus les colonnes d'une table ouverte.

### Modifié
- Nettoyage du code et de la documentation : code mort et doublons retirés, documentation allégée.

## 0.7.4 — 2026-12-08

### Modifié
- **Paquet conda de référence à chaque release** (D-97) : la release publie le paquet conda construit d'après `conda-recipe/`, avec des
  versions conda figées, en plus du wheel conservé.

## 0.7.3 — 2026-12-03

### Modifié
- **Colonnes chargées par schéma ouvert** (lot 21, D-92) : plus de lecture des colonnes de tout le catalogue ; ouvrir un schéma charge les siennes.
  Une actualisation relit les objets et les colonnes des seuls schémas déjà chargés. Le menu « État du catalogue » liste ces schémas et
  l'arbre les signale par un voyant. La recherche de colonnes « partout » ne porte plus que sur les schémas chargés.
- **Nombre de lignes d'une table** (D-93) : lu automatiquement par `SELECT COUNT(*)` (fiche de l'aperçu et confirmation du mode complet),
  sans passer par les projections ; les boutons « Estimer… » sont retirés.

## 0.7.2 — 2026-12-03

### Corrigé
- **Statistiques d'une jointure** (EXG-L8-18, D-91) : les colonnes de même nom (`id` dans deux tables jointes) ne font plus échouer les
  statistiques ; elles sont renommées `id`, `id_2`… dans le résultat.

## 0.7.1 — 2026-12-03

Cache du catalogue beaucoup moins gourmand en mémoire.

### Modifié
- **Cache du catalogue compact** (lot 20, D-90) : les colonnes sont stockées par table, en colonnes, avec les chaînes partagées, et la
  requête unique du catalogue est lue par paquets de 20 000 lignes (plus de pic de mémoire au chargement). Mesuré hors Vertica sur
  1 million de colonnes : ≈ 300 Mo → ≈ 25 Mo. L'API ne change pas ; la taille réelle se lit dans « État du catalogue… ».

## 0.7.0 — 2026-12-03

Requêtes longues derrière un proxy, menu d'état du catalogue et corrections de l'auto-complétion.

### Ajouté
- **Exécutions longues en arrière-plan** (lot 18, D-87) : aperçu, statistiques et éditeur SQL ne gardent plus une connexion HTTP
  ouverte pendant toute la requête. Le serveur répond aussitôt et le navigateur interroge le résultat par de courtes requêtes ; une
  requête de plus de 30 à 60 s n'est plus coupée par un proxy qui ferme les connexions inactives. Nouvelle route
  `GET /executions/{id}` ; le mode synchrone reste disponible (`async` absent).
- **Menu « État du catalogue… »** (lot 19, D-88) : menu ⋯ du panneau. Statut, dates de lecture et d'expiration, nombre de schémas,
  de tables et vues, de colonnes et **taille estimée du cache en ko**.

### Modifié
- La ligne d'état du catalogue n'affiche plus le nombre d'objets et de colonnes (ils sont dans le menu « État du catalogue »).

### Corrigé
- **Auto-complétion avec des identifiants entre guillemets** (D-89) : après `JOIN "Schéma"."Table" `, la suggestion répondait
  « Suggestions indisponibles : Objet introuvable » en cherchant `schéma.schéma`. Un guillemet fermant suivi d'un espace n'est plus
  pris pour une saisie commencée.
- **Tables sans schéma** : une table déjà écrite sans schéma (à gauche du `JOIN`, ou jointe) est cherchée dans son schéma d'origine,
  et non plus seulement dans le schéma sélectionné dans le panneau.
- **Casse** : `ventes.clients` retrouve `Ventes.Clients` (Vertica ne distingue pas la casse).

## 0.6.1 — 2026-12-02

Correctifs de l'authentification et du bloc d'erreur (D-75).

### Corrigé
- **Authentification Kerberos** : Entrée, après la saisie du mot de passe, valide la connexion ; elle ne déclenche plus « Annuler »
  (EXG-L14-11).
- **Sans ticket Kerberos** : « Se connecter » est mis en avant, « Annuler » devient discret.

### Modifié
- **Bloc d'erreur** : le bouton « Copier l'erreur » est retiré ; le détail technique reste repliable (EXG-L12-15).

## 0.6.0 — 2026-12-02

Première version sans pré-version bêta (D-74). Elle reprend les changements de 0.5.1-beta.3 et ajoute :

### Ajouté
- **Replier tout** (EXG-L3-16) : l'option du menu ⋯ ferme tous les nœuds ouverts de l'arbre, sans appel réseau et sans effacer les
  données déjà chargées. Désactivée sans connexion.

### Modifié
- **Estimation du nombre de lignes à la demande** (P-15, D-71) : l'aperçu n'interroge plus `v_monitor.projection_storage` à
  l'ouverture ; la fiche de l'objet propose le bouton « Estimer le nombre de lignes » (table seulement).

## 0.5.1-beta.3 — 2026-12-02

### Documentation
- **Point d'entrée** : `docs/synthese.md`, résumé de la spécification avec neuf schémas dessinés (SVG, générés par
  `tools/build_schemas.py` et vérifiés par `pytest`). Nouvelle page `docs/cache-catalogue.md`.
- La synthèse au format Word (`docs/synthese-spec.docx`) est **abandonnée**, avec son générateur et la dépendance `python-docx`.
- Documents remis à jour (README, AGENTS, CONTRIBUTING en français, vision, architecture, règles transverses, installation), questions
  ouvertes et à-tester réorganisés, index des décisions remplacées, audit UX et refonte graphique archivés (D-71).

### Modifié (D-73)
- **Deux voies par connexion** : le catalogue a son propre verrou et sa propre session ; un chargement du catalogue ne retarde plus vos
  requêtes. Une session Vertica de plus par connexion ; repli automatique sur la voie utilisateur si elle ne s'ouvre pas.
- **Délais** : requêtes de l'utilisateur **30 minutes** par défaut et au maximum (auparavant 30 s et 5 min) ; requêtes ponctuelles du
  catalogue **1 minute**. Statistiques inchangées (2 minutes).
- **Vertica 26 et plus** est la version visée.

### Ajouté
- **Garde réseau dans le navigateur** (D-72) : l'extension refuse toute requête vers une autre origine que son serveur Jupyter
  (`NETWORK_BLOCKED`), et la page signale, une fois par hôte, toute requête de données vers l'extérieur (`fetch`, XHR, `sendBeacon`),
  d'où qu'elle vienne. Elle signale sans bloquer ; voir `docs/securite-reseau.md`.
- **Actualiser un schéma** : clic droit sur un schéma → « Actualiser ce schéma ». Seul ce schéma est relu.
- **État du catalogue** sous la connexion : chargé ou en cours, date, nombre d'objets et de colonnes.
- **Estimation de taille à la demande** : la confirmation du calcul sur la table complète affiche « Estimer la taille ».

### Modifié
- Les colonnes se chargent **par schéma** à la demande : la recherche dans un schéma n'attend plus les colonnes des autres schémas
  (limite : toutes les lectures partagent le verrou de la connexion, voir `docs/cache-catalogue.md`).
- Délai des chargements du catalogue porté à 10 minutes (un gros catalogue peut dépasser 30 s).
- **Insertion** (nom, requête) : uniquement dans le notebook ou la fenêtre SQL actifs ; sinon un message le dit.
- **Menu contextuel de l'arbre** réparti par thèmes : Copier | Insérer et générer | Explorer | Filtrer | Catalogue.
- **Aides** : l'essentiel en tête de chaque aide, détails dans des sections repliables.
- **Auto-complétion** : seules les tables de la requête courante sont prises en compte ; une ligne explique quand les suggestions sont indisponibles.
- Boutons d'erreur de l'authentification : ils passent à la ligne dans un panneau étroit.
- Portée de la recherche : « Filtrer sur » et le schéma ciblé se lisent en une phrase (« Tous les schémas », « Limité au schéma »).

## 0.5.1-beta.2 — 2026-12-01

### Ajouté
- **Aucune connexion vers Internet depuis l'extension** (D-68) : le serveur JupyterLab refuse toute connexion sortante vers une
  adresse publique (boucle locale et réseaux privés restent joignables). Un contrôle du code livré (`test_aucun_reseau.py`) est
  lancé à chaque `pytest` (D-67). Limites : `docs/securite-reseau.md`.

### Modifié
- **Cache du catalogue** (P-12) : le catalogue (schémas, tables, vues, colonnes) est lu depuis `v_catalog` une fois par connexion,
  au premier besoin, puis gardé 24 h en mémoire du serveur. Il sert l'arbre, la recherche, l'éditeur SQL, l'auto-complétion, la
  génération de SELECT, l'aperçu et les statistiques. Les schémas, tables et vues arrivent d'abord ; les colonnes (≈ 100 000 sur
  un gros catalogue) se chargent ensuite en arrière-plan. **⟳ vide le cache et le relit.** Le cache est vide au démarrage du
  serveur. La fiche d'objet (type, temporaire, date) reste une requête directe.

## 0.5.1-beta.1 — 2026-11-29

### Modifié
- **Allègement des dépendances** : une quinzaine de paquets de premier niveau retirés (lint CSS, utilitaires de scripts, types et
  épinglages hérités du gabarit, `copier`/`jinja2-time`) ; aucun changement de comportement ni de contenu fonctionnel du wheel.
  Détail et raisons de ce qui est conservé : `docs/dependances.md`.

## 0.5.0 — 2026-11-28

### Ajouté
- **Authentification Kerberos et LDAP** (lot 14). Si la connexion échoue parce que l'authentification est refusée, le bouton
  « S'authentifier… » (et la reprise automatique d'une requête SQL) ouvre une boîte : login (variable `kerberos_user_name`, sinon
  dernier login saisi) et mot de passe. L'extension interroge d'abord le serveur (première demande d'authentification), puis
  essaie Kerberos (si `/etc/krb5.conf` ou `KRB5_CONFIG` existe et que le module `kerberos` est installé ; ticket existant
  réutilisé, sinon `kinit`) puis le mot de passe (LDAP). Un seul essai par méthode ; le mot de passe n'est jamais conservé,
  journalisé ni renvoyé ; avertissement si la connexion n'est pas chiffrée.
- Variables d'environnement : `kerberos_user_name`, `KERBEROS_DEFAULT_REALM`, `KRB5_CONFIG`.
- Script de diagnostic `tools/diagnose_auth.py CONNEXION [LOGIN]` (sans mot de passe).

## 0.4.1 — 2026-11-27

### Modifié
- **Auto-complétion SQL** : une table ajoutée est toujours écrite **avec le schéma où elle a été trouvée** (`public.clients`,
  `ventes.clients_vip`) ; un nom non qualifié est cherché dans tous les schémas (le schéma par défaut d'abord) ; le `SELECT *`
  proposé ne contient plus de `LIMIT`.
- **« Requête SQL »** du menu contextuel : le `SELECT *` pré-rempli n'a plus de `LIMIT 100`.

## 0.4.0 — 2026-11-27

### Ajouté
- **Auto-complétion SQL : `SELECT *` et jointures** (lot 13). Un nom de table seul en début de requête propose
  `SELECT * FROM schéma.table LIMIT 100` ; après `JOIN table`, des conditions `ON …` sur les colonnes de même famille de type et de
  nom équivalent ou proche (`id` ↔ `client_id`, même nom, singulier/pluriel), avec le motif et un **alias** généré pour la table
  ajoutée (`co ON c.id = co.client_id`). Les noms de tables et vues sont aussi proposés après `FROM` et `JOIN`.

## 0.3.0 — 2026-11-27

### Audit UX et refonte graphique (lot 12)
- **Fichiers** : « Enregistrer sous » montre le dossier cible (changeable) et la notification propose « Ouvrir le dossier » ; nom
  proposé `requete_2026-11-27_19-11-05.sql` ; libellés « Enregistrer le script (.sql) », « Ouvrir un script (.sql) ».
- **Tableaux** : copie au clavier (Ctrl+C) et par menu contextuel (cellule, ligne, colonne, sélection) ; colonnes redimensionnables ;
  ligne de filtres repliée par défaut (bouton « Filtres ») ; dates et UUID en police à chasse fixe.
- **Erreurs** : code, détails repliables, « Copier l'erreur » ; zone fautive soulignée dans l'éditeur SQL ; compteur de temps écoulé.
- **Éditeur SQL** : la requête qui sera lancée est repérée dans la marge ; « Lignes max. ».
- **Recherche** : résultats groupés (objets, colonnes), terme en gras, flèches et Échap.
- **Panneau** : menu « ⋯ » (actualiser, reconnecter), carte d'accueil, menu contextuel groupé, « Insérer le nom ».
- **Dialogues** : « Générer un SELECT » avec « Insérer » en bouton principal ; confirmation d'écriture nommant la connexion.
- **Correctif** : plus de « › » sur les cases à cocher de « Générer un SELECT ».
- **Statistiques** : colonnes sans valeur masquées (le CSV les garde), « Échantillon : les premières lignes » et info-bulle sur le biais ;
  contrastes de texte ≥ 4,5:1.
- Refonte graphique (`style/refonte.css`) : boutons compacts à trois niveaux, teintes translucides, tableaux zébrés.

### Ajouté
- **Filtres et tris sur chaque colonne** de l'aperçu, du résultat SQL et des statistiques : une zone de saisie libre avec
  auto-complétion (`texte`, `=valeur`, `!valeur`, `>`, `>=`, `<`, `<=`, `NULL`, `a|b`) et un tri au clic sur le nom de la colonne.
  Ils ne portent que sur l'échantillon affiché (aucune requête) ; « Exporter en CSV » suit le filtre et le tri.
- **Plusieurs requêtes dans l'éditeur SQL**, séparées par `;` : « Exécuter » lance la sélection, sinon la requête sous le curseur,
  sinon la première. Seule la requête lancée entre dans l'historique ; la carte du résultat la rappelle.

### Modifié
- **Ouvrir un script (.sql)** (ex-« Charger un script SQL ») met maintenant tout le fichier dans l'éditeur et n'ajoute rien à l'historique.
- Message serveur : « Une seule requête à la fois : sélectionnez une seule requête (ou placez le curseur dans celle à lancer). »

## 0.2.0 — 2026-11-27

### Ajouté
- **Deux wheels par release** : le wheel de l'extension et un wheel « tout compris » (extension et toutes ses dépendances Python,
  hors Python et JupyterLab ; Python 3.14, Linux x86_64) qui s'installe sans réseau : `pip install --user --no-index <fichier>`
  (`docs/paquet-hors-ligne.md`). Testé dans un Python 3.14 vierge avant publication ; le workflow permet un essai sans publier.

### Modifié
- **Zones cliquables repérables** (sobre, sans changer les couleurs du thème) : boutons avec bordure fine, survol teinté de la
  couleur d'accent, liseré à gauche des lignes de l'arbre, indicateur « › » sur les résultats de recherche, l'historique et les
  colonnes de « Générer un SELECT ».
- Boutons renommés : « Exporter en CSV » (« Export to CSV » en anglais), « Charger un script SQL » et « Sauvegarder en SQL » (aide mise à jour).
- **Sélecteurs de fichiers** : « Charger un script SQL » ne propose que les dossiers et les fichiers `.sql` ; l'extension
  `.sql` / `.csv` imposée à l'enregistrement est rappelée dans la boîte.

## 0.1.6 — 2026-11-27

### Ajouté
- **Éditeur SQL** : boutons « Enregistrer » (requête dans un fichier `.sql`), « Ouvrir » (charge un fichier SQL : la dernière
  requête dans l'éditeur, les précédentes dans l'historique) et « Historique » (les 100 dernières requêtes, texte seulement,
  à rappeler dans l'éditeur ; conservées dans l'espace de travail, effaçables).
- **Bouton « CSV »** dans l'aperçu, les statistiques et le résultat SQL : écrit les lignes affichées dans un fichier du
  répertoire courant de l'explorateur de fichiers, sans téléchargement ; un fichier existant n'est jamais écrasé.

## 0.1.5 — 2026-11-27

### Ajouté
- **Bouton d'aide « ? »** dans le panneau, l'aperçu, les statistiques et l'éditeur SQL : une courte explication du
  fonctionnement de l'écran (français et anglais).

### Corrigé
- **Éditeur SQL** : une requête de lecture contenant un `;` dans une chaîne, un identifiant, un `$$…$$` ou un commentaire
  (`SELECT 'a;b'`) était refusée à l'exécution (« Seules les requêtes de lecture sont autorisées ») alors que l'analyse
  l'acceptait. Rapport d'intégration n°5, C8.
- `python-docx` est déclaré parmi les dépendances de test (la collecte de `pytest` échouait sans lui).

### Tests
- Test d'intégration CA-L2-16 corrigé : l'attendu ne correspondait pas aux colonnes de la vue de la fixture (rapport TI n°4, C6).

### Corrigé
- **Actualisation (⟳)** : relit désormais la liste des schémas (les nouveaux schémas apparaissent, même avec une table
  sélectionnée) et recharge schémas, tables et colonnes ouverts sans perdre l'état ouvert ni la sélection ; les listes
  de l'auto-complétion SQL sont renouvelées.
- La bascule Aperçu / Statistiques ne devient plus minuscule quand la table a beaucoup de colonnes.

### Modifié
- **Statistiques** : échantillon par défaut de **10 000** lignes (au lieu de 100 000).
- **Filtre** : « Filtrer sur » ne propose plus qu'un type à la fois (Tout, Table, Vue, Schéma, Colonne). Le filtre porte
  sur *tous les schémas* ; **clic droit → « Limiter le filtre à ce schéma »** le limite à un schéma (affiché entre
  parenthèses à côté de « Filtrer sur », avec une croix pour le retirer). Le double-clic sur un schéma insère son nom
  comme avant.
- **Onglets d'aperçu et de statistiques** : le titre est `schéma.table` seul.
- **Éditeur SQL** : le bouton « Exécuter » est mis en évidence (couleur d'accent du thème).

### Ajouté
- **Aperçu : « Lignes suivantes »** ajoute les paquets suivants (de la taille du champ « Lignes »), jusqu'à 20 000 lignes.
  L'ordre des lignes n'étant pas garanti par Vertica, un avertissement le signale.

### Modifié
- **VerticaPy n'est plus une dépendance** : les connexions sont lues (en lecture seule) dans le fichier de connexions
  **au format VerticaPy** (`VERTICAPY_CONNECTION`, sinon `~/.vertica/connections.verticapy`), avec les mêmes options
  (Kerberos, OAuth, `env`, SSL…). Un fichier créé par VerticaPy fonctionne sans changement. Installation plus légère
  (plus de pandas, scipy, matplotlib, plotly) et démarrage plus rapide. `backup_server_node` n'est plus évalué par `exec`.

### Ajouté
- **Interface en anglais** : l'interface existe en français et en anglais ; réglage `language` (`auto` suit la langue
  de JupyterLab, `fr`, `en`). Menus, onglets ouverts et messages d'erreur du serveur suivent la langue, sans rechargement.

## 0.1.4 — 2026-11-26

### Ajouté
- **Éditeur SQL (lot 8)** : bouton « SQL » du panneau, commande « Nouvelle requête SQL » et « Requête SQL » dans le menu
  d'une table ou vue. Éditeur avec coloration et **auto-complétion** (mots-clés, fonctions, schémas, tables, vues,
  colonnes, alias de la requête) ; Ctrl+Entrée exécute la sélection ou tout le texte ; résultat en tableau (comme
  l'aperçu) ; bascule **Résultat | Statistiques** (statistiques du résultat par sous-requête).
- **Requêtes de modification** autorisées **avec confirmation** à chaque exécution, sur une session d'écriture
  distincte ; `VEXP_SQL_ALLOW_WRITE=0` les interdit. Plafonds `VEXP_SQL_DEFAULT_ROWS` / `VEXP_SQL_MAX_ROWS`.
- Routes `POST /sql/run` et `POST /sql/stats` ; réglages `sqlDefaultRows` et `sqlMaxRows`.

### Modifié
- **Un seul onglet par objet** : l'aperçu et les statistiques s'alternent par une bascule « Aperçu | Statistiques »
  en haut de l'onglet (plus d'onglet séparé) ; chaque vue garde son état.
- La portée du filtre est un sélecteur compact « Filtrer sur » (plus de cases à cocher).

## 0.1.3 — 2026-11-26

### Corrigé
- Aperçu : les intervalles (`INTERVAL …`) s'affichent en texte lisible et les tableaux (`ARRAY`) en JSON, au lieu de la
  représentation Python (rapport TI n°3, C4 et C5).

### Modifié
- **Double-clic** : ouvre l'aperçu d'une table ou vue (réglage `doubleClickAction`, défaut `preview` ; `insert` et
  `copy` restent disponibles).
- **Aperçu** : fiche de l'objet (type table / table temporaire / vue, date de création, nombre de lignes estimé).
- **Bascule** aperçu ⇄ statistiques (voir « Un seul onglet par objet » ci-dessus).
- **Statistiques** : mise en évidence des éléments clés (taux de nulles, clé potentielle, constante, colonne
  entièrement nulle, type par famille) avec légende et infobulles.
- Route `GET /objects/info`.

### Ajouté
- **Portée du filtre** : sélecteur compact « Filtrer sur » (*Schémas et tables*, *Tables et vues*, *Schémas*, *Colonnes*,
  *Tables et colonnes*, *Tout*), sans cases à cocher.
- **Contexte de schéma** : « Limiter à » *Schéma sélectionné* (automatique), *Tous les schémas* ou *Schéma épinglé*
  (bouton « Épingler », ✕, ou clic droit → « Limiter le filtre à ce schéma »). Le schéma est chargé en entier
  (plafond 20 000 objets) puis filtré ; la portée *Colonnes* affiche les tables concernées dépliées.
- Route `GET /columns/search` (recherche de colonnes, tables et vues).

### Corrigé
- Recherche globale : erreur rouge (alias `schema`, mot réservé Vertica). L'erreur affiche maintenant le message
  du serveur et un bouton « Réessayer ».

## 0.1.2 — 2026-11-26

### Modifié
- **Licence MIT** (auparavant BSD-3-Clause, modèle du template) : fichier `LICENSE`, métadonnées du paquet.

### Corrigé
- Le paquet publié ne contient plus `build_log.json` (il contenait les chemins absolus de la machine de build).

### Sécurité
- Audit des données sensibles (dépôt, historique, paquet) : aucun secret ; `.gitignore` renforcé et test
  `test_aucun_secret.py` qui refuse tout secret dans les fichiers suivis par git.

## 0.1.1 — 2026-11-26

### Corrigé
- **Aperçu et statistiques** : après avoir fermé l'onglet, « Prévisualiser » et « Statistiques » le rouvrent
  de nouveau (le widget fermé n'était pas détruit et restait introuvable).
- **Insertion** : « Insérer » agit maintenant sur le **dernier notebook ou éditeur de fichier utilisé**, même
  si un onglet d'aperçu ou de statistiques est au premier plan (auparavant : simple copie sans message clair).
- **Statistiques** : un écart-type ou une moyenne non définis (une seule valeur) sont renvoyés `null` et
  affichés « — » au lieu de la chaîne `NaN`.
- **Tests d'intégration** : fixtures exposées (`preview_schema`, `stats_schema`), attendu de CA-L2-04 corrigé,
  vérification d'annulation de CA-L1-11 qui se reconnaissait elle-même.

### Modifié
- **Insertion d'un `SELECT` généré** : il est placé dans une **nouvelle cellule de code sous la cellule active**
  (les noms restent insérés au curseur). La notification indique le document et la cellule
  (« Inséré dans analyse.ipynb, cellule 3 : … »).
- Sans notebook ni éditeur ouvert, le texte est copié avec le message « Aucun notebook ni éditeur ouvert : copié
  dans le presse-papiers (Ctrl+V pour coller) ».
- Menu contextuel : « Copier le nom qualifié » devient « Copier le nom avec schéma » ; l'ordre est
  *Copier le nom*, *Copier le nom avec schéma*, *Générer un SELECT*, *Insérer*, *Prévisualiser*, *Statistiques*.

### Validé sur Vertica réel (25.4.0, édition Community)
- Lots 1, 2, 5, 6 et 7 : 28 tests d'intégration réussis (voir `docs/decisions.md`, D-33 et D-38).

### Documentation
- `docs/A-TESTER.md` : liste de ce qui reste à valider côté utilisateur.

## 0.1.0 — 2026-11-26

Première version (pré-release) : panneau Vertica (connexions, schémas, tables, vues, colonnes, recherche),
copie et insertion de noms, génération de `SELECT`, aperçu des données, statistiques de base ; paquet compilé
installable avec `pip` (voir `docs/installation.md`).
