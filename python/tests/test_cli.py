import json
from pathlib import Path

from era5ex.cli import main


def test_tile_cli_does_not_need_catalog(capsys):
    assert main(["tile", "--point", "105", "25", "--json"]) == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload[0]["id"] == "h14v03"


def test_plan_cli_json(catalog_path: Path, capsys):
    status = main(
        [
            "--catalog",
            str(catalog_path),
            "plan",
            "TXx",
            "--frequency",
            "monthly",
            "--tile",
            "h14v03",
            "--json",
        ]
    )
    assert status == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["file_count"] == 1

