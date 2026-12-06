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
