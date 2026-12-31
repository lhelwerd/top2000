"""
MediaWiki data readers.
"""

from .base import Wiki
from .list import WikiList
from .module import WikiModule

__all__ = ["Wiki", "WikiList", "WikiModule"]
