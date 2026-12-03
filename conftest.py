import pytest

pytest_plugins = ("pytest_jupyter.jupyter_server",)


@pytest.fixture
def jp_server_config(jp_server_config):
    return {
        "ServerApp": {
            "jpserver_extensions": {"jupyterlab_vertica_explorer": True},
            # Test against a server which requires authentication on all endpoints
            "allow_unauthenticated_access": False,
        }
    }


def pytest_addoption(parser):
    parser.addoption(
        "--vertica-connection",
        default=None,
        help="Nom d'une connexion VerticaPy pour les tests d'integration (-m integration).",
    )


@pytest.fixture(scope="session")
def vertica_connection_name(request):
    name = request.config.getoption("--vertica-connection")
    if not name:
        pytest.skip("Test d'intégration : passer --vertica-connection NOM")
    return name


def pytest_collection_modifyitems(config, items):
    """Les tests marques `integration` ne tournent que si une connexion est fournie."""
    if config.getoption("--vertica-connection"):
        return
    skip = pytest.mark.skip(reason="intégration : passer --vertica-connection NOM")
    for item in items:
        if "integration" in item.keywords:
            item.add_marker(skip)
