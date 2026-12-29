"""
Wikipedia API parsed HTML reader.
"""

import bisect
import hashlib
import json
import sys
from html.parser import HTMLParser
from http.client import HTTPResponse
from itertools import chain
from pathlib import Path
from typing import NotRequired, TypedDict, cast, final
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, urljoin, urlparse
from urllib.request import Request, urlopen

from typing_extensions import override

from .. import __version__ as module_version
from ..normalization import Normalizer
from .base import (
    Artists,
    Base,
    Credits,
    ExtraData,
    ExtraPositions,
    FieldHolder,
    FieldMap,
    Key,
    KeySet,
    Positions,
    RelevantKeys,
    Row,
)


class ParseData(TypedDict):
    """
    Payload data of a response of a parse API request.
    """

    title: str
    pageid: int
    revid: int
    text: dict[str, str]


class ErrorData(TypedDict):
    """
    Error data of a response of an API request.
    """

    code: str
    info: str


class ParseResult(TypedDict):
    """
    Result of a parse API request as a JSON response.
    """

    parse: ParseData
    error: NotRequired[ErrorData]


RowLinks = dict[str, dict[str, str]]


@final
class WikiHTMLParser(HTMLParser):
    """
    Parser of wiki table with chart data.
    """

    TAGS = frozenset({"tr", "th", "td"})
    CELL_TAGS = frozenset({"a", "span"})

    def __init__(self) -> None:
        super().__init__()
        self._headers: list[str] = []
        self._rows: list[Row] = []
        self._row: int = 0
        self._column: int = 0
        self._state: str | None = None
        self._links: list[RowLinks] = []
        self._title: str | None = None

    @override
    def reset(self) -> None:
        super().reset()
        self._headers = []
        self._rows = []
        self._row = 0
        self._column = 0
        self._state = None
        self._links = []
        self._title = None

    @property
    def rows(self) -> list[Row]:
        """
        Retrieve the parsed rows.
        """

        return self._rows

    @property
    def links(self) -> list[RowLinks]:
        """
        Retrieve links in the parsed rows for each track.
        """

        return self._links

    @override
    def handle_starttag(
        self, tag: str, attrs: list[tuple[str, str | None]]
    ) -> None:
        if tag in self.TAGS:
            self._state = tag
        elif tag in self.CELL_TAGS and self._state is not None:
            attributes = dict(attrs)
            if tag == "span" and "style" in attributes:
                self._state = f"{self._state}/hidden"
                return

            self._state = f"{self._state}/{tag}"
            if tag == "a" and self._headers:
                if "class" in attributes and "new" in str(attributes["class"]):
                    url = str(attributes["href"])
                    title = parse_qs(urlparse(url).query)["title"][0]
                    self._title = title.replace("_", " ")
                else:
                    self._title = str(attributes["title"])
        if tag == "tr":
            self._rows.append({})
            self._links.append({})

    @override
    def handle_endtag(self, tag: str) -> None:
        if tag == "tr":
            self._row += 1
            self._column = 0
        elif tag == "td":
            self._column += 1
        if tag in self.TAGS:
            self._state = None
        elif tag in self.CELL_TAGS and self._state is not None:
            self._state = "/".join(self._state.split("/")[:-1])

    @override
    def handle_data(self, data: str) -> None:
        if self._state == "td/hidden":
            return

        data = data.strip("\n")
        if self._state == "th":
            if data.isnumeric() and len(data) == 2:
                data = "1999" if data == "99" else f"20{data}"
            self._headers.append(data)
        elif (
            self._state is not None
            and self._state.startswith("td")
            and self._headers
            and data not in {"\u2014", "\u00d7"}
        ):
            row = self._rows[self._row]
            column = self._headers[self._column]
            row[column] = f"{row.get(column, '')}{data}"
            if self._title is not None:
                links = self._links[self._row].setdefault(column, {})
                links[self._title] = data
                self._title = None


class WikiURLError(URLError):
    """
    Error indicating a problem when retrieving a page from a wiki.
    """

    @override
    def __str__(self) -> str:
        return str(self.reason)


@final
@Base.register("wiki")
class Wiki(Base):
    """
    Read Wikipedia page for list of Radio 2 Top 2000s with a table of charts
    from different years.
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
        self._artist_links: dict[float, ExtraPositions] = {}
        self._year_positions: dict[float, Positions] = {}
        self._year_artists: dict[float, Artists] = {}

    @property
    @override
    def input_format(self) -> str | None:
        return "wiki"

    def _get_api_url(self) -> str:
        api = self._get_str_field("api", "https://nl.wikipedia.org/w/api.php")
        oldid = self._get_int_field("oldid")
        if oldid == 0:
            page = self._get_str_field("page", "Lijst_van_Radio_2-Top_2000's")
            page_query = f"page={quote(page)}"
        else:
            page_query = f"oldid={oldid}"

        return f"{api}?action=parse&{page_query}&format=json"

    def _get_hash(self) -> str:
        url = self._get_api_url()
        algo = hashlib.sha256()
        algo.update(url.encode("utf-8"))
        return algo.hexdigest()

    def _read_http(self) -> str:
        url = self._get_api_url()

        python_version = f"{sys.version_info.major}.{sys.version_info.minor}"
        headers = {
            "User-Agent": f"top2000/{module_version} python/{python_version}",
        }
        try:
            if not url.startswith(("http:", "https:")):
                raise WikiURLError("Attempt to read from non-HTTP URL")
            with urlopen(Request(url, headers=headers)) as response:  # noqa: S310 # pyright: ignore[reportAny]
                if not isinstance(response, HTTPResponse):
                    raise WikiURLError("Unexpected return type for urlopen")
                data: ParseResult = cast(ParseResult, json.load(response))
                if "error" in data:
                    raise WikiURLError(
                        f"Parsing failed: {data['error']['info']}"
                    )
                return data["parse"]["text"]["*"]
        except HTTPError as error:
            body = error.fp.read().decode("utf-8")
            raise WikiURLError(
                f"Unexpected status code {error.code} from {url}: {body}"
            ) from error
        except URLError as error:
            raise WikiURLError(f"Connection error for {url}") from error

    @override
    def reset(self) -> None:
        super().reset()
        self._artist_links = {}
        self._year_positions = {}
        self._year_artists = {}
        self.reset_year()

    @override
    def reset_year(self) -> None:
        self._positions = self._year_positions.setdefault(self._year, {})
        self._artists = self._year_artists.setdefault(self._year, {})

    @override
    def read(self) -> None:
        path = Path(f"wiki{self._get_hash()}.html")
        if path.exists():
            with path.open("r", encoding="utf-8") as wiki_file:
                html = wiki_file.read()
        else:
            html = self._read_http()
            with path.open("w", encoding="utf-8") as wiki_file:
                _ = wiki_file.write(html)

        parser = WikiHTMLParser()
        parser.feed(html)
        fields = {
            "pos": str(int(self._year)),
            "artist": self._get_str_field("artist", "Artiest"),
            "title": self._get_str_field("title", "Titel"),
            "year": self._get_str_field("year", "Jaar"),
        }
        for row, links in zip(parser.rows[1:], parser.links[1:], strict=True):
            try:
                best_key, position = self._read_row(row, fields)
                if best_key is not None:
                    self._fill_links(best_key, position, fields, links)
            except KeyError as error:
                raise KeyError(f"Could not parse row: {row}") from error

    def _fill_links(
        self,
        best_key: Key,
        position: int | None,
        fields: FieldMap,
        links: RowLinks,
    ) -> None:
        if title_links := links.get(fields["title"], {}):
            self._tracks[best_key]["title_link"] = title_links.popitem()[0]

        artist_links: Row = {}
        normalizer = Normalizer.get_instance()
        for link, artist in links.get(fields["artist"], {}).items():
            artist_links[link] = normalizer.find_artist_alternatives(artist)[-1]

        for field, value in self._tracks[best_key].items():
            if field.isnumeric():
                self._set_artist_links(float(field), int(value), artist_links)
        if position is not None:
            self._set_artist_links(self._year, position, artist_links)

    def _set_artist_links(
        self, year: float, position: int, artist_links: Row
    ) -> None:
        year_artist_links = self._artist_links.setdefault(year, [])
        while position > len(year_artist_links):
            year_artist_links.append({})

        year_artist_links[position - 1] = artist_links

    @property
    @override
    def extra_data(self) -> ExtraData:
        return {
            "artist_links": self._artist_links[self._year],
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
        page = self._get_str_field("page", "Lijst_van_Radio_2-Top_2000's")
        oldid = self._get_int_field("oldid")
        return {
            "name": page.replace("_", " "),
            "publisher": "Wikipedia",
            "url": urljoin(
                base, page if oldid == 0 else f"{page}?oldid={oldid}"
            ),
            "license": "CC-BY-SA-4.0",
            "terms": "https://foundation.wikimedia.org/wiki/Special:MyLanguage/Policy:Terms_of_Use",
        }

    @override
    def _update_best_key(
        self,
        best_key: Key,
        row: Row,
        artist_alternatives: list[str],
        title_alternatives: list[str],
        fields: FieldMap,
    ) -> tuple[Key, bool]:
        old_current_year = self._is_current_year
        self._is_current_year = True
        best_key, valid = self._update_row(
            best_key, row, {**fields, "pos": str(int(self._year))}, best_key
        )
        self._is_current_year = old_current_year

        if self._is_current_year and not valid:
            # Collision detected
            best_key = (
                artist_alternatives[-1].lower(),
                title_alternatives[-1].lower(),
            )
            self._tracks[best_key] = row
        self._tracks[best_key]["artiest"] = artist_alternatives[-1]
        self._tracks[best_key]["titel"] = title_alternatives[-1]

        return best_key, True

    @override
    def _set_accepted_keys(
        self, position: int | None, keys: list[Key], rejected_keys: KeySet
    ) -> None:
        super()._set_accepted_keys(position, keys, rejected_keys)
        for field, value in self._tracks[keys[0]].items():
            if field.isnumeric():
                year = float(field)
                pos = int(value)
                year_positions = self._year_positions.setdefault(year, {})
                year_positions[pos] = keys

                for key in chain(keys, rejected_keys):
                    year_artists = self._year_artists.setdefault(year, {})
                    chart = year_artists.setdefault(key[0], [])
                    if pos not in chart:
                        bisect.insort(chart, pos)

    @override
    def select_relevant_keys(
        self,
        relevant_keys: RelevantKeys,
        position: int,
        keys: list[Key],
        primary: Base | None = None,
    ) -> None:
        if primary is None:
            primary = self
        if primary is self:
            super().select_relevant_keys(
                relevant_keys, position, keys, primary=primary
            )

        wiki_keys: RelevantKeys = {}
        for title in self._artist_links[self._year][position - 1].values():
            key = (str(title).lower(), keys[0][1])
            chart = tuple(primary.artists.get(key[0], []))
            if chart:
                if chart in wiki_keys:
                    chart = (-1, hash(key[0]))
                wiki_keys[chart] = key

        # if "het is een nacht" in keys[0][1]:
        # if "het is een nacht" in keys[0][1]:
        #    print(position, relevant_keys, wiki_keys, keys)
        relevant_keys.update(wiki_keys)
