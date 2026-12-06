#!/usr/bin/env python3
"""Genere les schemas (SVG) de la documentation : docs/schemas/*.svg.

Usage : python tools/build_schemas.py [--check]

Les schemas sont des dessins vectoriels sans dependance ni reseau, relus par un humain dans
`docs/synthese.md`. Les modifier = modifier ce script puis le relancer ; `--check` echoue si un
fichier du depot differe de ce que le script produit (inclus dans `jlpm check` et dans pytest).
"""

from __future__ import annotations

import argparse
import html
import pathlib
import sys
from collections.abc import Callable

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "schemas"

FONT = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"
INK = "#1f2937"
MUTED = "#4b5563"
PALETTE: dict[str, tuple[str, str]] = {  # nom -> (remplissage, contour)
    "blue": ("#dbeafe", "#2563eb"),
    "green": ("#dcfce7", "#16a34a"),
    "amber": ("#fef3c7", "#d97706"),
    "red": ("#fee2e2", "#dc2626"),
    "purple": ("#ede9fe", "#7c3aed"),
    "gray": ("#f3f4f6", "#6b7280"),
    "white": ("#ffffff", "#9ca3af"),
}


class Svg:
    """Petit constructeur de dessins : boites, fleches, textes. Tout est en coordonnees absolues."""

    def __init__(self, width: int, height: int, title: str, desc: str) -> None:
        self.w, self.h, self.title, self.desc = width, height, title, desc
        self.items: list[str] = []

    # -- primitives ----------------------------------------------------------------------
    def text(
        self,
        x: float,
        y: float,
        content: str,
        *,
        size: int = 12,
        bold: bool = False,
        color: str = INK,
        anchor: str = "start",
        italic: bool = False,
    ) -> None:
        weight = ' font-weight="700"' if bold else ""
        style = ' font-style="italic"' if italic else ""
        self.items.append(
            f'<text x="{x:g}" y="{y:g}" font-size="{size}" fill="{color}" '
            f'text-anchor="{anchor}"{weight}{style}>{html.escape(content, quote=False)}</text>'
        )

    def rect(
        self,
        x: float,
        y: float,
        w: float,
        h: float,
        kind: str = "white",
        *,
        radius: int = 8,
        dashed: bool = False,
        stroke_width: float = 1.5,
        opacity: float = 1.0,
    ) -> None:
        fill, stroke = PALETTE[kind]
        dash = ' stroke-dasharray="6 4"' if dashed else ""
        self.items.append(
            f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="{radius}" '
            f'fill="{fill}" fill-opacity="{opacity:g}" stroke="{stroke}" '
            f'stroke-width="{stroke_width:g}"{dash}/>'
        )

    def box(
        self,
        x: float,
        y: float,
        w: float,
        h: float,
        title: str,
        lines: list[str] | None = None,
        kind: str = "gray",
        *,
        align: str = "center",
        dashed: bool = False,
        size: int = 12,
    ) -> None:
        """Boite avec un titre en gras puis des lignes de texte (une ligne = un element)."""
        self.rect(x, y, w, h, kind, dashed=dashed)
        lines = lines or []
        block = (1 + len(lines)) * (size + 5)
        top = y + (h - block) / 2 + size
        cx = x + w / 2 if align == "center" else x + 12
        anchor = "middle" if align == "center" else "start"
        self.text(cx, top, title, size=size + 1, bold=True, anchor=anchor)
        for i, line in enumerate(lines):
            self.text(cx, top + (i + 1) * (size + 5), line, size=size, color=MUTED, anchor=anchor)

    def panel(self, x: float, y: float, w: float, h: float, title: str, kind: str = "gray") -> None:
        """Zone de regroupement : fond clair, titre en haut a gauche."""
        self.rect(x, y, w, h, kind, radius=12, stroke_width=1.2, opacity=0.45)
        self.text(x + 14, y + 22, title, size=13, bold=True, color=PALETTE[kind][1])

    def arrow(
        self,
        points: list[tuple[float, float]],
        *,
        label: str | None = None,
        dashed: bool = False,
        color: str = "#374151",
        label_at: int = 0,
        label_dy: float = -6,
    ) -> None:
        d = "M " + " L ".join(f"{px:g} {py:g}" for px, py in points)
        dash = ' stroke-dasharray="6 4"' if dashed else ""
        self.items.append(
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="1.6"{dash} '
            f'marker-end="url(#fleche)"/>'
        )
        if label:
            (x1, y1), (x2, y2) = points[label_at], points[label_at + 1]
            mx, my = (x1 + x2) / 2, (y1 + y2) / 2 + label_dy
            width = 6.4 * len(label) + 10
            self.items.append(
                f'<rect x="{mx - width / 2:g}" y="{my - 12:g}" width="{width:g}" height="16" '
                f'rx="4" fill="#ffffff" fill-opacity="0.92"/>'
            )
            self.text(mx, my, label, size=11, color=MUTED, anchor="middle")

    def line(self, x1: float, y1: float, x2: float, y2: float, *, color: str = "#9ca3af") -> None:
        self.items.append(
            f'<line x1="{x1:g}" y1="{y1:g}" x2="{x2:g}" y2="{y2:g}" stroke="{color}" stroke-width="1"/>'
        )

    # -- rendu ---------------------------------------------------------------------------
    def render(self) -> str:
        head = (
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" '
            f'viewBox="0 0 {self.w} {self.h}" role="img" aria-labelledby="t d" '
            f'font-family="{FONT}">\n'
            f'<title id="t">{html.escape(self.title, quote=False)}</title>\n'
            f'<desc id="d">{html.escape(self.desc, quote=False)}</desc>\n'
            '<defs><marker id="fleche" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" '
            'markerHeight="8" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" '
            'fill="#374151"/></marker></defs>\n'
            f'<rect width="{self.w}" height="{self.h}" fill="#ffffff"/>\n'
        )
        return head + "\n".join(self.items) + "\n</svg>\n"


# ====================================================================================== dessins
def architecture() -> Svg:
    s = Svg(
        1000,
        600,
        "Architecture de l'extension",
        "Le navigateur parle en REST au serveur Jupyter, qui parle à Vertica ; les secrets restent côté serveur.",
    )
    s.text(500, 30, "Architecture : qui parle à qui", size=18, bold=True, anchor="middle")

    s.panel(20, 55, 290, 420, "Navigateur (JupyterLab 4)", "blue")
    s.box(40, 90, 250, 66, "Panneau « Vertica »", ["arbre, recherche, état du catalogue"], "white")
    s.box(40, 170, 250, 66, "Onglets d'objet", ["aperçu et statistiques d'une table"], "white")
    s.box(40, 250, 250, 66, "Éditeur SQL", ["requêtes, résultat, historique"], "white")
    s.box(
        40,
        330,
        250,
        66,
        "Boîte d'authentification",
        ["login et mot de passe, jamais gardés"],
        "white",
    )
    s.text(
        165,
        432,
        "Aucun secret ne reste ici",
        size=12,
        italic=True,
        color="#2563eb",
        anchor="middle",
    )
    s.text(
        165,
        452,
        "Requêtes limitées au serveur Jupyter",
        size=12,
        italic=True,
        color="#2563eb",
        anchor="middle",
    )

    s.panel(375, 55, 330, 420, "Serveur JupyterLab (Python)", "green")
    s.box(
        395,
        90,
        290,
        54,
        "Routes REST /vertica-explorer/api",
        ["session Jupyter + XSRF obligatoires"],
        "white",
    )
    s.box(
        395,
        156,
        290,
        54,
        "Connexions et sessions",
        ["sessions séparées : lecture, écriture, catalogue"],
        "white",
    )
    s.box(395, 222, 290, 54, "Catalogue et son cache", ["schémas, tables, vues, colonnes"], "white")
    s.box(395, 288, 290, 54, "Exécution bornée", ["lignes, temps, annulation"], "white")
    s.box(395, 354, 290, 54, "Authentification", ["sonde, Kerberos, LDAP"], "white")
    s.box(395, 420, 290, 44, "Blocage de l'accès à Internet", [], "red")

    s.panel(770, 55, 210, 200, "Vertica", "purple")
    s.box(785, 90, 180, 66, "Catalogue", ["v_catalog"], "white")
    s.box(785, 168, 180, 66, "Données", ["tables et vues"], "white")

    s.box(
        770,
        285,
        210,
        80,
        "Fichier de connexions",
        ["format VerticaPy, lecture seule", "variables d'environnement"],
        "amber",
    )
    s.box(
        770,
        385,
        210,
        80,
        "Disque du serveur",
        ["CSV et scripts .sql", "historique des requêtes"],
        "gray",
    )

    s.arrow([(290, 123), (375, 123)], label="REST / JSON", label_dy=-8)
    s.arrow([(375, 150), (290, 150)], dashed=True)
    s.arrow([(705, 175), (770, 175)], label="vertica-python", label_dy=-8)
    s.arrow(
        [(770, 325), (730, 325), (730, 190), (705, 190)],
        dashed=True,
        label="noms et options",
        label_at=0,
        label_dy=-6,
    )
    s.arrow([(705, 440), (770, 440)], dashed=True, label="écrit", label_dy=-8)

    s.rect(20, 495, 960, 82, "white", radius=10, stroke_width=1)
    s.text(40, 520, "À retenir", size=13, bold=True)
    s.text(
        40,
        543,
        "• Le navigateur envoie des intentions (« colonnes de s.t »), le serveur construit et exécute le SQL.",
        size=12,
        color=MUTED,
    )
    s.text(
        40,
        562,
        "• Exception : l'éditeur SQL exécute le SQL saisi (lectures en lecture seule, modifications confirmées).",
        size=12,
        color=MUTED,
    )
    return s


def panneau() -> Svg:
    s = Svg(
        1000,
        640,
        "Le panneau de gauche",
        "Maquette du panneau Vertica : en-tête, connexion, état du catalogue, recherche, arbre, et menu contextuel par thèmes.",
    )
    s.text(
        500, 30, "Le panneau de gauche et son menu contextuel", size=18, bold=True, anchor="middle"
    )

    # Maquette du panneau
    x0, y0 = 30, 55
    s.rect(x0, y0, 300, 560, "white", radius=10)
    s.rect(x0, y0, 300, 34, "gray", radius=10)
    s.text(x0 + 14, y0 + 22, "Vertica", size=13, bold=True)
    for i, label in enumerate(["SQL", "⟳", "⋯", "?"]):
        bx = x0 + 150 + i * 36
        s.rect(bx, y0 + 6, 30, 22, "white", radius=5, stroke_width=1)
        s.text(bx + 15, y0 + 22, label, size=12, anchor="middle")
    s.text(x0 + 14, y0 + 62, "Connexion", size=11, color=MUTED)
    s.rect(x0 + 14, y0 + 68, 272, 26, "white", radius=5, stroke_width=1)
    s.text(x0 + 24, y0 + 86, "prod  ▾", size=12)
    s.text(
        x0 + 14,
        y0 + 114,
        "Catalogue à jour · chargé à 10:42 · 4 200 objets",
        size=11,
        color="#16a34a",
    )
    s.rect(x0 + 14, y0 + 124, 272, 26, "white", radius=5, stroke_width=1)
    s.text(x0 + 24, y0 + 142, "Rechercher dans l'arbre", size=12, color="#9ca3af")
    s.text(x0 + 14, y0 + 170, "Filtrer sur", size=11, color=MUTED)
    s.rect(x0 + 14, y0 + 176, 130, 24, "white", radius=5, stroke_width=1)
    s.text(x0 + 24, y0 + 193, "Tout  ▾", size=12)
    s.rect(x0 + 156, y0 + 176, 130, 24, "blue", radius=12, stroke_width=1)
    s.text(x0 + 168, y0 + 193, "Schéma : ventes  ✕", size=11)
    rows = [
        (0, "▾  public", "gray"),
        (1, "▸  clients  (table)", "white"),
        (1, "▾  commandes  (table)", "blue"),
        (2, "id  · int", "white"),
        (2, "client_id  · int", "white"),
        (1, "▸  v_clients  (vue)", "white"),
        (0, "▸  ventes", "white"),
        (0, "▸  stock", "white"),
    ]
    ry = y0 + 222
    for depth, label, kind in rows:
        s.rect(x0 + 8, ry, 284, 24, kind, radius=4, stroke_width=0.8)
        s.text(x0 + 18 + depth * 16, ry + 17, label, size=12)
        ry += 28
    s.text(
        x0 + 150,
        y0 + 540,
        "Chargement à la demande, pagination « Charger plus »",
        size=11,
        color=MUTED,
        anchor="middle",
    )

    # Menu contextuel
    mx, my = 390, 150
    s.text(mx, my - 14, "Clic droit sur une table ou un schéma", size=13, bold=True)
    s.rect(mx, my, 250, 262, "white", radius=8)
    groups = [
        ("Copier", ["Copier le nom", "Copier le nom avec schéma"], "blue"),
        ("Insérer et générer", ["Insérer le nom", "Générer un SELECT"], "green"),
        ("Explorer", ["Prévisualiser", "Statistiques", "Requête SQL"], "amber"),
        ("Filtrer", ["Limiter le filtre à ce schéma"], "purple"),
    ]
    yy = my + 8
    for title, items, kind in groups:
        h = 6 + 22 * len(items)
        s.rect(mx + 6, yy, 238, h, kind, radius=5, stroke_width=0.8, opacity=0.7)
        for i, item in enumerate(items):
            s.text(mx + 16, yy + 18 + i * 22, item, size=12)
        s.text(mx + 242, yy + 14, title, size=10, color=MUTED, anchor="end", italic=True)
        yy += h + 6
    s.rect(mx + 6, yy, 238, 28, "red", radius=5, stroke_width=0.8, opacity=0.6)
    s.text(mx + 16, yy + 19, "Actualiser ce schéma  (sur un schéma)", size=12)
    s.text(mx + 242, yy + 12, "Catalogue", size=10, color=MUTED, anchor="end", italic=True)

    # Légende
    lx = 680
    s.text(lx, 90, "Repères", size=14, bold=True)
    notes = [
        (
            "En-tête",
            "SQL ouvre l'éditeur ; ⟳ vide et relit le",
            "catalogue ; ⋯ reconnecte ; ? ouvre l'aide.",
        ),
        (
            "État du catalogue",
            "Chargé, en cours, ou en erreur ; sert à",
            "comprendre pourquoi des suggestions manquent.",
        ),
        (
            "Portée du filtre",
            "« Tout » ou un seul type ; le schéma ciblé",
            "s'affiche en pastille, la croix le retire.",
        ),
        (
            "Arbre",
            "Double-clic : aperçu d'une table ou d'une vue,",
            "insertion du nom pour un schéma ou une colonne.",
        ),
        (
            "Menu contextuel",
            "Cinq thèmes : copier, insérer et générer,",
            "explorer, filtrer, catalogue.",
        ),
        (
            "Insertion",
            "Le nom va dans le notebook ou la fenêtre SQL",
            "active, nulle part ailleurs.",
        ),
    ]
    ny = 118
    for title, l1, l2 in notes:
        s.text(lx, ny, title, size=12, bold=True)
        s.text(lx, ny + 17, l1, size=11, color=MUTED)
        s.text(lx, ny + 32, l2, size=11, color=MUTED)
        ny += 66
    return s


def authentification() -> Svg:
    s = Svg(
        1000,
        700,
        "Authentification Kerberos et LDAP",
        "Quand la connexion est refusée, la boîte demande login et mot de passe ; une sonde choisit Kerberos, LDAP ou les deux ; un seul essai par méthode.",
    )
    s.text(
        500,
        30,
        "Authentification : Kerberos puis LDAP, un seul essai par méthode",
        size=18,
        bold=True,
        anchor="middle",
    )

    s.box(350, 50, 300, 46, "La connexion est refusée", ["AUTH_FAILED"], "red")
    s.box(
        350,
        118,
        300,
        56,
        "Boîte « S'authentifier »",
        ["login (kerberos_user_name, sinon le dernier)", "+ mot de passe, jamais gardé"],
        "blue",
    )
    s.box(
        350,
        196,
        300,
        56,
        "Sonde : que demande Vertica ?",
        ["première demande d'authentification,", "aucun mot de passe envoyé"],
        "gray",
    )
    s.arrow([(500, 96), (500, 118)])
    s.arrow([(500, 174), (500, 196)])

    # branches de la sonde
    s.box(20, 300, 190, 60, "Kerberos exigé", ["→ Kerberos seul"], "green")
    s.box(230, 300, 190, 60, "Mot de passe exigé", ["→ LDAP seul"], "amber")
    s.box(440, 300, 190, 60, "Rien exigé", ["→ connexion normale"], "white")
    s.box(650, 300, 150, 60, "OAuth", ["→ message clair"], "white")
    s.box(820, 300, 160, 60, "Réponse inconnue", ["→ Kerberos puis LDAP"], "purple")
    for cx in (115, 325, 535, 725, 900):
        s.arrow([(500, 252), (cx, 300)])

    # chaîne Kerberos
    s.panel(20, 395, 590, 255, "Kerberos", "green")
    s.box(40, 430, 170, 56, "krb5.conf et module", ["présents ? (KRB5_CONFIG)"], "white")
    s.box(240, 430, 170, 56, "Ticket valide ?", ["klist, principal + domaine"], "white")
    s.box(440, 430, 150, 56, "Connexion", ["avec le ticket"], "green")
    s.arrow([(210, 458), (240, 458)], label="oui", label_dy=-8)
    s.arrow([(410, 458), (440, 458)], label="oui", label_dy=-8)
    s.box(
        240,
        520,
        170,
        56,
        "kinit",
        ["mot de passe sur l'entrée", "standard, jamais en argument"],
        "white",
    )
    s.arrow([(325, 486), (325, 520)], label="non", label_dy=-4)
    s.arrow([(410, 548), (515, 548), (515, 486)], label="ok", label_at=0, label_dy=-8)
    s.box(40, 520, 170, 56, "Module ou krb5.conf absent", ["→ on passe à LDAP"], "gray")
    s.arrow([(125, 486), (125, 520)], label="non", label_dy=-4)
    s.box(
        240,
        592,
        340,
        50,
        "Mot de passe refusé : on s'arrête, on redemande",
        ["KDC injoignable, service inconnu : LDAP"],
        "amber",
    )
    s.arrow([(325, 576), (325, 592)])

    # LDAP
    s.panel(640, 395, 340, 255, "LDAP (mot de passe)", "amber")
    s.box(660, 430, 300, 56, "Connexion avec login + mot de passe", ["un seul essai"], "white")
    s.box(660, 530, 92, 90, "Accepté", ["connexion", "ouverte"], "green", size=11)
    s.box(762, 530, 92, 90, "Refusé", ["on s'arrête,", "on redemande"], "red", size=11)
    s.box(864, 530, 96, 90, "Réseau coupé", ["pas un refus :", "autre message"], "gray", size=11)
    s.arrow([(706, 486), (706, 530)])
    s.arrow([(808, 486), (808, 530)])
    s.arrow([(912, 486), (912, 530)])

    s.text(
        500,
        678,
        "Le mot de passe n'est ni conservé, ni journalisé, ni renvoyé ; avertissement si la connexion n'est pas chiffrée.",
        size=12,
        italic=True,
        color=MUTED,
        anchor="middle",
    )
    return s


def cache_cycle() -> Svg:
    s = Svg(
        1000,
        520,
        "Vie du cache du catalogue",
        "Le cache est vide au démarrage, se remplit au premier besoin, vit 24 heures, et peut être actualisé en entier ou par schéma.",
    )
    s.text(
        500, 30, "Vie du cache du catalogue (par connexion)", size=18, bold=True, anchor="middle"
    )

    s.box(20, 110, 140, 70, "Absent", ["démarrage du serveur", "ou cache expiré"], "gray")
    s.box(
        240,
        110,
        170,
        70,
        "Objets en cours",
        ["schémas, tables, vues", "(requêtes v_catalog)"],
        "amber",
    )
    s.box(
        450, 110, 170, 70, "Objets prêts", ["l'arbre et la recherche", "d'objets répondent"], "blue"
    )
    s.box(
        660,
        110,
        170,
        70,
        "Colonnes du schéma",
        ["lues à l'ouverture d'un", "schéma, jamais en bloc"],
        "amber",
    )
    s.box(870, 110, 110, 70, "Prêt", ["valable 24 h"], "green")
    s.arrow([(160, 145), (240, 145)], label="1er besoin", label_dy=-8)
    s.arrow([(410, 145), (450, 145)])
    s.arrow([(620, 145), (660, 145)])
    s.arrow([(830, 145), (870, 145)])

    # expiration
    s.arrow(
        [(925, 110), (925, 70), (90, 70), (90, 110)],
        dashed=True,
        label="après 24 h, au prochain accès",
        label_at=1,
        label_dy=-6,
    )

    # actualisations
    s.panel(30, 230, 940, 250, "Trois façons de relire", "blue")
    s.box(
        50,
        270,
        290,
        90,
        "⟳ de l'en-tête",
        ["POST connections/<nom>/catalog/refresh", "tout est jeté puis relu"],
        "white",
    )
    s.box(
        355,
        270,
        290,
        90,
        "« Actualiser ce schéma »",
        ["POST …/schemas/<s>/catalog/refresh", "seul ce schéma est relu"],
        "white",
    )
    s.box(
        660,
        270,
        290,
        90,
        "Expiration (24 h)",
        ["automatique, au prochain accès", "pas de minuterie"],
        "white",
    )
    s.text(
        50,
        395,
        "Dans les deux premiers cas, le navigateur vide aussi ses caches d'auto-complétion",
        size=12,
        color=MUTED,
    )
    s.text(
        50,
        413,
        "et recharge l'arbre. Le cache n'est jamais écrit sur disque : un redémarrage du serveur le vide.",
        size=12,
        color=MUTED,
    )
    s.text(
        50,
        441,
        "Une erreur de chargement jette l'entrée : le prochain appel réessaie.",
        size=12,
        color=MUTED,
    )
    s.text(
        50,
        459,
        "La ligne d'état sous la connexion suit ces états (relue toutes les 2 s pendant un chargement).",
        size=12,
        color=MUTED,
    )
    return s


def cache_besoins() -> Svg:
    s = Svg(
        1000,
        470,
        "Ce que chaque action attend du cache",
        "Tableau : les actions de l'arbre, de la recherche, du SQL et des fichiers, et ce qu'elles attendent du cache.",
    )
    s.text(500, 30, "Ce que chaque action attend du cache", size=18, bold=True, anchor="middle")
    cols = [
        ("Objets", 510),
        ("Colonnes du schéma", 645),
        ("Toutes les colonnes", 785),
        ("Requête directe", 915),
    ]
    for label, cx in cols:
        s.text(cx, 72, label, size=12, bold=True, anchor="middle")
    s.line(20, 82, 980, 82)
    rows = [
        ("Arbre : schémas, tables et vues", [1, 0, 0, 0]),
        ("Recherche d'objets par nom", [1, 0, 0, 0]),
        ("Colonnes d'une table ou d'une vue", [1, 1, 0, 0]),
        ("Recherche de colonnes dans un schéma", [1, 1, 0, 0]),
        ("Générer un SELECT, aperçu, statistiques", [1, 1, 0, 0]),
        ("Auto-complétion (tables et colonnes)", [1, 1, 0, 0]),
        ("Recherche de colonnes dans tous les schémas", [1, 0, 1, 0]),
        ("Fiche d'objet (type, table temporaire, création)", [1, 0, 0, 1]),
        ("Estimation de la taille (sur demande)", [0, 0, 0, 1]),
    ]
    y = 110
    for label, marks in rows:
        s.text(30, y, label, size=12)
        for (_, cx), mark in zip(cols, marks, strict=True):
            if mark:
                s.rect(cx - 14, y - 15, 28, 22, "green", radius=6, stroke_width=1)
                s.text(cx, y + 1, "✓", size=14, bold=True, color="#16a34a", anchor="middle")
        s.line(20, y + 14, 980, y + 14, color="#e5e7eb")
        y += 38
    s.text(
        30,
        y + 12,
        "Les colonnes d'un schéma n'attendent pas celles des autres schémas ; toutes passent toutefois par la même file que les requêtes.",
        size=12,
        color=MUTED,
    )
    s.text(
        30,
        y + 30,
        "Les projections (v_monitor) ne sont jamais dans le cache : l'estimation se fait à votre demande.",
        size=12,
        color=MUTED,
    )
    return s


def requetes() -> Svg:
    s = Svg(
        1000,
        600,
        "Comment une requête est exécutée",
        "Aperçu et statistiques passent par un SQL construit par le serveur ; l'éditeur exécute le SQL saisi, en lecture seule, ou avec confirmation pour une modification.",
    )
    s.text(500, 30, "Comment une requête est exécutée", size=18, bold=True, anchor="middle")

    s.panel(20, 55, 460, 400, "Aperçu, statistiques, SELECT généré", "blue")
    s.box(
        40,
        95,
        420,
        50,
        "Le navigateur envoie une intention",
        ["« aperçu de s.t, 100 lignes »"],
        "white",
    )
    s.box(
        40,
        175,
        420,
        70,
        "Le serveur construit le SQL",
        ["noms revalidés dans le catalogue,", "quotés ; valeurs en paramètres liés"],
        "white",
    )
    s.box(
        40,
        275,
        420,
        70,
        "Exécution bornée et annulable",
        [
            "limite de lignes et de temps (côté serveur aussi),",
            "une requête à la fois par voie ; le catalogue a la sienne",
        ],
        "white",
    )
    s.box(40, 375, 420, 56, "Session en lecture seule", ["SET SESSION … READ ONLY"], "green")
    s.arrow([(250, 145), (250, 175)])
    s.arrow([(250, 245), (250, 275)])
    s.arrow([(250, 345), (250, 375)])

    s.panel(520, 55, 460, 400, "Éditeur SQL", "amber")
    s.box(
        540,
        95,
        420,
        50,
        "Une ou plusieurs requêtes séparées par « ; »",
        ["Ctrl+Entrée : sélection, sinon requête du curseur"],
        "white",
    )
    s.box(
        540,
        175,
        420,
        56,
        "Analyse : lecture ou modification ?",
        ["une seule instruction par exécution"],
        "white",
    )
    s.arrow([(750, 145), (750, 175)])
    s.box(
        540,
        275,
        200,
        70,
        "Lecture",
        ["session en lecture seule", "même bornes que l'aperçu"],
        "green",
    )
    s.box(
        760,
        275,
        200,
        70,
        "Modification",
        ["confirmation à chaque fois", "session d'écriture distincte"],
        "red",
    )
    s.arrow([(750, 231), (640, 275)])
    s.arrow([(750, 231), (860, 275)])
    s.box(
        540,
        375,
        420,
        56,
        "Interdiction possible",
        ["VEXP_SQL_ALLOW_WRITE=0 : lecture seule stricte"],
        "gray",
    )
    s.arrow([(860, 345), (860, 375)], dashed=True)

    s.box(
        20,
        485,
        960,
        90,
        "Résultat",
        [
            "tableau avec filtre et tri sur les lignes chargées (l'échantillon) ; statistiques ; export CSV ;",
            "scripts .sql et historique (texte seulement) écrits dans le répertoire courant du serveur",
        ],
        "white",
    )
    s.arrow([(250, 455), (250, 485)])
    s.arrow([(750, 455), (750, 485)])
    return s


def securite() -> Svg:
    s = Svg(
        1000,
        560,
        "Les garde-fous",
        "Cinq garde-fous empilés : aucun secret au navigateur, lecture seule, requêtes bornées, noms quotés, pas d'accès à Internet.",
    )
    s.text(500, 30, "Les cinq garde-fous", size=18, bold=True, anchor="middle")
    bands = [
        (
            "1  Aucun secret au navigateur ni dans les journaux",
            "mot de passe, jeton, ticket : jamais renvoyés ; le mot de passe de la boîte n'est pas gardé",
            "red",
        ),
        (
            "2  Lecture seule par défaut",
            "sessions en lecture seule ; modification = éditeur SQL, confirmée, session séparée",
            "amber",
        ),
        (
            "3  Tout est borné et annulable",
            "lignes, temps, taille d'échantillon : plafonds côté serveur, le navigateur ne les contourne pas",
            "blue",
        ),
        (
            "4  Noms quotés, valeurs liées",
            "un nom du navigateur est revalidé dans le catalogue puis quoté ; jamais de SQL concaténé",
            "purple",
        ),
        (
            "5  Aucune connexion vers Internet",
            "code vérifié par un test ; serveur : adresses publiques refusées ; navigateur : requêtes limitées au serveur Jupyter, les autres signalées",
            "green",
        ),
    ]
    y = 55
    for title, desc, kind in bands:
        s.rect(20, y, 960, 72, kind, radius=10, opacity=0.6)
        s.text(40, y + 30, title, size=15, bold=True)
        s.text(40, y + 54, desc, size=12, color=MUTED)
        y += 84
    s.text(
        20,
        y + 14,
        "Limites du garde-fou 5 : le serveur ne couvre pas les noyaux ni les autres processus du poste ; le navigateur signale sans bloquer (pare-feu et",
        size=12,
        italic=True,
        color=MUTED,
    )
    s.text(
        20,
        y + 32,
        "miroirs internes restent nécessaires). Détail : docs/securite-reseau.md.",
        size=12,
        italic=True,
        color=MUTED,
    )
    return s


def lots() -> Svg:
    s = Svg(
        1000,
        560,
        "Carte des lots",
        "Les quinze lots de l'extension, regroupés par thème, avec leur dépendance principale.",
    )
    s.text(
        500,
        30,
        "Carte des lots (une fiche par lot dans specs/)",
        size=18,
        bold=True,
        anchor="middle",
    )

    def lot(x: float, y: float, n: int, label: str, kind: str) -> None:
        s.rect(x, y, 150, 52, kind, radius=8, stroke_width=1.3)
        s.text(x + 10, y + 21, f"Lot {n}", size=12, bold=True)
        s.text(x + 10, y + 39, label, size=11, color=MUTED)

    s.panel(20, 55, 230, 130, "Socle", "gray")
    lot(40, 90, 0, "extension, langues, aides", "green")
    s.panel(20, 205, 230, 190, "Backend", "blue")
    lot(40, 240, 1, "connexions", "amber")
    lot(40, 310, 2, "catalogue (+ cache)", "green")
    s.panel(280, 55, 330, 340, "Panneau et données", "green")
    lot(295, 90, 3, "arbre", "green")
    lot(295, 160, 4, "copie et insertion", "green")
    lot(295, 230, 5, "génération de SELECT", "green")
    lot(295, 300, 6, "aperçu des données", "green")
    lot(455, 160, 7, "statistiques", "green")
    s.panel(640, 55, 340, 340, "Éditeur SQL et fichiers", "amber")
    lot(655, 90, 8, "éditeur SQL", "amber")
    lot(655, 160, 9, "fichiers, CSV, historique", "amber")
    lot(655, 230, 11, "filtres, tris, requêtes", "amber")
    lot(655, 300, 13, "complétion, jointures", "amber")
    lot(815, 90, 10, "zones cliquables", "amber")
    s.panel(20, 415, 460, 120, "Interface", "purple")
    lot(40, 458, 12, "audit UX, refonte", "amber")
    s.panel(500, 415, 480, 120, "Accès", "red")
    lot(520, 458, 14, "Kerberos et LDAP", "amber")

    s.rect(720, 466, 14, 14, "green", radius=3, stroke_width=1)
    s.text(742, 478, "livré et validé", size=11, color=MUTED)
    s.rect(720, 490, 14, 14, "amber", radius=3, stroke_width=1)
    s.text(742, 502, "livré, à valider sur votre Vertica", size=11, color=MUTED)
    s.text(
        500,
        548,
        "Chaque lot : fiche → tests (CA) → code → documentation → décision consignée.",
        size=12,
        italic=True,
        color=MUTED,
        anchor="middle",
    )
    return s


def documentation() -> Svg:
    s = Svg(
        1000,
        560,
        "Carte de la documentation",
        "Le point d'entrée est docs/synthese.md ; il renvoie vers les documents de référence, les fiches de lot, le suivi et l'exploitation.",
    )
    s.text(500, 30, "Où trouver quoi", size=18, bold=True, anchor="middle")
    s.box(380, 55, 240, 56, "docs/synthese.md", ["le point d'entrée, avec les schémas"], "blue")

    s.panel(20, 150, 230, 340, "Comprendre", "blue")
    s.box(35, 185, 200, 50, "00-vision.md", ["pourquoi, pour qui"], "white")
    s.box(35, 250, 200, 50, "01-architecture.md", ["composants, routes REST"], "white")
    s.box(35, 315, 200, 50, "02-regles-transverses.md", ["règles RT-xx"], "white")
    s.box(35, 380, 200, 50, "cache-catalogue.md", ["le cache en détail"], "white")
    s.box(35, 442, 200, 38, "03-strategie-tests.md", [], "white")

    s.panel(270, 150, 230, 340, "Spécifier", "green")
    s.box(285, 185, 200, 50, "specs/lot-NN-*.md", ["une fiche par lot"], "white")
    s.box(285, 250, 200, 50, "exploration-catalogue.md", ["ce que Vertica renvoie"], "white")
    s.box(285, 315, 200, 50, "securite-reseau.md", ["aucun flux vers Internet"], "white")
    s.box(285, 380, 200, 50, "dependances.md", ["bibliothèques et pourquoi"], "white")

    s.panel(520, 150, 230, 340, "Suivre", "amber")
    s.box(535, 185, 200, 50, "A-TESTER.md", ["ce que vous devez valider"], "white")
    s.box(535, 250, 200, 50, "questions-ouvertes.md", ["ce qui reste à trancher"], "white")
    s.box(535, 315, 200, 50, "problemes-interface.md", ["retours à corriger"], "white")
    s.box(535, 380, 200, 50, "decisions.md", ["le journal, daté"], "white")
    s.box(535, 442, 200, 38, "CHANGELOG.md", [], "white")

    s.panel(770, 150, 210, 340, "Installer et publier", "purple")
    s.box(785, 185, 180, 50, "installation.md", ["pour l'utilisateur"], "white")
    s.box(785, 250, 180, 50, "paquet-hors-ligne.md", ["sans Internet"], "white")
    s.box(785, 315, 180, 50, "RELEASE.md", ["publier une version"], "white")
    s.box(785, 380, 180, 50, "CONTRIBUTING.md", ["développer"], "white")
    s.box(785, 442, 180, 38, "AGENTS.md", [], "white")

    for cx in (135, 385, 635, 875):
        s.arrow([(500, 111), (cx, 150)])
    s.text(
        500,
        520,
        "docs/archives/ : audit UX et refonte graphique (terminés, gardés pour mémoire).",
        size=12,
        italic=True,
        color=MUTED,
        anchor="middle",
    )
    s.text(
        500,
        540,
        "Méthode : la spécification fait foi (fiche → tests → code → documentation → décision).",
        size=12,
        italic=True,
        color=MUTED,
        anchor="middle",
    )
    return s


DIAGRAMS: dict[str, Callable[[], Svg]] = {
    "architecture": architecture,
    "panneau": panneau,
    "authentification": authentification,
    "cache-cycle": cache_cycle,
    "cache-besoins": cache_besoins,
    "requetes": requetes,
    "securite": securite,
    "lots": lots,
    "documentation": documentation,
}


def render_all() -> dict[pathlib.Path, str]:
    return {OUT / f"{name}.svg": build().render() for name, build in DIAGRAMS.items()}


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="échoue si un schéma n'est pas à jour")
    args = parser.parse_args(argv)
    expected = render_all()
    if args.check:
        stale = [
            p.name
            for p, text in expected.items()
            if not p.exists() or p.read_text(encoding="utf-8") != text
        ]
        extra = sorted(p.name for p in OUT.glob("*.svg") if p not in expected)
        if stale or extra:
            print(
                f"Schémas à régénérer (python tools/build_schemas.py) : {stale}, en trop : {extra}"
            )
            return 1
        print("Schémas à jour.")
        return 0
    OUT.mkdir(parents=True, exist_ok=True)
    for path, text in expected.items():
        path.write_text(text, encoding="utf-8")
        print(f"Écrit : {path.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
