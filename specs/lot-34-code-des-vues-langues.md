# Lot 34 — Code des vues et langues allemande, espagnole, italienne

- **Statut** : livré ; à valider (B68, B69)
- **MVP** : non
- **Dépend de** : lot 6 (aperçu), lot 29 (langue), lot 33 (statut du catalogue)
- **Origine** : demandes de l'utilisateur. Décisions D-137 et D-138.

## Exigences

- **EXG-L34-01** — Dans l'aperçu d'une **vue**, un bouton « Code » affiche (et masque) la définition de la vue (DDL, `CREATE OR REPLACE VIEW "schéma"."vue" AS …`), avec un bouton « Copier ». Route `GET /objects/definition` (lecture de `v_catalog.views`, sans autre requête) ; refusée pour une table (`INVALID_REQUEST`), `OBJECT_NOT_FOUND` pour un objet inconnu ; texte borné à 200 000 caractères (indiqué quand il est coupé). La définition n'est lue qu'à la première ouverture.
- **EXG-L34-02** — Le statut du catalogue « schémas, tables et vues chargés, colonnes en cours » n'est plus présenté comme un chargement : icône ◐ fixe, sans rotation.
- **EXG-L34-03** — L'interface existe en **allemand, espagnol et italien** en plus du français et de l'anglais : réglage `language` (`auto`, `fr`, `en`, `de`, `es`, `it`), sous-menu « Langue » du menu « ⋯ », `auto` suivant la langue de JupyterLab (anglais pour toute autre langue). Mêmes clés, mêmes marqueurs `{x}` et même structure d'aide que les autres langues.
- **EXG-L34-04** — Les messages du serveur n'existent qu'en français et en anglais : pour `de`, `es` et `it`, le serveur répond en anglais.

## Critères d'acceptation

- **CA-L34-01** — Le serveur renvoie la définition d'une vue, refuse une table et un objet inconnu (EXG-L34-01) : `test_D137_code_d_une_vue`, `test_D137_code_refuse_pour_une_table_et_un_objet_inconnu`.
- **CA-L34-02** — L'aperçu d'une vue propose « Code », charge une seule fois, copie le texte (EXG-L34-01) : tests de `preview.spec.ts`.
- **CA-L34-03** — L'état « objets » du catalogue a l'icône ◐ sans rotation (EXG-L34-02) : `lot33.spec.ts`.
- **CA-L34-04** — Les trois dictionnaires ont les clés, les marqueurs et la structure d'aide du français (EXG-L34-03) : `labels.spec.ts`.
- **CA-L34-05** — `auto` choisit de, es, it selon JupyterLab, anglais sinon ; les messages du serveur retombent sur l'anglais (EXG-L34-03, 04) : `labels.spec.ts`, `test_D138_allemand_espagnol_italien_retombent_sur_l_anglais`.

## Définition de terminé

`make check` vert ; B68 (code d'une vue sur le Vertica réel : droits sur `v_catalog.views`) et B69 (langues à l'écran) à valider à la main.
