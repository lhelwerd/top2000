"""
Generic reader for MediaWiki API.
"""

import hashlib
import sys
from abc import ABC, abstractmethod
from http.client import HTTPResponse
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

from typing_extensions import override

from ... import __version__ as module_version
from ..base import Base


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

    @abstractmethod
    def _collect_api_result(self, response: HTTPResponse) -> str:
        raise NotImplementedError("Must be implemented by subclasses")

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
                return self._collect_api_result(response)
        except HTTPError as error:
            body = error.fp.read().decode("utf-8")
            raise WikiURLError(
                f"Unexpected status code {error.code} from {url}: {body}"
            ) from error
        except URLError as error:
            raise WikiURLError(f"Connection error for {url}") from error

    def _read_cached(self) -> str:
        path = Path(f"wiki{self._get_hash()}.html")
        if path.exists():
            with path.open("r", encoding="utf-8") as wiki_file:
                result = wiki_file.read()
        else:
            result = self._read_http()
            with path.open("w", encoding="utf-8") as wiki_file:
                _ = wiki_file.write(result)

        return result
