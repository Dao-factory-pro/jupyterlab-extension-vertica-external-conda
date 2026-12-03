# Stratégie de tests

## Niveaux

| Niveau | Outil | Cible | Vertica réel |
|---|---|---|---|
| Unitaire backend | `pytest` | quoting, génération SQL, mapping d'erreurs, limites | non (faux curseur) |
| API backend | `pytest` + `pytest-jupyter` | handlers, codes HTTP, formats JSON | non (service simulé) |
| Intégration | `pytest -m integration` | catalogue, aperçu, statistiques, annulation, lecture seule | **oui** |
| Unitaire frontend | `jest` | modèle d'arbre, états, formatage | non |
| E2E UI | Galata (Playwright) | panneau, menus, insertion en cellule, boîtes de dialogue | non (API simulée) puis oui (smoke) |
| Garde-fou réseau | `pytest` | aucune URL externe ni module réseau dans le code livré ; blocage des adresses publiques | non |
| Garde-fou secrets | `pytest` | aucun secret, jeton ou adresse personnelle dans les fichiers suivis | non |
| Documentation | `pytest` (`tests/test_documentation.py`) | schémas à jour, liens relatifs valides, synthèse complète | non |

## Vertica réel

Les tests d'intégration reçoivent le nom d'une connexion du fichier de connexions (format VerticaPy) :

```
pytest -m integration --vertica-connection NOM_DE_LA_CONNEXION
```

Pas de variable d'environnement Vertica ni de secret dans le dépôt.

Jeu de données de test, créé par une fixture de session dans un schéma
temporaire `vexp_test_<aléatoire>` et supprimé en fin de session :
- une table avec chaque famille de types (entier, décimal, texte, date/heure, booléen, binaire, NULL partiels) ;
- une table large (≥ 200 colonnes) et une table vide ;
- une vue ;
- des noms difficiles : espace, majuscules, guillemet double, mot réservé, accent ;
- un schéma contenant plus de `pageSize` objets (pagination).

Si l'utilisateur de test n'a pas le droit de créer un schéma, la fixture lit
`--vertica-test-schema` (schéma déjà préparé) et les tests qui exigent des
créations sont ignorés avec un message explicite.

## Commande unique

`make check` (= `jlpm check`) enchaîne : lint et formatage TypeScript, jest, `ruff`, `mypy`, `pytest`, traçabilité des critères et
schémas. Les tests d'interface (Galata) se lancent à part ([contribuer](../CONTRIBUTING.md)).

## Traçabilité

- Nom de test : `test_CA_L2_03_colonnes_d_une_vue`, ou identifiant en docstring.
- `tools/check_traceability.py` lit les fiches, extrait les `CA-Ln-xx` des lots
  `terminé` et échoue si l'un n'apparaît dans aucun test.

## Ce qu'un test ne doit pas faire

- Dépendre de l'ordre d'exécution ou d'un état laissé par un autre test.
- Écrire dans un schéma qui n'est pas celui créé par la fixture.
- Contenir un identifiant de connexion réel, un hôte ou un utilisateur.

Voir aussi : [synthèse](synthese.md) · [contribuer](../CONTRIBUTING.md).
