"""
Wikidata SPARQL data reader.
"""

from http.client import HTTPResponse
from typing import final

from typing_extensions import override

from ...logging import LOGGER
from ..base import Base, FieldHolder
from .base import Wiki
from .module import WikiModule


@final
@Base.register("wikidata")
class Wikidata(Wiki):
    """
    Read Wikidata SPARQL results.
    """

    has_multiple_years = True

    def __init__(
        self,
        year: float | None = None,
        is_current_year: bool = True,
        fields: FieldHolder | None = None,
    ) -> None:
        super().__init__(
            year=year, is_current_year=is_current_year, fields=fields
        )
        self._track_wds: set[str] = set()
        self._artist_wds: set[str] = set()

    @override
    def reset(self) -> None:
        super().reset()
        self._track_wds = set()
        self._artist_wds = set()

    @override
    def _get_api_url(self) -> str:
        return self._get_str_field(
            "api", "https://query-next.wikidata.org/sparql"
        )

    @override
    def _get_api_post_data(self) -> str:
        # language=sparql
        query = """
        SELECT ?track ?genre ?genreLabel {
            VALUES ?track { $track }
            OPTIONAL {
                ?track wdt:P136 ?genre
                OPTIONAL {
                    ?genre rdfs:label ?genreLabel .
                    FILTER(lang(?genreLabel) = "nl")
                }
            }
        }
        """

        return query.replace(
            "$track", " ".join(f"wd:{track_wd}" for track_wd in self._track_wds)
        ).replace(
            "$artist",
            " ".join(f"wd:{artist_wd}" for artist_wd in self._artist_wds),
        )

    @override
    def _get_api_headers(self) -> dict[str, str]:
        return {
            **super()._get_api_headers(),
            "Content-Type": "application/sparql-query",
            "Accept": "text/tab-separated-values",
        }

    @override
    def _collect_api_result(self, response: HTTPResponse) -> str:
        return response.read().decode("utf-8")

    @property
    @override
    def input_format(self) -> str | None:
        return "wikidata"

    @property
    @override
    def cache_extension(self) -> str:
        return "tsv"

    @override
    def read(self) -> None:
        module = WikiModule(self._year, fields=self._fields)
        module.read()
        for keys in module.positions.values():
            track = module.tracks[keys[0]]
            self._track_wds.add(str(track["track_wd"]))
            self._artist_wds.update(str(track["artists_wd"]).split(","))
        data = self._read_cached()
        LOGGER.info(data)
