"""Tests du lot 20 : colonnes du catalogue stockees de facon compacte, lues au fil de l'eau."""

from __future__ import annotations

import random

import pytest

from jupyterlab_vertica_explorer import execution
from jupyterlab_vertica_explorer.colstore import ColumnBuilder, count, unpack
from jupyterlab_vertica_explorer.connections import ConnectionManager
from jupyterlab_vertica_explorer.execution import STREAM_BATCH_ROWS, Executor
from jupyterlab_vertica_explorer.memsize import deep_size

from .fakes import FakeConnector


# --- CA-L20-01
def test_CA_L20_01_les_colonnes_se_reconstruisent_a_l_identique():
    builder = ColumnBuilder()
    # Desordre volontaire : l'ordre final est celui des positions.
    builder.add("s", "t", "montant", "numeric(10,2)", True, 3)
    builder.add("s", "t", "id", "int", False, 1)
    builder.add("s", "t", "libelle", "varchar(80)", True, 2)
    frozen = builder.freeze()
    assert unpack(frozen[("s", "t")]) == [
        {"name": "id", "type": "int", "nullable": False, "position": 1},
        {"name": "libelle", "type": "varchar(80)", "nullable": True, "position": 2},
        {"name": "montant", "type": "numeric(10,2)", "nullable": True, "position": 3},
    ]
    assert count(frozen[("s", "t")]) == 3


def test_CA_L20_01_positions_irregulieres_et_limite():
    builder = ColumnBuilder()
    for pos, name in ((2, "b"), (5, "e"), (3, "c")):
        builder.add("s", "t", name, "int", True, pos)
    packed = builder.freeze()[("s", "t")]
    assert [c["position"] for c in unpack(packed)] == [2, 3, 5]
    assert [c["name"] for c in unpack(packed, 2)] == ["b", "c"]
    assert unpack(None) == []


# --- CA-L20-02
def test_CA_L20_02_une_chaine_repetee_n_existe_qu_une_fois():
    builder = ColumnBuilder()
    for table in ("t1", "t2", "t3"):
        # Des chaines neuves a chaque ligne, comme celles du curseur Vertica.
        builder.add("".join("s"), "".join(table), "".join("id"), "".join("int"), True, 1)
    frozen = builder.freeze()
    names = [p[0][0] for p in frozen.values()]
    types = [p[1][0] for p in frozen.values()]
    assert names[0] is names[1] is names[2]
    assert types[0] is types[1] is types[2]


# --- CA-L20-03
def test_CA_L20_03_beaucoup_moins_de_memoire_que_les_dictionnaires():
    random.seed(7)
    vocab = [f"colonne_{i}" for i in range(500)]
    types = ["int", "date", "varchar(80)", "numeric(18,2)", "timestamp"]
    rows = [
        (
            "s",
            f"t{t}",
            "".join(random.choice(vocab)),
            "".join(random.choice(types)),
            True,
            p + 1,
        )
        for t in range(400)
        for p in range(50)
    ]
    anciens: dict[tuple[str, str], list[dict]] = {}
    builder = ColumnBuilder()
    for schema, table, column, dtype, nullable, pos in rows:
        anciens.setdefault((schema, table), []).append(
            {"name": column, "type": dtype, "nullable": nullable, "position": pos}
        )
        builder.add(schema, table, column, dtype, nullable, pos)
    compact = builder.freeze()
    assert (
        deep_size(compact) < deep_size(anciens) / 3
    )  # l'objectif reel est 12x, 3x est le plancher
    # Meme contenu que l'ancien stockage.
    for key, packed in compact.items():
        assert unpack(packed) == anciens[key]


# --- CA-L20-04 : lecture au fil de l'eau
def make_executor(row_count):
    connector = FakeConnector(["c"], row_count=row_count)
    manager = ConnectionManager(connector=connector, lister=connector.lister)
    return Executor(manager)


async def test_CA_L20_04_les_lignes_arrivent_par_paquets_et_ne_sont_pas_gardees():
    executor = make_executor(50_000)
    paquets: list[int] = []
    result = await executor.execute(
        "c",
        "SELECT n FROM t",
        max_rows=100_000,
        timeout=30,
        consumer=lambda rows: paquets.append(len(rows)),
    )
    assert result.rows == [] and result.truncated is False
    assert sum(paquets) == 50_000
    assert max(paquets) <= STREAM_BATCH_ROWS and len(paquets) >= 3


async def test_CA_L20_04_plafond_de_lignes_respecte_au_fil_de_l_eau():
    executor = make_executor(1_000)
    recues: list[tuple] = []
    result = await executor.execute(
        "c", "SELECT n FROM t", max_rows=300, timeout=30, consumer=recues.extend
    )
    assert len(recues) == 300 and result.truncated is True
    exact = await executor.execute(
        "c", "SELECT n FROM t", max_rows=1_000, timeout=30, consumer=recues.extend
    )
    assert exact.truncated is False and len(recues) == 1_300


async def test_CA_L20_04_une_erreur_du_consommateur_devient_une_erreur_interne():
    executor = make_executor(10)

    def boum(rows):
        raise ValueError("boum")

    with pytest.raises(execution.ExplorerError) as exc:
        await executor.execute("c", "SELECT n FROM t", max_rows=100, timeout=30, consumer=boum)
    assert exc.value.code == "INTERNAL"


# --- CA-L20-05 : le catalogue s'en sert
async def test_CA_L20_05_le_catalogue_charge_ses_colonnes_au_fil_de_l_eau():
    from .test_catalog import data_pour, make_catalog

    colonnes = [(f"col_{i}", "int", i % 2 == 0, i + 1) for i in range(120)]
    cat, fake = make_catalog(catalogue=data_pour({("public", "large"): colonnes}))
    reponse = await cat.columns("c", "public", "large")
    assert len(reponse["columns"]) == 120
    assert reponse["columns"][3] == {
        "name": "col_3",
        "type": "int",
        "nullable": False,
        "position": 4,
    }
    statut = cat.status("c")
    assert statut["counts"]["columns"] == 120
    trouve = await cat.search_columns("c", "col_11", limit=50)
    assert {i["column"] for i in trouve["items"]} == {"col_11"} | {f"col_11{d}" for d in range(10)}
    assert fake.counts["SQL_LOAD_TABLE_COLUMNS_OF"] == 1
