"""
Base settings-based output format.
"""

import tomllib
from abc import ABC, abstractmethod
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import ClassVar, TypeVar

from ..logging import LOGGER
from ..readers.base import Artists, Base as ReaderBase, Key, Positions

Setting = int | bool | dict[str, str]
Settings = dict[str, dict[str, Setting]]
KeyPair = tuple[int, list[Key]]

FormatT = TypeVar("FormatT", bound=type["Format"])


class Format(ABC):
    """
    Output formatter.
    """

    _formats: ClassVar[dict[str, type["Format"]]] = {}
    _keys: ClassVar[dict[type["Format"], str]] = {}
    _output_settings: ClassVar[
        dict[str, dict[str, dict[str, Setting]]] | None
    ] = None

    @classmethod
    def register(cls, name: str) -> Callable[[FormatT], FormatT]:
        """
        Register an output format by its settings key.
        """

        def decorator(subclass: FormatT) -> FormatT:
            cls._formats[name] = subclass
            cls._keys[subclass] = name
            return subclass

        return decorator

    @classmethod
    def get_format(cls, name: str) -> type["Format"]:
        """
        Retrieve a format class by its name.
        """

        return cls._formats[name]

    @classmethod
    def _load_settings(cls) -> Settings:
        if cls._output_settings is None:
            with Path("output.toml").open("rb") as settings_file:
                cls._output_settings = tomllib.load(settings_file)
        return cls._output_settings.get(cls._keys[cls], {})

    def __init__(
        self, first_year: float, current_year: float, latest_year: float
    ) -> None:
        self._first_year: int = int(first_year)
        self._current_year: int = int(current_year)
        self._latest_year: int = int(latest_year)
        self._settings: Settings = self._load_settings()

        self.reset()

    @property
    def output_names(self) -> tuple[str, ...]:
        """
        Retrieve the output names relevant for this format.
        """

        return tuple(self._settings.keys())

    def _get_int_setting(
        self, output_format: str, key: str, default: int = 0
    ) -> int:
        setting = self._settings.get(output_format, {}).get(key, default)
        assert isinstance(setting, int), f"{key} must be an integer"
        return setting

    def _get_bool_setting(
        self, output_format: str, key: str, default: bool = False
    ) -> bool:
        setting = self._settings.get(output_format, {}).get(key, default)
        assert isinstance(setting, bool), f"{key} must be a boolean"
        return setting

    def _get_dict_setting(self, output_format: str, key: str) -> dict[str, str]:
        setting = self._settings.get(output_format, {}).get(key, {})
        assert isinstance(setting, dict), f"{key} must be a mapping"
        return setting.copy()

    def reset(self) -> None:
        """
        Reset current output format state.

        Subclasses may call this whenever they want to set variables to initial
        state, and extend with more variables to reset.
        """

        self._last_position: int | None = None

    @abstractmethod
    def output_file(
        self,
        readers: list[ReaderBase],
        output_format: str,
        path: Path | None = None,
        old_data_available: bool = False,
    ) -> bool:
        """
        Output a formatted file based on positions and associated track data
        from potentially multiple readers.
        """

        raise NotImplementedError("Must be implemented by subclasses")

    def _sort_positions(
        self, positions: Positions, reverse: bool = False
    ) -> list[KeyPair]:
        return sorted(
            positions.items(), key=lambda pair: -pair[0] if reverse else pair[0]
        )

    def _check_position(self, position: int, reverse: bool = False) -> None:
        if self._last_position is not None:
            if reverse:
                if position + 1 != self._last_position:
                    raise ValueError(f"Missing: {position + 1}")
            else:
                if position - 1 != self._last_position:
                    raise ValueError(f"Missing: {position - 1}")

        self._last_position = position

    def _format_original_field(self, field: str) -> str:
        if field in {"album_version", "timestamp"}:
            return f"{field}{self._current_year}"
        return field

    @staticmethod
    def _find_artist_chart(
        position: int, keys: Sequence[Key], artists: Artists
    ) -> str | None:
        max_tracks = 0
        max_artist_key = None
        max_position = 0
        for possible_key in keys:
            LOGGER.track(
                "we all stand together",
                possible_key[1],
                possible_key,
                max_tracks,
                max_artist_key,
                artists.get(possible_key[0]),
            )
            if possible_key[0] not in artists:
                continue
            num_tracks = len(artists[possible_key[0]])
            try:
                track_position = artists[possible_key[0]].index(position)
            except ValueError:
                LOGGER.debug(
                    "Missing artist chart of key %s for position %d",
                    possible_key[0],
                    position,
                )
                continue
            LOGGER.track(
                possible_key[1],
                "als ik je weer zie",
                possible_key,
                num_tracks,
                track_position,
                max_tracks,
                max_position,
            )
            if num_tracks > max_tracks or (
                num_tracks == max_tracks and track_position > max_position
            ):
                max_tracks = num_tracks
                max_artist_key = possible_key[0]
                max_position = track_position

        return max_artist_key
