"""
MediaWiki data readers.
"""

from .base import Wiki
from .data import Wikidata
from .list import WikiList
from .module import WikiModule

__all__ = ["Wiki", "Wikidata", "WikiList", "WikiModule"]
