"""
Wikipedia API Lua module reader.
"""

import json
import re
from http.client import HTTPResponse
from typing import NotRequired, TypedDict, cast, final
from urllib.parse import quote, urljoin

from typing_extensions import override

from ...logging import LOGGER
from ..base import Base, Credits, ExtraData, FieldMap, Keys, Row
from .base import ErrorData, Wiki, WikiURLError

DATA_LINE = re.compile(r"data\['(?P<track_wd>Q\d+)'\]\s*=\s*{(?P<fields>.+)}")
TITLE_ARTISTS = re.compile(
    r"(?P<title>.*\S)\s*\((?P<artists>(?:[^()]++|\([^()]*+\)+))\)"
)
# FIELD_SEP = re.compile(r"('[^']*|{[^{}]*}|,)")
FIELD_PARTS = re.compile(r"(?:'(?:\\.|[^'\\])*'|{[^{}]*}|[^,'{}])+")


class RevisionData(TypedDict):
    """
    Payload data of a response of a query API request for a specific revision of
    a page on the wiki.
    """

    slots: dict[str, dict[str, str]]


class PageData(TypedDict):
    """
    Payload data of a response of a revisions query API request for a specific
    page on the wiki.
    """

    revisions: list[RevisionData]


class QueryData(TypedDict):
    """
    Payload data of a response of a query API request.
    """

    pages: dict[str, PageData]


class QueryResult(TypedDict):
    """
    Result of a query API request as a JSON response.
    """

    query: QueryData
    error: NotRequired[ErrorData]


@final
@Base.register("wikimodule")
class WikiModule(Wiki):
    """
    Read Wikipedia module for Lua table registry of Radio 2 Top 2000 tracks and
    positions of different years, with Wikidata identifiers.
    """

    has_multiple_years = True

    @override
    def _get_api_url(self) -> str:
        api = self._get_str_field("api", "https://nl.wikipedia.org/w/api.php")
        oldid = self._get_int_field("oldid")
        page = self._get_str_field("page", "Module:NPO_Radio_2_Top_2000/data")
        page_query = f"titles={quote(page)}"
        if oldid == 0:
            id_query = "rvlimit=1"
        else:
            id_query = f"rvstartid={oldid}&rvendid={oldid}"

        rv_query = "action=query&prop=revisions&rvslots=main&rvprop=content"
        return f"{api}?{rv_query}&{page_query}&{id_query}&format=json"

    @override
    def _collect_api_result(self, response: HTTPResponse) -> str:
        data: QueryResult = cast(QueryResult, json.load(response))
        if "error" in data:
            raise WikiURLError(f"Parsing failed: {data['error']['info']}")
        page = next(iter(data["query"]["pages"].values()))
        return page["revisions"][0]["slots"]["main"]["*"]

    @property
    @override
    def input_format(self) -> str | None:
        return "wikimodule"

    @property
    @override
    def cache_extension(self) -> str:
        return "lua"

    @override
    def read(self) -> None:
        revision = self._read_cached()
        fields = {
            "pos": str(int(self._year)),
            "positions": self._get_str_field("positions", "posities"),
            "artist": self._get_str_field("artist", "artiest"),
            "title": self._get_str_field("title", "titel"),
            "year": self._get_str_field("year", "eerstmogelijkejaar"),
        }
        for line in revision.split("\n"):
            if match := DATA_LINE.match(line):
                row: Row = self._extract_fields(match.groupdict(), fields)
                try:
                    best_key, position = self._read_row(row, fields)
                    if best_key is None:
                        LOGGER.warning("No best key: %r %r", row, position)
                except KeyError as error:
                    raise KeyError(f"Could not parse row: {row}") from error
            else:
                LOGGER.debug("Could not extract data from line: %s", line)

    def _extract_fields(self, row: Row, fields: dict[str, str]) -> Row:
        parts: list[str] = FIELD_PARTS.findall(str(row["fields"]))
        for field in parts:
            key, value = field.split("=", 2)
            row[key.strip()] = value.strip()

        row[fields["year"]] = int(str(row[fields["year"]]).strip())

        for index, pos in enumerate(
            str(row.pop(fields["positions"])).strip("{}").split(",")
        ):
            number = int(pos.strip())
            if number > 0:
                row[f"{int(self.first_year) + index}"] = number

        row["artists_wd"] = ",".join(
            "Q" + artist.strip("Q' ")
            for artist in str(row[fields["artist"]]).strip("{}").split(",")
        )

        # Split titel -> artiest
        title = str(row[fields["title"]]).strip("' ").replace("\\", "")
        title_artists = TITLE_ARTISTS.match(title)
        if not title_artists:
            raise KeyError("Could not parse title and artists")
        row[fields["title"]] = title_artists.group("title")
        row[fields["artist"]] = title_artists.group("artists").replace(
            " ; ", " & "
        )
        return row

    @override
    def _find_keys(
        self,
        row: Row,
        fields: FieldMap,
        artist_alternatives: list[str],
        title_alternatives: list[str],
    ) -> Keys:
        keys = super()._find_keys(
            row, fields, artist_alternatives, title_alternatives
        )
        best_key = keys.best
        track = str(row["track_wd"])
        for artist in str(row["artists_wd"]).split(","):
            key = (artist, track)
            best_key, valid = self._update_row(
                key, row, fields=fields, best_key=best_key
            )
            if valid:
                keys.accepted[key] = True

        keys.best = best_key
        return keys

    @property
    @override
    def extra_data(self) -> ExtraData:
        return {
            "wiki_url": urljoin(
                self._get_api_url(), self._get_str_field("path", "/wiki/")
            ),
        }

    @property
    @override
    def credits(self) -> Credits:
        base = urljoin(
            self._get_api_url(), self._get_str_field("path", "/wiki/")
        )
        page = self._get_str_field("page", "Module:NPO_Radio_2_Top_2000/data")
        oldid = self._get_int_field("oldid")
        return {
            "name": page.replace("_", " "),
            "publisher": "Wikipedia",
            "url": urljoin(
                base, page if oldid == 0 else f"{page}?oldid={oldid}"
            ),
            "license": self.WP_LICENSE,
            "terms": self.WMF_TERMS,
        }
