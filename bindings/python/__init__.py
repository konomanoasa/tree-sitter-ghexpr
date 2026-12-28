from importlib.resources import files

from .binding import language_ghexpr, language_ghexpr_windows

_queries = files(__package__).joinpath("queries")
HIGHLIGHTS_QUERY_GHEXPR: str = _queries.joinpath(
    "ghexpr/highlights.scm"
).read_text("utf-8")
HIGHLIGHTS_QUERY_GHEXPR_WINDOWS: str = _queries.joinpath(
    "ghexpr_windows/highlights.scm"
).read_text("utf-8")

__all__ = [
    "HIGHLIGHTS_QUERY_GHEXPR",
    "HIGHLIGHTS_QUERY_GHEXPR_WINDOWS",
    "language_ghexpr",
    "language_ghexpr_windows",
]
