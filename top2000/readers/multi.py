"""
Multiple file reader.
"""

import bisect
from dataclasses import dataclass
from pathlib import Path
from typing import final

from typing_extensions import override

from ..logging import LOGGER
from .base import Artists, Base, Credits, FieldHolder, Positions
from .csv import CSV
from .json import JSON


@dataclass
class Filenames:
    """
    Parameters for filenames or name formats.
    """

    csv: str | None = None
    json: str | None = None


OldFiles = tuple[tuple[float, Filenames], ...]


@final
@Base.register("multi")
class Years(Base):
    """
    Read CSV and JSON files describing NPO Radio Top 2000 charts from multiple
    different years in order to obtain track metadata and positions.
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
        self._year_positions: dict[float, Positions] = {}
        self._year_artists: dict[float, Artists] = {}

    @property
    @override
    def input_format(self) -> str | None:
        return None

    @override
    def reset(self) -> None:
        super().reset()
        self._year_positions = {}
        self._year_artists = {}
        self.reset_year()

    @override
    def reset_year(self) -> None:
        self._positions = self._year_positions.setdefault(self._year, {})
        self._artists = self._year_artists.setdefault(self._year, {})

    def format_filenames(
        self,
        formats: Filenames | None = None,
        *,
        year: float | None = None,
    ) -> Filenames:
        """
        Format CSV and JSON filenames for a particular year.
        """

        if formats is None:
            formats = Filenames()

        if year is None:
            year = self._year

        if self._fields.get(year, {}).get("csv") == {}:
            csv_name = None
        else:
            if formats.csv is None:
                formats.csv = self._fields.get_str_field(
                    year, "csv", "name", self.csv_name_format
                )
            csv_name = formats.csv.format(int(year))

        if self._fields.get(year, {}).get("json") == {}:
            json_name = None
        else:
            if formats.json is None:
                formats.json = self._fields.get_str_field(
                    year, "json", "name", self.json_name_format
                )

            json_name = formats.json.format(int(year))

        return Filenames(csv=csv_name, json=json_name)

    @override
    def read(self) -> None:
        self.read_files(self.format_filenames())

    def read_files(
        self,
        current_names: Filenames,
        old: OldFiles | None = None,
    ) -> None:
        """
        Read JSON and/or CSV files for the current year as well as older years.
        """

        self.reset()
        has_current_year = False

        # Read current year
        if current_names.json is not None and current_names.json != "":
            json = JSON(self._year, fields=self._fields)
            json.read_file(
                Path(current_names.json),
                positions=self._year_positions.get(self._year),
                tracks=self._tracks,
                artists=self._artists,
            )
            self._positions = self._year_positions[self._year] = json.positions
            self._artists = self._year_artists[self._year] = json.artists
            has_current_year = True
        if current_names.csv is not None and current_names.csv != "":
            csv = CSV(self._year, fields=self._fields)
            csv.read_file(
                Path(current_names.csv),
                positions=self._positions,
                tracks=self._tracks,
                artists=self._artists,
            )
            self._positions = self._year_positions[self._year] = csv.positions
            self._artists = self._year_artists[self._year] = csv.artists
            has_current_year = True

        self.has_current_year = has_current_year
        if old is not None:
            self._read_old_files(old)
            self._fill_old_year_overview()

    def _read_old_files(self, old: OldFiles) -> None:
        """
        Read files from earlier years, potentially with multiple year data
        in them.
        """

        for year, overview in old:
            skip_json = self._fields.get_bool_field(year, "json", "skip")
            if (
                overview.json
                and (overview_json_path := Path(overview.json)).exists()
                and not skip_json
            ):
                LOGGER.info("Reading JSON for old year %g", year)
                json = JSON(year, is_current_year=False, fields=self._fields)
                if self._fields.get_bool_field(year, "json", "old"):
                    json.read_old_file(
                        overview_json_path,
                        positions=self._year_positions.get(int(year)),
                        tracks=self._tracks,
                        artists=self._year_artists.get(int(year)),
                    )
                else:
                    json.read_file(
                        overview_json_path,
                        positions=self._year_positions.get(int(year)),
                        tracks=self._tracks,
                        artists=self._year_artists.get(int(year)),
                    )
                self._year_positions[int(year)] = json.positions
                self._year_artists[int(year)] = json.artists
            else:
                # No JSON file, so use overview CSV (very old years)
                # These are overview CSV files with possibly multiple years
                # The current year position is stored in a "pos XXXX" field
                self._fields.update_year(
                    year, {"csv": {"pos": f"pos {int(year)}"}}
                )

            if (
                overview.csv
                and (overview_csv_path := Path(overview.csv)).exists()
            ):
                # Read CSV even if JSON exists for release year information
                LOGGER.info("Reading CSV for old year %g", year)
                csv = CSV(year, is_current_year=False, fields=self._fields)
                csv.read_file(
                    overview_csv_path,
                    positions=self._year_positions.get(int(year)),
                    tracks=self._tracks,
                    artists=self._year_artists.get(int(year)),
                )
                self._year_positions[int(year)] = csv.positions
                self._year_artists[int(year)] = csv.artists

    def _fill_old_year_overview(self) -> None:
        for key, track in self._tracks.items():
            for field, value in track.items():
                if (
                    field.isnumeric()
                    and (year := float(field)) < self.latest_year
                    and (pos := int(value)) > 0
                ):
                    year_positions = self._year_positions.setdefault(year, {})
                    year_positions.setdefault(pos, []).append(key)

                    year_artists = self._year_artists.setdefault(year, {})
                    chart = year_artists.setdefault(key[0], [])
                    if pos not in chart:
                        bisect.insort(chart, pos)

    @property
    @override
    def credits(self) -> Credits:
        return {
            "name": "NPO Radio 2 Top 2000",
            "publisher": "NPO",
            "url": "https://www.nporadio2.nl/top2000",
            "license": "LicenseRef-NPO",
            "terms": "https://npo.nl/overnpo/algemene-voorwaarden/algemene-voorwaarden-online",
        }
