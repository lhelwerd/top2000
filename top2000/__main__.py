"""
Parse lists of song tracks in the NPO Radio 2 Top 2000 from various years.
"""

import logging
import sys
from collections import deque
from dataclasses import dataclass, field
from itertools import zip_longest

from .logging import LOGGER
from .output.base import Format
from .readers.base import Base as ReaderBase
from .readers.multi import Filenames, OldFiles, Years


@dataclass
class Arguments:
    """
    Arguments parsed from the command line.
    """

    remainder: list[str]
    readers: list[type[ReaderBase]]
    outputs: list[type[Format]]
    latest_year: float | None = None


@dataclass
class YearContext:
    """
    Context of selected years, such as limits.
    """

    current_year: float
    latest_year: float | None = None
    old_data_available: bool = False
    readers: list[ReaderBase] = field(default_factory=list[ReaderBase])


def _parse_first_args(argv: deque[str]) -> Arguments:
    readers: list[type[ReaderBase]] = []
    outputs: list[type[Format]] = []
    latest_year: float | None = None
    parsed_first = False
    try:
        while argv:
            readers.append(ReaderBase.get_reader(argv[0]))
            _ = argv.popleft()
            parsed_first = True
    except KeyError:
        pass
    if not readers:
        readers.append(ReaderBase.get_reader("multi"))

    try:
        while argv:
            outputs.append(Format.get_format(argv[0]))
            _ = argv.popleft()
            parsed_first = True
    except KeyError:
        pass
    if not outputs:
        outputs.append(Format.get_format("csv"))

    if argv:
        try:
            latest_year = float(argv.popleft())
            parsed_first = True
        except ValueError:
            if not parsed_first:
                raise

    return Arguments(list(argv), readers, outputs, latest_year)


def _sort_year(old_year: float) -> float:
    if int(old_year) == old_year:
        return old_year
    # Sort "extra" years to be earlier than the year itself, so that they are
    # handled afterwards.
    return old_year - 1


def _parse_year_args(
    reader: Years, argv: list[str], current_year: float
) -> tuple[Filenames, OldFiles]:
    current_names = reader.format_filenames(Filenames(*argv[0:2]))
    try:
        if len(argv) > 4:
            # Triples of year, CSV filename, JSON filename
            old: OldFiles = tuple(
                (year, Filenames(csv_name, json_name))
                for year, csv_name, json_name in zip(
                    (float(year) for year in argv[2::3]),
                    argv[3::3],
                    argv[4::3],
                    strict=True,
                )
            )
        elif len(argv) > 2:
            # Single year using formats from arguments or from fields
            csv_name_format = argv[0] if "{}" in argv[0] else None
            json_name_format = argv[1] if "{}" in argv[1] else None
            year = float(argv[2])
            old = (
                (
                    year,
                    reader.format_filenames(
                        Filenames(csv=csv_name_format, json=json_name_format),
                        year=year,
                    ),
                ),
            )
        else:
            old_years: set[float] = set(
                range(int(reader.first_csv_year), int(current_year))
            )
            old_years.update(reader.years)
            old_years.discard(current_year)
            old = tuple(
                (year, reader.format_filenames(year=year))
                for year in sorted(old_years, reverse=True, key=_sort_year)
            )
    except ValueError:
        # One of the first arguments in triples was not a year, skip them all
        old = ()

    return current_names, old


def _select_year(
    current_year: float, latest_year: float | None, year: float | None
) -> float:
    if year is not None:
        return year
    if latest_year is not None:
        return latest_year
    return current_year


def _read_year(
    context: YearContext,
    reader: ReaderBase | None,
    inputter: type[ReaderBase],
    year: float | None,
    arguments: Arguments,
) -> YearContext:
    if (
        reader is not None
        and reader.has_multiple_years
        and len(reader.positions) >= ReaderBase.expected_positions
    ):
        reader.year = context.current_year = _select_year(
            context.current_year, arguments.latest_year, year
        )
        LOGGER.debug(
            "Selecting year %d from existing multi-reader %r",
            context.current_year,
            reader,
        )
        latest_year = (
            arguments.latest_year
            if arguments.latest_year is not None
            else context.current_year
        )
        context.old_data_available = True
    else:
        reader = inputter(year=year)
        if arguments.latest_year is None:
            context.current_year = latest_year = reader.latest_year
            context.old_data_available = True
        else:
            context.current_year = _select_year(
                context.current_year, arguments.latest_year, year
            )
            latest_year = max(arguments.latest_year, reader.latest_year)

        LOGGER.debug(
            "Reading year %d with reader %r", context.current_year, reader
        )
        if isinstance(reader, Years):
            reader.read_files(
                *_parse_year_args(
                    reader, arguments.remainder, context.current_year
                )
            )
        else:
            reader.read()

    return YearContext(
        context.current_year, latest_year, context.old_data_available, [reader]
    )


def _write_year(
    outputs: list[type[Format]],
    context: YearContext,
) -> bool:
    for output in outputs:
        formatter = output(
            ReaderBase.first_year,
            context.current_year,
            context.latest_year
            if context.latest_year is not None
            else context.current_year,
        )
        for output_format in formatter.output_names:
            LOGGER.info(
                "Writing file format %s year %d",
                output_format,
                context.current_year,
            )
            if not formatter.output_file(
                context.readers.copy(),
                output_format,
                old_data_available=context.old_data_available,
            ):
                return False

    return True


def main(argv: list[str] | None = None) -> int:
    """
    Main entry point.
    """

    if argv is None:
        argv = sys.argv[1:]

    LOGGER.setLevel(logging.INFO)

    try:
        arguments = _parse_first_args(deque(argv))
        argv = arguments.remainder
    except ValueError:
        print(
            "Usage: python3 -m top2000 [inputs...] [outputs...] [latest_year]",
            file=sys.stderr,
        )
        print(
            "                          [current_csv] [current_json]",
            file=sys.stderr,
        )
        print(
            "                          [old_year] [old_csv] [old_json] ...",
            file=sys.stderr,
        )
        return 0

    context = YearContext(
        current_year=ReaderBase.first_year,
        latest_year=arguments.latest_year,
        old_data_available=False,
        readers=[],
    )
    years = deque((context.latest_year,))
    while years:
        year = years.popleft()

        for index, (reader, inputter) in enumerate(
            zip_longest(context.readers, arguments.readers)
        ):
            result = _read_year(context, reader, inputter, year, arguments)
            context.readers[index : index + 1] = result.readers

        if year is None:
            year = context.current_year
        if context.old_data_available and year - 1 >= ReaderBase.first_year:
            years.append(year - 1)

        if not _write_year(arguments.outputs, context):
            return 1

    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
