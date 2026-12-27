import json
from pathlib import Path

from era5ex.cli import _client, build_parser, main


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


def test_cli_passes_data_base_url_through(monkeypatch):
    """The library takes data_base_url, so the CLI must expose it too.

    Without this the only way to point the CLI at a host is the environment
    variable, which contradicts the three documented ways of supplying an
    endpoint. Env is cleared so a stray ERA5EX_DATA_BASE_URL cannot make the
    assertion pass for the wrong reason.
    """
    monkeypatch.delenv("ERA5EX_DATA_BASE_URL", raising=False)
    args = build_parser().parse_args(
        ["--data-base-url", "https://mirror.example/era5ex", "tile", "--id", "h14v03"]
    )
    assert args.data_base_url == "https://mirror.example/era5ex"
    assert _client(args).data_base_url == "https://mirror.example/era5ex"


def test_cli_without_data_base_url_falls_back_to_env(monkeypatch):
    monkeypatch.setenv("ERA5EX_DATA_BASE_URL", "https://from-env.example")
    args = build_parser().parse_args(["tile", "--id", "h14v03"])
    assert args.data_base_url is None
    assert _client(args).data_base_url == "https://from-env.example"

