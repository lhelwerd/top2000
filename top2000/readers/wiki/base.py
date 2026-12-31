"""
Generic reader for MediaWiki API.
"""

import bisect
import hashlib
import sys
from abc import ABC, abstractmethod
from http.client import HTTPResponse
from itertools import chain
from pathlib import Path
from typing import ClassVar, TypedDict
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from typing_extensions import override

from ...logging import LOGGER

from ... import __version__ as module_version
from ..base import Artists, Base, FieldHolder, Key, KeySet, Positions


class ErrorData(TypedDict):
    """
    Error data of a response of an API request.
    """

    code: str
    info: str


class WikiURLError(URLError):
    """
    Error indicating a problem when retrieving a page from a wiki.
    """

    @override
    def __str__(self) -> str:
        return str(self.reason)


class Wiki(Base, ABC):
    """
    Generic reader of Wiki API results.
    """

    WP_LICENSE: ClassVar[str] = "CC-BY-SA-4.0"
    WMF_TERMS: ClassVar[str] = (
        "https://foundation.wikimedia.org/wiki/Special:MyLanguage/Policy:Terms_of_Use"
    )

    def __init__(
        self,
        year: float | None = None,
        is_current_year: bool = True,
        fields: FieldHolder | None = None,
    ) -> None:
        super().__init__(
            year=year, is_current_year=is_current_year, fields=fields
        )
        self._year_positions: dict[float, Positions] = {}
        self._year_artists: dict[float, Artists] = {}

    @override
    def reset(self) -> None:
        super().reset()
        self._year_positions = {}
        self._year_artists = {}
        self.reset_year()

    @override
    def reset_year(self) -> None:
        self._positions: Positions = self._year_positions.setdefault(
            self._year, {}
        )
        self._artists: Artists = self._year_artists.setdefault(self._year, {})

    @abstractmethod
    def _get_api_url(self) -> str:
        raise NotImplementedError("API URL must be implemented by subclasses")

    def _get_api_post_data(self) -> str | None:
        return None

    def _get_api_headers(self) -> dict[str, str]:
        python_version = f"{sys.version_info.major}.{sys.version_info.minor}"
        return {
            "User-Agent": f"top2000/{module_version} python/{python_version}",
        }

    def _get_hash(self) -> str:
        url = self._get_api_url()
        algo = hashlib.sha256()
        algo.update(url.encode("utf-8"))
        if data := self._get_api_post_data():
            algo.update(data.encode("utf-8"))
        return algo.hexdigest()

    @abstractmethod
    def _collect_api_result(self, response: HTTPResponse) -> str:
        raise NotImplementedError(
            "API result must be implemented by subclasses"
        )

    def _read_http(self) -> str:
        url = self._get_api_url()
        headers = self._get_api_headers()

        try:
            if not url.startswith(("http:", "https:")):
                raise WikiURLError("Attempt to read from non-HTTP URL")
            data = self._get_api_post_data()
            if data is not None:
                data = data.encode("utf-8")
                LOGGER.warning("LENGTH: %d", len(data))
            with urlopen(Request(url, data=data, headers=headers)) as response:  # noqa: S310 # pyright: ignore[reportAny]
                if not isinstance(response, HTTPResponse):
                    raise WikiURLError("Unexpected return type for urlopen")
                return self._collect_api_result(response)
        except HTTPError as error:
            body = error.fp.read().decode("utf-8")
            raise WikiURLError(
                f"Unexpected status code {error.code} from {url}: {body}"
            ) from error
        except URLError as error:
            raise WikiURLError(f"Connection error for {url}") from error

    @property
    @abstractmethod
    def cache_extension(self) -> str:
        """
        Retrieve the extension to use for the cached response.
        """

        raise NotImplementedError(
            "Cache extension must be implemented by subclasses"
        )

    def _read_cached(self) -> str:
        path = Path(f"wiki{self._get_hash()}.{self.cache_extension}")
        if path.exists():
            with path.open("r", encoding="utf-8") as wiki_file:
                result = wiki_file.read()
        else:
            result = self._read_http()
            with path.open("w", encoding="utf-8") as wiki_file:
                _ = wiki_file.write(result)

        return result

    @override
    def _set_accepted_keys(
        self, position: int | None, keys: list[Key], rejected_keys: KeySet
    ) -> None:
        super()._set_accepted_keys(position, keys, rejected_keys)
        for key in keys:
            for field, value in self._tracks[key].items():
                if field.isnumeric():
                    self._set_year_position(
                        float(field), int(value), keys, rejected_keys
                    )

    def _set_year_position(
        self, year: float, pos: int, keys: list[Key], rejected_keys: KeySet
    ) -> None:
        year_positions = self._year_positions.setdefault(year, {})
        if pos not in year_positions:
            year_positions[pos] = keys

            for key in chain(keys, rejected_keys):
                year_artists = self._year_artists.setdefault(year, {})
                chart = year_artists.setdefault(key[0], [])
                if pos not in chart:
                    bisect.insort(chart, pos)
