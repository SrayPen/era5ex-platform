"""The CLI's human-readable output had no coverage - only the --json paths did.

That is the output most users actually see, and a formatting error there (a
crash on an empty field, a mislabelled column) would ship unnoticed.
"""
from __future__ import annotations

from pathlib import Path

import pytest

from era5ex.cli import _human_bytes, main


def test_indices_table_has_a_header_and_one_row_per_index(catalog_path: Path, capsys):
    assert main(["--catalog", str(catalog_path), "indices"]) == 0
    lines = [l for l in capsys.readouterr().out.strip().split("\n") if l]
    assert lines[0].split("\t") == ["ID", "FAMILY", "THEME", "FREQUENCIES", "METRICS", "UNIT"]
    assert len(lines) > 1
    for row in lines[1:]:
        assert len(row.split("\t")) == 6, "every row must fill every column"


def test_indices_alias_list_behaves_identically(catalog_path: Path, capsys):
    main(["--catalog", str(catalog_path), "indices"])
    a = capsys.readouterr().out
    main(["--catalog", str(catalog_path), "list"])
    assert capsys.readouterr().out == a


def test_plan_text_output_reports_count_and_size(catalog_path: Path, capsys):
    status = main(["--catalog", str(catalog_path), "plan", "TXx",
                   "--frequency", "monthly", "--tile", "h14v03"])
    assert status == 0
    out = capsys.readouterr().out
    assert "Files: 1" in out
    assert "Size:" in out


def test_plan_filter_actually_narrows_the_result(catalog_path: Path, capsys):
    """Two tiles exist for TXx monthly; one tile must plan fewer files than both."""
    main(["--catalog", str(catalog_path), "plan", "TXx", "--frequency", "monthly", "--json"])
    import json
    both = json.loads(capsys.readouterr().out)["file_count"]
    main(["--catalog", str(catalog_path), "plan", "TXx", "--frequency", "monthly",
          "--tile", "h14v03", "--json"])
    one = json.loads(capsys.readouterr().out)["file_count"]
    assert one < both, "a tile filter that changes nothing would be a silent no-op"


def test_tile_text_output_for_a_point(catalog_path: Path, capsys):
    assert main(["tile", "--point", "112.5", "28.2"]) == 0
    assert "h14v03" in capsys.readouterr().out


def test_tile_accepts_a_bbox_and_an_id(capsys):
    assert main(["tile", "--bbox", "110", "20", "120", "30"]) == 0
    assert "h14v03" in capsys.readouterr().out
    assert main(["tile", "--id", "h14v03"]) == 0
    assert "h14v03" in capsys.readouterr().out


@pytest.mark.parametrize(
    "value,expected",
    [(0, "0 B"), (512, "512 B"), (1024, "1.00 KiB"), (1536, "1.50 KiB"),
     (1024 ** 2, "1.00 MiB"), (3 * 1024 ** 3, "3.00 GiB")],
)
def test_human_bytes_uses_binary_units_with_iec_names(value, expected):
    """1024-based sizes must be labelled KiB/MiB/GiB, not KB/MB/GB.

    The paper quotes the dataset as 56.5 GB (decimal); the CLI reports GiB.
    Both are correct because both are labelled - this test pins the labelling
    so the two can never silently converge on the same name for different maths.
    """
    assert _human_bytes(value) == expected


def test_human_bytes_reports_unknown_rather_than_crashing():
    """plan.total_bytes is None when the catalog omits sizes."""
    assert _human_bytes(None) == "unknown"
