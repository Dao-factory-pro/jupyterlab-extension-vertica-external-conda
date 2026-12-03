"""Intervalles et tableaux (RT-12, CA-L6-14 et CA-L6-15 ; RESULTATS-TI C4 et C5)."""

from __future__ import annotations

import datetime as dt
import json
from decimal import Decimal

from dateutil.relativedelta import relativedelta

from jupyterlab_vertica_explorer.serialize import serialize_value


def test_CA_L6_14_intervalles_relativedelta():
    assert serialize_value(relativedelta(minutes=+15)) == ("00:15:00", False)
    assert serialize_value(relativedelta(months=+10)) == ("10 months", False)
    assert serialize_value(relativedelta(years=1)) == ("1 year", False)
    assert serialize_value(
        relativedelta(years=1, months=2, days=3, hours=4, minutes=5, seconds=6)
    ) == (
        "1 year 2 months 3 days 04:05:06",
        False,
    )
    assert serialize_value(relativedelta(days=+1, hours=+1, microseconds=+500)) == (
        "1 day 01:00:00.000500",
        False,
    )
    assert serialize_value(relativedelta()) == ("00:00:00", False)
    assert serialize_value(relativedelta(minutes=-15)) == ("-00:15:00", False)


def test_CA_L6_14_intervalles_timedelta_et_jamais_la_representation_python():
    assert serialize_value(dt.timedelta(days=2, hours=3)) == ("2 days 03:00:00", False)
    assert serialize_value(dt.timedelta(seconds=90)) == ("00:01:30", False)
    for valeur in (relativedelta(minutes=+15), dt.timedelta(minutes=1)):
        assert "relativedelta" not in serialize_value(valeur)[0]
        assert "timedelta" not in serialize_value(valeur)[0]


def test_CA_L6_15_tableaux_en_chaine_json():
    assert serialize_value([10, 20, 30]) == ("[10, 20, 30]", False)
    texte, cut = serialize_value(["a10", "b"])
    assert (texte, cut) == ('["a10", "b"]', False)
    assert json.loads(texte) == ["a10", "b"]
    assert serialize_value([]) == ("[]", False)
    assert serialize_value([None, "é"]) == ('[null, "é"]', False)


def test_CA_L6_15_elements_selon_rt12_et_troncature():
    texte, _ = serialize_value([Decimal("1.50"), dt.date(2026, 1, 2), [1, 2]])
    assert json.loads(texte) == ["1.50", "2026-01-02", [1, 2]]
    long, cut = serialize_value(["x" * 600] * 3)
    assert cut is True and len(long) == 1000
    assert json.loads(serialize_value({"b": 1, "a": 2})[0]) == {"b": 1, "a": 2}
