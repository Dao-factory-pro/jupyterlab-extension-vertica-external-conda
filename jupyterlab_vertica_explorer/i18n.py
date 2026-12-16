"""Traduction des messages du serveur (anglais), a partir des messages francais d'origine.

Le francais est la langue de reference du code ; le navigateur envoie sa langue dans l'en-tete
``X-Vexp-Language``. Seuls ``message`` (et les messages d'achevement) sont traduits : ``detail`` et
les messages renvoyes par Vertica restent tels quels. Un test (``test_i18n.py``) verifie que chaque
message d'``ExplorerError`` du code a une traduction.
"""

from __future__ import annotations

import re
from collections.abc import Callable

from .causes import MESSAGES_EN, MESSAGES_FR, translate_reasons

LANGUAGE_HEADER = "X-Vexp-Language"
NON_FRENCH_LANGUAGES = frozenset({"en", "de", "es", "it"})

_Template = str | Callable[[re.Match[str]], str]

# (motif du message francais, gabarit anglais avec \1, \2... pour les valeurs extraites)
_RAW_RULES: list[tuple[str, _Template]] = [
    (r"^Login et mot de passe requis\.$", "Login and password required."),
    (
        r"^Cette connexion utilise OAuth : pas d'authentification par mot de passe\.$",
        "This connection uses OAuth: password authentication is not offered.",
    ),
    (
        r"^Aucune méthode d'authentification n'a abouti\.(?: (.*))?$",
        lambda m: (
            f"No authentication method succeeded. {translate_reasons(m.group(1) or '')}".strip()
        ),
    ),
    (
        r"^(Schéma|Objet) introuvable : (.*)$",
        lambda m: f"{'Schema' if m.group(1) == 'Schéma' else 'Object'} not found: {m.group(2)}",
    ),
    (r"^Cet objet n'est pas une vue\.$", "This object is not a view."),
    (r"^offset doit être positif ou nul\.$", "offset must be zero or positive."),
    (r"^limit doit être au moins 1\.$", "limit must be at least 1."),
    (r"^limit ne peut dépasser (.*)\.$", r"limit cannot exceed \1."),
    (r"^Valeur de kind invalide : (.*)$", r"Invalid kind value: \1"),
    (r"^L'objet n'a aucune colonne\.$", "The object has no column."),
    (r"^Le résultat n'a aucune colonne\.$", "The result has no column."),
    (
        r"^La recherche demande au moins (.*) caractères\.$",
        r"The search requires at least \1 characters.",
    ),
    (r"^limit doit être entre 1 et (.*)\.$", r"limit must be between 1 and \1."),
    (r"^Colonne inconnue : (.*)$", r"Unknown column: \1"),
    (
        r"^Impossible de joindre le serveur Vertica\. Vérifiez le réseau et la connexion\.$",
        "Cannot reach the Vertica server. Check the network and the connection.",
    ),
    (
        r"^Authentification refusée\. Vérifiez votre ticket Kerberos ou votre jeton d'accès, "
        r"puis reconnectez-vous\.$",
        "Authentication refused. Check your Kerberos ticket or your access token, then reconnect.",
    ),
    (r"^Connexion inconnue : (.*)$", r"Unknown connection: \1"),
    (
        r"^Configuration de connexion invalide : (.*)$",
        r"Invalid connection configuration: \1",
    ),
    (
        r"^Impossible de lister les connexions VerticaPy\.$",
        "Cannot list the VerticaPy connections.",
    ),
    (
        r"^Impossible de passer la session en lecture seule ; connexion refusée\.$",
        "Cannot switch the session to read-only; connection refused.",
    ),
    (
        r"^Seules les requêtes de lecture sont autorisées\.$",
        "Only read queries are allowed.",
    ),
    (r"^Limites d'exécution invalides\.$", "Invalid execution limits."),
    (r"^Exécution annulée\.$", "Execution cancelled."),
    (r"^La requête a dépassé le délai de (.*) s\.$", r"The query exceeded the \1 s timeout."),
    (r"^Plus de (.*) lignes ; résultat refusé\.$", r"More than \1 rows; result refused."),
    (
        r"^Connexion occupée : délai d'attente dépassé\.$",
        "Connection busy: waiting time exceeded.",
    ),
    (r"^Erreur lors de l'exécution de la requête\.$", "Error while running the query."),
    (r"^Paramètre connection manquant\.$", "Missing connection parameter."),
    (r"^Champ (.*) manquant ou invalide\.$", r"Field \1 missing or invalid."),
    (r"^Le corps doit être un objet JSON\.$", "The body must be a JSON object."),
    (r"^Paramètre (.*) invalide : (.*)$", r"Invalid parameter \1: \2"),
    (r"^Paramètres schema et object requis\.$", "Parameters schema and object are required."),
    (r"^columns doit être une liste de chaînes\.$", "columns must be a list of strings."),
    (r"^Corps JSON invalide\.$", "Invalid JSON body."),
    (r"^Réponse vide du serveur Vertica\.$", "Empty response from the Vertica server."),
    (r"^Exécution inconnue ou déjà terminée\.$", "Unknown or already finished execution."),
    (r"^Cette exécution existe déjà\.$", "This execution already exists."),
    (r"^executionId requis en mode asynchrone\.$", "executionId is required in asynchronous mode."),
    (
        r"^Trop d'exécutions suivies en même temps\.$",
        "Too many executions are being tracked at the same time.",
    ),
    (
        r"^rows doit être un entier supérieur ou égal à 1\.$",
        "rows must be an integer greater than or equal to 1.",
    ),
    (
        r"^Aperçu limité à (.*) lignes \(demandé : (.*)\)\.$",
        r"Preview limited to \1 rows (requested: \2).",
    ),
    (r"^timeoutSeconds doit être un nombre > 0\.$", "timeoutSeconds must be a number > 0."),
    (
        r"^Timeout limité à (.*) s \(demandé : (.*)\)\.$",
        r"Timeout limited to \1 s (requested: \2).",
    ),
    (r"^executionId invalide\.$", "Invalid executionId."),
    (
        r"^offset doit être un entier supérieur ou égal à 0\.$",
        "offset must be an integer greater than or equal to 0.",
    ),
    (r"^Identifiant SQL vide\.$", "Empty SQL identifier."),
    (
        r"^Identifiant SQL invalide \(caractère nul\)\.$",
        "Invalid SQL identifier (null character).",
    ),
    (
        r"^limit doit être un entier supérieur ou égal à 1 \(ou null\)\.$",
        "limit must be an integer greater than or equal to 1 (or null).",
    ),
    (r"^Aucune colonne à sélectionner\.$", "No column to select."),
    (
        r"^Résultat limité à (.*) lignes \(demandé : (.*)\)\.$",
        r"Result limited to \1 rows (requested: \2).",
    ),
    (
        r"^Les statistiques ne portent que sur une requête SELECT ou WITH\.$",
        "Statistics only apply to a SELECT or WITH query.",
    ),
    (
        r"^Les requêtes de modification sont désactivées \(VEXP_SQL_ALLOW_WRITE=0\)\.$",
        "Modification queries are disabled (VEXP_SQL_ALLOW_WRITE=0).",
    ),
    (
        r"^Format de fichier non pris en charge "
        r"\(CSV, CSV compressé en gz, bz2 ou zst\)\.$",
        "Unsupported file format (CSV, gz, bz2 or zst compressed CSV).",
    ),
    (r"^Fichier introuvable\.$", "File not found."),
    (
        r"^Fichier trop gros : (.*) octets \(maximum : (.*)\)\.$",
        r"File too large: \1 bytes (maximum: \2).",
    ),
    (
        r"^Fichier illisible ou compressé de façon invalide\.$",
        "File unreadable or invalidly compressed.",
    ),
    (r"^Le fichier n'est pas encodé en UTF-8\.$", "The file is not UTF-8 encoded."),
    (r"^Le fichier est vide\.$", "The file is empty."),
    (r"^Fichier CSV illisible\.$", "Unreadable CSV file."),
    (r"^Trop de colonnes : (.*)\.$", r"Too many columns: \1."),
    (r"^Guillemet invalide\.$", "Invalid quote character."),
    (r"^Séparateur invalide\.$", "Invalid separator."),
    (r"^Caractère nul interdit\.$", "Null character not allowed."),
    (r"^Liste de colonnes invalide\.$", "Invalid column list."),
    (r"^Type de colonne non autorisé\.$", "Column type not allowed."),
    (r"^(\w+) doit être vrai ou faux\.$", r"\1 must be true or false."),
    (r"^mode doit valoir create ou append\.$", "mode must be create or append."),
    (r"^schema et table requis\.$", "schema and table are required."),
    (r"^Options de fichier invalides\.$", "Invalid file options."),
    (r"^Valeur NULL invalide\.$", "Invalid NULL value."),
    (r"^rejectMax invalide\.$", "Invalid rejectMax."),
    (
        r"^Le chargement de fichiers est désactivé \(VEXP_SQL_ALLOW_WRITE=0\)\.$",
        "File loading is disabled (VEXP_SQL_ALLOW_WRITE=0).",
    ),
    (
        r"^Ce chargement modifie la base : confirmation requise\.$",
        "This load modifies the database: confirmation required.",
    ),
    (
        r"^Un chargement exige la session d'écriture\.$",
        "A load requires the write session.",
    ),
    (r"^Champ path manquant ou invalide\.$", "Missing or invalid path field."),
    (r"^Chemin de fichier refusé\.$", "File path refused."),
    (
        r"^Jupyter ne donne pas accès aux fichiers du disque local\.$",
        "Jupyter does not give access to local disk files.",
    ),
    (
        r"^Cette requête modifie la base : confirmation requise\.$",
        "This query modifies the database: confirmation required.",
    ),
    (
        r"^Le résultat contient des noms de colonnes en double : renommez-les avec AS\.$",
        "The result contains duplicate column names: rename them with AS.",
    ),
    (r"^La requête SQL est vide\.$", "The SQL query is empty."),
    (
        r"^Requête trop longue \(plus de (.*) caractères\)\.$",
        r"Query too long (more than \1 characters).",
    ),
    (r"^La requête contient un caractère nul\.$", "The query contains a null character."),
    (
        r"^Une seule requête à la fois : sélectionnez une seule requête "
        r"\(ou placez le curseur dans celle à lancer\)\.$",
        "One query at a time: select a single query (or place the cursor in the one to run).",
    ),
    (r"^Aucune colonne à analyser\.$", "No column to analyze."),
    (r"^sampleRows invalide\.$", "Invalid sampleRows."),
    (r"^mode doit valoir « sample » ou « full »\.$", "mode must be “sample” or “full”."),
    (
        r"^sampleRows doit être un entier supérieur ou égal à 1\.$",
        "sampleRows must be an integer greater than or equal to 1.",
    ),
    (
        r"^Échantillon limité à (.*) lignes \(demandé : (.*)\)\.$",
        r"Sample limited to \1 rows (requested: \2).",
    ),
    (
        r"^Le mode complet exige une confirmation explicite \(confirm: true\)\.$",
        "Full mode requires explicit confirmation (confirm: true).",
    ),
    (
        r"^Les statistiques ont dépassé le délai de (.*) s\.$",
        r"The statistics exceeded the \1 s timeout.",
    ),
    # Messages d'achevement d'une modification (lot 8).
    (r"^(\d+) ligne\(s\) affectée\(s\)\.$", r"\1 row(s) affected."),
    (r"^Instruction exécutée\.$", "Statement executed."),
]
# Messages par cause (D-113) : une regle par cle commune de ``causes.py``.
_RAW_RULES += [(f"^{re.escape(MESSAGES_FR[key])}$", MESSAGES_EN[key]) for key in MESSAGES_FR]

_RULES = [(re.compile(p, re.S), t) for p, t in _RAW_RULES]


def translate(message: str, language: str | None) -> str:
    """Message en anglais pour une langue non francaise, si la traduction est connue.

    Les messages du serveur n'existent qu'en francais et en anglais : l'allemand, l'espagnol et
    l'italien (D-138) retombent sur l'anglais, qui reste plus lisible que le francais.
    """
    if language not in NON_FRENCH_LANGUAGES:
        return message
    for pattern, template in _RULES:
        match = pattern.match(message)
        if match:
            return template(match) if callable(template) else match.expand(template)
    return message


def has_translation(message: str) -> bool:
    return translate(message, "en") != message
