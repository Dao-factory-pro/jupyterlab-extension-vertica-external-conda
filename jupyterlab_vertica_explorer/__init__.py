import atexit
from typing import Any

try:
    from ._version import __version__
except ImportError:
    # Fallback when using the package in dev mode without installing
    # in editable mode with pip. It is highly recommended to install
    # the package from a stable release or in editable mode: https://pip.pypa.io/en/stable/topics/local-project-installs/#editable-installs
    import warnings

    warnings.warn(
        "Importing 'jupyterlab_vertica_explorer' outside a proper installation.",
        stacklevel=2,
    )
    __version__ = "dev"
from .handlers import setup_route_handlers


def _jupyter_labextension_paths() -> list[dict[str, str]]:
    return [{"src": "labextension", "dest": "jupyterlab-vertica-explorer"}]


def _jupyter_server_extension_points() -> list[dict[str, str]]:
    return [{"module": "jupyterlab_vertica_explorer"}]


def _load_jupyter_server_extension(server_app: Any) -> None:
    """Registers the API handler to receive HTTP requests from the frontend extension.

    Parameters
    ----------
    server_app: jupyterlab.labapp.LabApp
        JupyterLab application instance
    """
    # Exigence reseau : aucune connexion sortante vers Internet depuis ce processus.
    from . import reseau

    reseau.installer()
    state = setup_route_handlers(server_app.web_app)
    # Fermeture des sessions inactives (EXG-L1-06) et a l'arret du serveur.
    from tornado.ioloop import PeriodicCallback

    def _sweep() -> None:
        state.manager.close_idle()

    PeriodicCallback(_sweep, 60_000).start()
    atexit.register(state.manager.close_all)
    name = "jupyterlab_vertica_explorer"
    server_app.log.info(f"Registered {name} server extension")
