# Synthèse de jupyterlab-vertica-explorer

**Point d'entrée de la documentation.** Cette page résume la spécification en dix minutes, avec des schémas, et renvoie vers le
détail. Pour installer : [installation](installation.md). Pour développer : [contribuer](../CONTRIBUTING.md).

## 1. L'extension en une page

**Quoi.** Une extension JupyterLab 4 qui ajoute un panneau « Vertica » à la barre de gauche : on y parcourt schémas, tables, vues et
colonnes, on copie ou insère un nom dans un notebook, on génère un `SELECT`, on prévisualise les données, on obtient des
statistiques, et on écrit des requêtes SQL dans un éditeur avec auto-complétion.

**Pour qui.** Un analyste ou data scientist, **seul** sur son JupyterLab (RHEL 9, conda), qui connaît Vertica et Python mais ne veut pas
mémoriser les noms exacts des objets. Détail : [vision](00-vision.md).

**Ce qu'elle ne fait pas.** Éditer des données dans un tableau (les modifications passent par l'éditeur SQL, avec confirmation), gérer
plusieurs utilisateurs, conserver un mot de passe, ou accéder à Internet.

![Architecture : navigateur, serveur JupyterLab, Vertica](schemas/architecture.svg)

Le navigateur n'envoie que des **intentions** (« colonnes de `s.t` », « aperçu de `s.t` ») : le serveur construit et exécute le SQL.
Détail : [architecture](01-architecture.md).

## 2. Ce que voit l'utilisateur

![Le panneau de gauche et son menu contextuel](schemas/panneau.svg)

Parcours type : choisir une connexion → ouvrir un schéma → chercher une table → clic droit → **Générer un SELECT** ou
**Prévisualiser** → insérer le résultat dans un notebook. Les lots qui le réalisent : [arbre](../specs/lot-03-panneau-arbre.md),
[copie et insertion](../specs/lot-04-copie-insertion.md), [SELECT](../specs/lot-05-generation-select.md),
[aperçu](../specs/lot-06-previsualisation.md), [statistiques](../specs/lot-07-statistiques.md).

Deux règles à connaître :

- **L'insertion** (nom ou requête) va dans le **notebook ou la fenêtre SQL actifs**, nulle part ailleurs ; sinon un message le dit.
- **Le menu contextuel** regroupe les actions par thème : copier, insérer et générer, explorer, filtrer, catalogue.

## 3. Se connecter

Les connexions sont **nommées** et lues, en lecture seule, dans un fichier au format VerticaPy (le paquet `verticapy` n'est pas
nécessaire). Le fichier peut ne contenir aucun secret (`env = true`, voir [installation](installation.md)).

Quand Vertica **refuse** la connexion, une boîte demande le login puis le mot de passe, et l'extension essaie **Kerberos** puis
**LDAP** : une sonde lit d'abord ce que Vertica exige, sans envoyer de mot de passe.

![Authentification : sonde, Kerberos, LDAP](schemas/authentification.svg)

Le mot de passe n'est **jamais conservé**. Spécifications : [connexions](../specs/lot-01-connexions.md) et
[authentification](../specs/lot-14-authentification-kerberos-ldap.md).

## 4. Le catalogue et son cache

Le catalogue est lu **une fois** par connexion, gardé **24 h** en mémoire du serveur, et **actualisable** en entier (⟳) ou par schéma
(clic droit). Les schémas, tables et vues arrivent d'abord ; les colonnes se chargent ensuite, schéma par schéma à la demande.

![Vie du cache du catalogue](schemas/cache-cycle.svg)

Tout le détail, y compris ce que chaque action attend : [le cache du catalogue](cache-catalogue.md). Ce que renvoie Vertica :
[exploration du catalogue](exploration-catalogue.md).

## 5. Exécuter des requêtes

![Comment une requête est exécutée](schemas/requetes.svg)

- **Aperçu, statistiques, SELECT généré** : SQL construit par le serveur, noms revalidés dans le catalogue, lignes et temps bornés,
  annulable, session en **lecture seule**.
- **Éditeur SQL** : le SQL saisi est exécuté ; une lecture reste en lecture seule, une **modification** demande une confirmation à
  chaque exécution et passe par une session d'écriture distincte (interdiction possible : `VEXP_SQL_ALLOW_WRITE=0`).
- **Résultats** : tableau avec filtre et tri, statistiques, export CSV, scripts `.sql`, historique (texte seulement).

Spécifications : [éditeur SQL](../specs/lot-08-editeur-sql.md), [fichiers et historique](../specs/lot-09-fichiers-historique.md),
[filtres et tris](../specs/lot-11-filtres-tris-requetes.md), [auto-complétion](../specs/lot-13-completion-select-jointures.md).

## 6. Les garde-fous

![Les cinq garde-fous](schemas/securite.svg)

Détail : [règles transverses](02-regles-transverses.md) et [sécurité réseau](securite-reseau.md).

## 7. Les lots

La méthode est **la spécification d'abord** : une fiche par lot, des critères d'acceptation numérotés (`CA-Ln-xx`), des tests qui les
citent, puis le code. Voir [AGENTS](../AGENTS.md) et la [stratégie de tests](03-strategie-tests.md).

![Carte des lots](schemas/lots.svg)

| Lot | Sujet | Fiche | État |
|---|---|---|---|
| 0 | Socle, langues (français et anglais), aides | [lot 0](../specs/lot-00-socle.md) | validé |
| 1 | Connexions (backend) | [lot 1](../specs/lot-01-connexions.md) | livré ; source du fichier de connexions à valider (B7) |
| 2 | Catalogue (backend) | [lot 2](../specs/lot-02-catalogue.md) | validé ; cache à valider (B25, B26) |
| 3 | Panneau arbre | [lot 3](../specs/lot-03-panneau-arbre.md) | validé |
| 4 | Copie et insertion de noms | [lot 4](../specs/lot-04-copie-insertion.md) | validé ; nouvelle règle d'insertion à valider (B28) |
| 5 | Génération de `SELECT` | [lot 5](../specs/lot-05-generation-select.md) | validé |
| 6 | Prévisualisation | [lot 6](../specs/lot-06-previsualisation.md) | validé |
| 7 | Statistiques | [lot 7](../specs/lot-07-statistiques.md) | validé ; comptage automatique à valider (B29) |
| 8 | Éditeur SQL | [lot 8](../specs/lot-08-editeur-sql.md) | livré ; écriture confirmée à valider (B13) |
| 9 | Fichiers SQL, export CSV, historique | [lot 9](../specs/lot-09-fichiers-historique.md) | livré ; à valider (B16) |
| 10 | Zones cliquables, libellés, filtres de fichiers | [lot 10](../specs/lot-10-ergonomie-fichiers.md) | livré ; à valider à l'écran (B18) |
| 11 | Filtres et tris des tableaux, multi-requêtes | [lot 11](../specs/lot-11-filtres-tris-requetes.md) | livré ; à valider (B20) |
| 12 | Audit UX | [lot 12](../specs/lot-12-audit-ux.md) | livré ; à valider à l'écran (B21) |
| 13 | Auto-complétion : `SELECT *`, jointures | [lot 13](../specs/lot-13-completion-select-jointures.md) | livré ; à valider (B22) |
| 14 | Authentification Kerberos et LDAP | [lot 14](../specs/lot-14-authentification-kerberos-ldap.md) | livré par simulation ; à valider (B23) |
| 18 | Exécutions longues en arrière-plan | [lot 18](../specs/lot-18-execution-asynchrone.md) | livré ; à valider derrière le proxy (B39) |
| 19 | Menu « État du catalogue » et taille du cache | [lot 19](../specs/lot-19-menu-etat-catalogue.md) | livré ; à valider à l'écran (B40) |
| 20 | Stockage compact du cache du catalogue | [lot 20](../specs/lot-20-stockage-compact-catalogue.md) | livré ; gain à mesurer (B42) |
| 21 | Colonnes chargées par schéma, voyant, périmètre conservé | [lot 21](../specs/lot-21-colonnes-par-schema.md) | livré ; à valider (B44) |
| 22 | Alignement de l'authentification Kerberos avec l'extension SMB | [lot 22](../specs/lot-22-alignement-kerberos.md) | livré ; à valider (B50) |
| 23 | Alignement de l'interface avec l'extension SMB (préférences bilingues, nom court) | [lot 23](../specs/lot-23-alignement-interface.md) | livré ; à valider (B51) |
| 24 | Boîte de connexion simple, sans consigne de terminal (D-115) | [lot 24](../specs/lot-24-boite-connexion.md) | livré ; à valider (B52) |
| 25 | Arbre et visuel : crayon à droite, alignement, icône, pastille Kerberos, comptage des vues (D-120) | [lot 25](../specs/lot-25-arbre-visuel.md) | livré ; à valider (B58) |
| 26 | Glisser-déposer et raccourcis du double-clic (D-121) | [lot 26](../specs/lot-26-glisser-deposer-raccourcis.md) | livré ; à valider (B59) |
| 27 | Auto-complétion : sous-chaîne, périmètre, schémas préférés (D-122) | [lot 27](../specs/lot-27-autocompletion-perimetre.md) | livré ; à valider (B60) |
| 28 | Insertion de code VerticaPy dans un notebook (D-123) | [lot 28](../specs/lot-28-insertion-verticapy.md) | livré ; à valider (B61) |
| 29 | Plafonds annoncés, réglages simplifiés, langue (D-124) | [lot 29](../specs/lot-29-plafonds-reglages.md) | livré ; à valider (B62) |
| 30 | Aides refondues (D-125) | [lot 30](../specs/lot-30-aides-refondues.md) | livré ; à valider (B63) |
| 31 | Charger un fichier CSV dans Vertica, depuis le menu ⋯ (D-126, retiré par D-131, rétabli par D-137) | [lot 31](../specs/lot-31-chargement-fichiers.md) | livré ; à valider (B67) |
| 32 | Grands schémas : arbre fluide, fenêtrage (D-132) | [lot 32](../specs/lot-32-grands-schemas.md) | livré ; à valider (B65) |
| 33 | Panneau : filtres harmonisés, schéma courant, statut court, pastille Kerberos (D-135, D-136) | [lot 33](../specs/lot-33-panneau-filtres-statut.md) | livré ; à valider (B66) |
| 34 | Code des vues, langues allemande, espagnole, italienne (D-137, D-138) | [lot 34](../specs/lot-34-code-des-vues-langues.md) | livré ; à valider (B68, B69) |

« Validé » = joué sur un Vertica réel ou à l'écran par l'utilisateur. Le modèle d'une fiche : [modèle de lot](../specs/_modele-lot.md).

## 8. Installer, publier, contribuer

| Je veux… | Document |
|---|---|
| installer l'extension | [installation](installation.md) |
| l'installer **sans Internet** | [paquet « tout compris »](paquet-hors-ligne.md) |
| publier une version | [RELEASE](../RELEASE.md) |
| développer, lancer les tests | [CONTRIBUTING](../CONTRIBUTING.md) |
| connaître les bibliothèques utilisées et pourquoi | [dépendances](dependances.md) |
| savoir ce qui a changé | [CHANGELOG](../CHANGELOG.md) |
| connaître les règles de travail (humain ou IA) | [AGENTS](../AGENTS.md) |
| une présentation du dépôt en quelques lignes | [README](../README.md) |

## 9. Où en est-on

- **À valider chez l'utilisateur** : [A-TESTER](A-TESTER.md) (liste numérotée, une ligne par scénario).
- **À trancher** : [questions ouvertes](questions-ouvertes.md).
- **Retours d'usage à corriger** : [problèmes d'interface](problemes-interface.md).
- **Pourquoi c'est fait ainsi** : [journal des décisions](decisions.md) (avec l'index des décisions remplacées).

### Zones d'ombre connues

Ce qui n'est **pas** établi aujourd'hui, et où c'est suivi :

| Point | Pourquoi c'est flou | Suivi |
|---|---|---|
| Durée et mémoire du chargement de ≈ 100 000 colonnes | jamais mesurées sur le Vertica réel | B25, B26, [Q-28](questions-ouvertes.md) |
| Colonnes jamais chargées pour tout le catalogue | seuls les schémas ouverts le sont (lot 21, D-92) ; la recherche de colonnes « partout » ne porte que sur eux | B44 |
| Perte d'auto-complétion « sans explication » | cause exacte non reproduite ; une explication s'affiche désormais | [P-20](problemes-interface.md), B22 |
| Réponse réelle de Vertica à la sonde d'authentification | simulée ; Kerberos puis LDAP dans tous les cas | B23 |
| Authentification d'entreprise (Kerberos, OAuth) via le fichier de connexions | jamais jouée en réel | B7 |
| Droits restreints (sans `v_monitor`, sans création de schéma) | jamais jouée | B8 |
| Installation sur RHEL 9 / conda de la machine cible | jamais jouée | B9 |
| Vertica 26+ (version visée) | les tests d'intégration automatiques tournent sur la 25.4 Community, hors cible ; la 26.2 a seulement été observée | [installation](installation.md), B-tests |
| Passage de la 0.x (pré-versions) à une 1.0 | aucun critère défini | [Q-27](questions-ouvertes.md) |
| Dépôt d'intégration (Codespace) des tests sur Vertica réel | extérieur à ce dépôt ; son usage actuel n'est pas consigné | [Q-29](questions-ouvertes.md), [A-TESTER](A-TESTER.md) § A |
| Blocage d'Internet | le serveur ne couvre pas les noyaux ni le reste du poste ; le navigateur **signale** les requêtes extérieures de la page mais ne les bloque pas (pas de CSP) | [sécurité réseau](securite-reseau.md), [Q-30](questions-ouvertes.md), B24, B33 |

## 10. Où trouver quoi

![Carte de la documentation](schemas/documentation.svg)

Documents de référence : [vision](00-vision.md) · [architecture](01-architecture.md) · [règles transverses](02-regles-transverses.md) ·
[stratégie de tests](03-strategie-tests.md) · [cache du catalogue](cache-catalogue.md) · [sécurité réseau](securite-reseau.md) ·
[exploration du catalogue](exploration-catalogue.md) · [dépendances](dependances.md) · [Kerberos commun aux extensions](kerberos-commun.md).

### Vocabulaire des identifiants

| Préfixe | Sens | Où |
|---|---|---|
| `EXG-Ln-xx` | exigence du lot *n* | fiches de lot |
| `CA-Ln-xx` | critère d'acceptation du lot *n*, couvert par au moins un test | fiches de lot, tests |
| `RT-xx` | règle transverse | [règles transverses](02-regles-transverses.md) |
| `D-nn` | décision datée | [décisions](decisions.md) |
| `Q-nn` | question ouverte ou résolue | [questions ouvertes](questions-ouvertes.md) |
| `P-nn` | retour d'usage sur l'interface | [problèmes d'interface](problemes-interface.md) |
| `A-n`, `B-n` | scénario à jouer par l'utilisateur | [A-TESTER](A-TESTER.md) |

## Maintenir cette page

Les schémas sont des dessins SVG **générés** par `python tools/build_schemas.py` (jamais édités à la main) ; `pytest` échoue si l'un
est périmé, si un lien est cassé, ou si cette page oublie un document. À chaque lot : mettre à jour la table du § 7, les zones
d'ombre du § 9, et régénérer les schémas si le comportement qu'ils décrivent a changé.
