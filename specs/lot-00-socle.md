# Lot 0 — Socle de l'extension

- **Statut** : terminé ; ajouts EXG-L0-07 à 11 (bilingue, aide) livrés
- **MVP** : oui
- **Dépend de** : —
- **Règles transverses applicables** : RT-13, RT-16, RT-18, RT-19

## Objectif

Une extension JupyterLab 4 (frontend + serveur) qui s'installe, se charge, affiche
un panneau latéral vide et répond sur `/health`, avec toute la chaîne de qualité
et de tests en place.

## Périmètre

### Inclus
- Génération du squelette avec le template officiel `copier` (type frontend + serveur, avec paramètres, avec tests jest et Galata).
- Nommage : paquet Python `jupyterlab_vertica_explorer`, paquet npm `jupyterlab-vertica-explorer`.
- Création de l'environnement à partir de `environment.yml`.
- Panneau latéral gauche vide avec icône et titre.
- Route `GET /vertica-explorer/api/health`.
- Fichier `schema/plugin.json` avec les paramètres de `docs/01-architecture.md`.
- Fichier `src/labels.ts` et module `errors.py` (modèle d'erreur commun).
- Linters, typage, tests vides mais exécutables (pytest, jest, Galata).
- Script `tools/check_traceability.py`.

### Exclus
- Toute connexion à Vertica.
- Tout contenu réel du panneau.

## Exigences

- **EXG-L0-01** — L'extension s'installe avec `pip install -e .` et se déclare auprès de JupyterLab et du serveur Jupyter.
- **EXG-L0-02** — Un panneau « Vertica » apparaît dans la barre latérale gauche, utilisable en thème clair et sombre.
- **EXG-L0-03** — `GET /vertica-explorer/api/health` renvoie `{"status": "ok", "version": "<version du paquet>"}` à un utilisateur authentifié et refuse l'accès sinon.
- **EXG-L0-04** — Les paramètres de `docs/01-architecture.md` existent dans `schema/plugin.json` avec leurs valeurs par défaut et sont modifiables dans l'éditeur de paramètres de JupyterLab.
- **EXG-L0-05** — Une commande unique lance linters, typage et tests (par exemple `make check` ou `jlpm check`, à documenter dans le README).
- **EXG-L0-06** — `tools/check_traceability.py` lit les fiches de lot, extrait les CA des lots `terminé` et échoue si un CA n'apparaît dans aucun fichier de test.
- **EXG-L0-07** — L'interface existe en **français et en anglais**. Le réglage `language` (`auto`, `fr`, `en` ; défaut `auto`) choisit : `auto` suit la langue de JupyterLab (français si elle commence par `fr`, anglais sinon). Les réglages refusés laissent la langue sur `auto`.
- **EXG-L0-08** — Les deux langues ont exactement les mêmes libellés (mêmes clés, aucune valeur vide, mêmes marqueurs comme `{sql}`) ; un changement de langue s'applique sans rechargement au panneau, aux onglets ouverts, aux commandes, menus et titres. Les textes d'aide des commandes destinées aux agents (`describedBy`) et le schéma de réglages (`schema/plugin.json`, bilingue pour `language`) restent en français.
- **EXG-L0-09** — Le navigateur envoie la langue active dans l'en-tête `X-Vexp-Language` ; le serveur traduit en anglais les messages d'erreur (`message`) et d'achèvement quand elle vaut `en`, et répond en français sans l'en-tête. `detail` et les messages renvoyés par Vertica ne sont jamais traduits.
- **EXG-L0-10** — Tout message d'`ExplorerError` du code a une traduction anglaise (garde-fou automatique).
- **EXG-L0-11** — Un **bouton d'aide « ? »** est présent dans le panneau (en-tête), dans l'onglet d'aperçu, dans l'onglet de statistiques et dans l'onglet de l'éditeur SQL. Il ouvre une boîte de dialogue qui explique **brièvement** (quatre à cinq puces) le fonctionnement de cet écran, avec un bouton « Fermer » (Échap ferme aussi). Les textes sont dans `src/labels.ts`, en français et en anglais (EXG-L0-08), et suivent la langue active.

## Contrat

- Route : `GET /vertica-explorer/api/health` → `200 {"status":"ok","version":"x.y.z"}`.
- Modèle d'erreur : voir `docs/01-architecture.md`.
- Identifiant du panneau : `vertica-explorer:panel`.

## Critères d'acceptation

- **CA-L0-01** — `jupyter labextension list` et `jupyter server extension list` montrent l'extension activée (EXG-L0-01).
- **CA-L0-02** — Au démarrage de JupyterLab, une icône Vertica est dans la barre latérale gauche ; un clic ouvre un panneau vide intitulé « Vertica » (EXG-L0-02).
- **CA-L0-03** — Le panneau est lisible en thème clair et en thème sombre : aucune couleur codée en dur (EXG-L0-02).
- **CA-L0-04** — `/health` renvoie 200 avec la version quand la session est authentifiée, 403 sinon (EXG-L0-03).
- **CA-L0-05** — Les paramètres apparaissent dans l'éditeur de paramètres avec les valeurs par défaut (EXG-L0-04).
- **CA-L0-06** — La commande de contrôle échoue si une règle `ruff`, `mypy` ou `eslint` est violée, et réussit sur le dépôt livré (EXG-L0-05).
- **CA-L0-07** — Sur un faux dépôt de test, `check_traceability.py` échoue quand un CA d'un lot `terminé` n'a pas de test, et réussit sinon (EXG-L0-06).
- **CA-L0-08** — Test unitaire : les libellés français et anglais ont les mêmes clés, aucune valeur vide, aucun accent français dans l'anglais, les mêmes marqueurs ; les libellés les plus visibles sont réellement traduits (EXG-L0-08).
- **CA-L0-09** — Test unitaire : `auto` suit la langue de JupyterLab, `fr` et `en` sont forcés ; changer de langue change les libellés et prévient les abonnés ; les libellés construits à l'import (en-têtes des statistiques) et les détails d'auto-complétion suivent la langue (EXG-L0-07, EXG-L0-08).
- **CA-L0-10** — Test unitaire : chaque requête vers le serveur porte `X-Vexp-Language` avec la langue active (EXG-L0-09).
- **CA-L0-11** — Test API : avec `X-Vexp-Language: en`, un message d'erreur est en anglais et son `detail` est inchangé ; sans l'en-tête ou avec `fr`, il est en français ; les valeurs (noms, nombres) sont conservées (EXG-L0-09).
- **CA-L0-12** — Test unitaire : un balayage du code Python trouve tous les `ExplorerError(...)` et chacun a une traduction anglaise sans lettre accentuée française (EXG-L0-10).
- **CA-L0-13** — Galata avec `language: en` : panneau, menu contextuel, aperçu, bascule statistiques (en-têtes, légende) et éditeur SQL sont en anglais ; avec `auto`, la langue de JupyterLab est suivie (EXG-L0-07).
- **CA-L0-14** — Chaque écran (panneau, aperçu, statistiques, éditeur SQL) a un bouton « ? » accessible (nom accessible « Aide » / « Help ») qui ouvre une aide dont le titre nomme l'écran ; elle se ferme par « Fermer » ou Échap ; en anglais, titre et contenu sont en anglais (EXG-L0-11).
- **CA-L0-15** — Test unitaire : pour chaque écran, l'aide française et l'aide anglaise ont le même nombre de puces (5 à 6 lignes essentielles `! ` et une seule section « En savoir plus », lot 30), aucune vide, et l'aide anglaise ne contient pas de lettre accentuée française (EXG-L0-11).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L0-01 | commande documentée / API | non |
| CA-L0-02, 03 | e2e Galata | non |
| CA-L0-04 | API backend | non |
| CA-L0-05 | e2e Galata | non |
| CA-L0-06 | commande documentée | non |
| CA-L0-07 | unitaire Python | non |
| CA-L0-08, 09, 10 | jest | non |
| CA-L0-11, 12 | API / unitaire Python | non |
| CA-L0-13, 14 | e2e Galata | non |
| CA-L0-15 | jest | non |

## Questions ouvertes liées

Aucune.
