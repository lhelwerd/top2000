"""
Multiple file reader.
"""

import bisect
from pathlib import Path
from typing import final

from typing_extensions import override

from ..logging import LOGGER
from .base import Artists, Base, FieldHolder, Positions, Row
from .csv import CSV
from .json import JSON

OldFiles = tuple[tuple[float, str | None, str | None], ...]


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
        csv_name_format: str | None = None,
        json_name_format: str | None = None,
        *,
        year: float | None = None,
    ) -> tuple[str | None, str | None]:
        """
        Format CSV and JSON filenames for a particular year.
        """

        if year is None:
            year = self._year

        if self._fields.get(year, {}).get("csv") == {}:
            csv_name = None
        else:
            if csv_name_format is None:
                csv_name_format = self._fields.get_str_field(
                    year, "csv", "name", self.csv_name_format
                )
            csv_name = csv_name_format.format(int(year))

        if self._fields.get(year, {}).get("json") == {}:
            json_name = None
        else:
            if json_name_format is None:
                json_name_format = self._fields.get_str_field(
                    year, "json", "name", self.json_name_format
                )

            json_name = json_name_format.format(int(year))

        return csv_name, json_name

    @override
    def read(self) -> None:
        csv_name, json_name = self.format_filenames()
        self.read_files(csv_name, json_name)

    def read_files(
        self,
        current_year_csv: str | None = None,
        current_year_json: str | None = None,
        old: OldFiles | None = None,
    ) -> None:
        """
        Read JSON and/or CSV files for the current year as well as older years.
        """

        self.reset()
        has_current_year = False

        # Read current year
        if current_year_json is not None and current_year_json != "":
            json = JSON(self._year, fields=self._fields)
            json.read_file(
                Path(current_year_json),
                positions=self._year_positions.get(self._year),
                tracks=self._tracks,
                artists=self._artists,
            )
            self._positions = self._year_positions[self._year] = json.positions
            self._artists = self._year_artists[self._year] = json.artists
            has_current_year = True
        if current_year_csv is not None and current_year_csv != "":
            csv = CSV(self._year, fields=self._fields)
            csv.read_file(
                Path(current_year_csv),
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

        for year, overview_csv_name, overview_json_name in old:
            skip_json = self._fields.get_bool_field(year, "json", "skip")
            if (
                overview_json_name
                and (overview_json_path := Path(overview_json_name)).exists()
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
                overview_csv_name
                and (overview_csv_path := Path(overview_csv_name)).exists()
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
    def credits(self) -> Row:
        return {
            "name": "NPO Radio 2 Top 2000",
            "publisher": "NPO",
            "url": "https://www.nporadio2.nl/top2000",
            "terms": "https://npo.nl/overnpo/algemene-voorwaarden/algemene-voorwaarden-online",
        }
