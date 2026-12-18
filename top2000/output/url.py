"""
URL output.
"""

import math
from base64 import urlsafe_b64encode
from collections import Counter
from pathlib import Path
from zlib import compress

from typing_extensions import override

from ..logging import LOGGER
from ..readers.base import Base as ReaderBase, Row
from .base import Format


@Format.register("url")
class URL(Format):
    """
    URL with specific fields for upload import.
    """

    @override
    def output_file(
        self,
        readers: list[ReaderBase],
        output_format: str,
        path: Path | None = None,
        old_data_available: bool = False,
    ) -> bool:
        if not readers:
            return False

        reverse = self._get_bool_setting(output_format, "reverse")
        fields = self._get_dict_setting(output_format, "fields")
        resolutions = self._get_dict_setting(output_format, "resolutions")
        self.reset()

        parameters: dict[str, list[int]] = {}
        for reader in readers:
            relevant = self._check_relevance(reader, fields)

            if relevant:
                self._include_parameters(
                    reader, parameters, fields, reverse, resolutions
                )

        anchor = "/".join(
            f"{parameter}/{self._encode(values)}"
            for parameter, values in parameters.items()
        )
        website = str(self._settings.get(output_format, {}).get("website", ""))
        url = f"{website}#/upload/{anchor}"
        LOGGER.info("URL (%s): %s", self._current_year, url)
        LOGGER.debug("Length of URL: %d anchor: %d)", len(url), len(anchor))

        return True

    def _check_relevance(
        self, reader: ReaderBase, fields: dict[str, str]
    ) -> bool:
        for field in fields:
            field = self._format_original_field(field)
            if all(
                field in reader.tracks[position[0]]
                for position in reader.positions.values()
            ):
                return True
        return False

    def _include_parameters(
        self,
        reader: ReaderBase,
        parameters: dict[str, list[int]],
        fields: dict[str, str],
        reverse: bool,
        resolutions: dict[str, str],
    ) -> None:
        reader_keys = self._sort_positions(reader.positions, reverse)
        previous = None
        for position, keys in reader_keys:
            self._check_position(position, reverse)
            for field, translation in fields.items():
                parameters.setdefault(translation, []).append(
                    self._format_field(
                        reader.tracks[keys[0]],
                        previous,
                        field,
                        resolutions,
                    )
                )
            previous = reader.tracks[keys[0]]

    def _format_field(
        self,
        row: Row,
        previous_row: Row | None,
        field: str,
        resolutions: dict[str, str],
    ) -> int:
        resolution = int(resolutions.get(field, 0))
        field = self._format_original_field(field)
        current = row[field]
        previous = previous_row.get(field) if previous_row is not None else None
        match current, previous:
            case str(), _:
                return int.from_bytes(current.encode())
            case bool(), _:
                return 1 if current else 0
            case int(), int():
                return round(current / resolution) - round(
                    previous / resolution
                )
            case int(), None:
                return round(current / resolution)
            case _, _:
                raise ValueError(
                    f"Cannot format field {current!r} (previous: {previous!r})"
                )

    def _encode(self, values: list[int]) -> str:
        payload = bytearray()
        first = values[0]
        base = self._best_base(values[1:])
        small = 0
        for value in values[1:]:
            offset = value - base
            if 0 <= offset < 255:
                payload.append(offset)
                small += 1
            else:
                payload.append(0xFF)
                payload += self._encode_varint(self._encode_zigzag(offset))

        LOGGER.debug(
            "first: %d, base: %d, small: %d, big: %d",
            first,
            base,
            small,
            len(values) - small - 1,
        )
        self._inspect_deltas(values[1:])

        result = b""
        for number in (first, base):
            encoded = self._encode_zigzag(number)
            length = (encoded.bit_length() + 7) // 8
            result += b"".join((length.to_bytes(1), encoded.to_bytes(length)))

        result += payload

        return (
            urlsafe_b64encode(compress(result, level=9, wbits=-15))
            .rstrip(b"=")
            .decode("ascii")
        )

    @staticmethod
    def _inspect_deltas(values: list[int], width: int = 255) -> None:
        ds = [values[i] - values[i - 1] for i in range(1, len(values))]
        s = sorted(ds)
        n = len(s)

        best_b = s[0]
        best_count = 0
        left = 0
        for right, val in enumerate(s):
            while val - s[left] >= width:
                left += 1
            if right - left + 1 > best_count:
                best_count = right - left + 1
                best_b = s[left]

        def pct(p: float) -> int:
            idx = min(n - 1, max(0, round((p / 100) * (n - 1))))
            return s[idx]

        below = [d for d in ds if d < best_b]
        above = [d for d in ds if d >= best_b + width]
        counts = Counter(ds)
        entropy_bits = -sum((c / n) * math.log2(c / n) for c in counts.values())

        LOGGER.debug(
            "count=%d (deltas=%d), first=%d", len(values), n, values[0]
        )
        LOGGER.debug(
            "min=%d, max=%d, unique_deltas=%d", s[0], s[-1], len(counts)
        )
        LOGGER.debug(
            "percentiles: %s",
            ", ".join(
                f"p{v} = {pct(v)}" for v in (1, 5, 10, 25, 50, 75, 90, 95, 99)
            ),
        )
        LOGGER.debug(
            "best_base=%d, window=[%d, %d], in_window=%d",
            best_b,
            best_b,
            best_b + width - 1,
            best_count,
        )
        LOGGER.debug(
            "below_window=%d (sample=%r)", len(below), sorted(below)[:10]
        )
        LOGGER.debug(
            "above_window=%d (sample=%r)", len(above), sorted(above)[:10]
        )
        LOGGER.debug("mod60_unique=%d", len(Counter(d % 60 for d in ds)))
        LOGGER.debug(
            "shannon_entropy=%.2f bits/delta (~%d base64url chars floor)",
            entropy_bits,
            math.ceil(n * entropy_bits / 8 * 4 / 3),
        )

    @staticmethod
    def _encode_varint(value: int) -> bytearray:
        result = bytearray()
        while value >= 0x80:
            byte = value & 0x7F
            value >>= 7
            if value:
                result.append(byte | 0x80)
            else:
                result.append(byte)

        result.append(value)
        return result

    @staticmethod
    def _encode_zigzag(value: int) -> int:
        return value << 1 if value >= 0 else ((-value << 1) - 1)

    @staticmethod
    def _best_base(ds: list[int], width: int = 255) -> int:
        s = sorted(ds)
        best_b = s[0]
        best_count = 0
        left = 0
        for right, val in enumerate(s):
            while val - s[left] >= width:
                left += 1
            count = right - left + 1
            if count > best_count:
                best_count = count
                best_b = s[left]
        return best_b
