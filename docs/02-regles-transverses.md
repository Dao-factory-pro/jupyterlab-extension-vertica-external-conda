# Règles transverses

Ces règles s'appliquent à tous les lots. Chaque règle a un identifiant
(`RT-xx`) que les fiches de lot peuvent citer.

## Sécurité

- **RT-01 Lecture seule.** Les sessions ouvertes par l'extension sont en lecture
  seule (`SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY`, validé sur Vertica réel, D-26). Le backend n'exécute que des `SELECT` qu'il a lui-même
  construits ; un test vérifie qu'aucun chemin de code n'émet autre chose.
  **Exception (lot 8, D-45)** : l'éditeur SQL exécute le SQL de l'utilisateur ; les lectures restent sur la
  session en lecture seule, les modifications exigent une confirmation explicite et une session d'écriture
  distincte (désactivable par `VEXP_SQL_ALLOW_WRITE=0`).
  **Exception (lot 31, D-126)** : le chargement d'un fichier local construit `CREATE TABLE` et `COPY` **côté serveur**
  (`loadfile.py`, seul module concerné : identifiants cités, types et options sur liste blanche, littéraux échappés), avec les mêmes
  garde-fous (confirmation, session d'écriture distincte, `VEXP_SQL_ALLOW_WRITE=0`).
- **RT-02 Pas de SQL libre.** Aucune route n'accepte un fragment de SQL du navigateur
  (**exception : les routes `/sql/*` du lot 8**, dont c'est l'objet).
  Les identifiants (schéma, table, colonne) sont revalidés contre le catalogue
  puis quotés (RT-10) ; les valeurs sont passées en paramètres liés.
- **RT-03 Pas de secret.** Aucun mot de passe, jeton, ticket Kerberos, hôte ou
  utilisateur de connexion n'est renvoyé au navigateur ni écrit dans les journaux,
  hormis, pour `test`, le nom d'utilisateur courant, la base et la version.
  **Exception encadrée (lot 14)** : la boîte d'authentification envoie le mot de passe saisi au serveur, une fois, dans le corps de
  la requête ; il n'est ni conservé, ni journalisé, ni renvoyé, et `kinit` le reçoit par l'entrée standard, jamais en argument.
- **RT-04 Messages d'erreur.** Le champ `detail` ne contient jamais de secret ;
  les messages Vertica sont repris tels quels après filtrage des chaînes de connexion.

## Performance et protection du cluster

- **RT-05 Toute requête de données est bornée** en temps (`queryTimeoutSeconds`, 30 minutes par défaut et au maximum, appliqué côté client avec annulation de la
  requête ; `RUNTIMECAP` n'est pas utilisé, Q-11) et en lignes.
- **RT-06 Une requête à la fois par voie** : chaque connexion a **deux voies**, l'utilisateur (aperçu, statistiques, éditeur SQL) et le
  catalogue, chacune avec son verrou et sa session ; une seconde demande sur la même voie attend son tour (D-10, D-73). Le chargement du
  catalogue ne retarde donc pas les requêtes de l'utilisateur ([cache](cache-catalogue.md)).
- **RT-07 Pas de blocage de la boucle Tornado** : tout appel Vertica passe par un
  exécuteur de threads.
- **RT-08 Annulation.** Toute exécution de données (aperçu, statistiques) est
  annulable depuis l'interface ; l'annulation appelle `Connection.cancel()` de `vertica-python` puis ferme la session (D-25, validé),
  et libère la connexion.
- **RT-09 Catalogue paginé.** Aucune réponse du catalogue ne renvoie plus de
  `pageSize` éléments par appel, avec `offset`/`limit` et un indicateur `hasMore`. Le catalogue lui-même est lu une fois et servi
  depuis un cache (RT-21).

## SQL

- **RT-10 Quoting.** Fonction unique `quote_ident` (dans `sqlgen.py`) : entoure de
  guillemets doubles et double les guillemets internes ; refuse les noms vides ou
  contenant un caractère nul. Toute génération de SQL passe par elle.
- **RT-11 Nom affiché ≠ nom inséré.** Les noms insérés ou copiés sont quotés
  seulement si nécessaire (caractères hors `[a-z0-9_]`, début par un chiffre,
  majuscules, mot réservé). Les `SELECT` générés quotent toujours (lot 5 précise).
- **RT-12 Sérialisation des valeurs** (aperçu, statistiques) : `NULL` explicite,
  décimaux et grands entiers en chaîne, dates en ISO 8601, binaires en hexadécimal
  tronqué, texte tronqué à 1 000 caractères avec indicateur de troncature,
  intervalles en texte lisible (`1 year 2 months 3 days 04:05:06`), tableaux en
  chaîne JSON (guillemets doubles).

## Interface

- **RT-13 Thème.** Uniquement les variables CSS de JupyterLab (clair et sombre).
- **RT-14 Accessibilité.** Navigation au clavier dans l'arbre (flèches, Entrée,
  menu contextuel), rôles ARIA `tree`/`treeitem`.
- **RT-15 États.** Chaque vue gère : chargement, vide, erreur (avec bouton « Réessayer »),
  succès. Aucune erreur ne doit rester silencieuse.
- **RT-16 Libellés.** Tous les textes visibles sont dans `src/labels.ts`, en français et en anglais (réglage
  `language`, lot 0) ; ils se lisent à l'affichage (`labels.x`), jamais à l'import d'un module. Les messages
  d'erreur du serveur sont traduits par `i18n.py` (en-tête `X-Vexp-Language`).
- **RT-17 Pas de blocage de l'interface** pendant un appel réseau ; indicateur de progression.

## Qualité

- **RT-18 Traçabilité.** Chaque CA est référencé par au moins un test ; le script
  `tools/check_traceability.py` échoue sinon pour les lots marqués `terminé`.
- **RT-19 Journalisation.** Journaux serveur via le logger Jupyter, niveau `INFO`
  pour les actions, `DEBUG` pour le SQL généré (sans valeurs sensibles).

## Réseau et cache

- **RT-20 Aucun flux vers Internet.** Le code livré ne contient ni URL externe, ni module réseau, ni téléchargement ; le serveur refuse
  en plus toute connexion vers une adresse publique, et le navigateur limite l'extension à son serveur Jupyter. Détail, tests et limites :
  [sécurité réseau](securite-reseau.md) (D-67, D-68, D-72).
- **RT-21 Cache du catalogue.** Le catalogue est lu une fois par connexion, gardé 24 h en mémoire du serveur, actualisable en entier
  ou par schéma ; les projections n'y entrent jamais. Voir [le cache du catalogue](cache-catalogue.md) (D-69, D-70).

Voir aussi : [synthèse](synthese.md) · [architecture](01-architecture.md).
