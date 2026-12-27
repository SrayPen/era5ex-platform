"""Catalog loading and the schema tolerance around it.

`catalog.py` is the widest part of the library and the least exercised: it
accepts JSON or CSV, a single file or a directory, local paths or HTTP, and it
normalises records whose field names vary between producers. That tolerance is
deliberate, but it is exactly the kind of code where a silently wrong parse
(a size that fails to parse, a checksum that is quietly dropped) propagates
into every later step.
"""
from __future__ import annotations

import json
import socket
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

from era5ex.catalog import (
    Catalog,
    _bbox,
    _origin,
    _read_text,
    _records,
    _sha256,
    _size,
    _strings,
    _time_extent,
    default_catalog_url,
    load_payload,
    resolve_reference,
)
from era5ex.exceptions import CatalogError

DIGEST = "a" * 64


# ---------------------------------------------------------------- helpers

class TestRecords:
    def test_a_mapping_becomes_rows_keyed_by_id(self):
        rows = _records({"TXx": {"unit": "degC"}, "FD": {"unit": "days"}})
        assert {row["id"] for row in rows} == {"TXx", "FD"}
        assert rows[0]["unit"] in {"degC", "days"}

    def test_an_explicit_id_is_not_overwritten_by_the_key(self):
        rows = _records({"alias": {"id": "real", "unit": "1"}})
        assert rows[0]["id"] == "real"

    def test_a_list_keeps_only_mappings(self):
        assert _records([{"id": "a"}, "junk", 5, {"id": "b"}]) == [{"id": "a"}, {"id": "b"}]

    @pytest.mark.parametrize("value", [None, "a string", 42])
    def test_anything_else_is_empty(self, value):
        assert _records(value) == []


class TestStrings:
    @pytest.mark.parametrize(
        "value,expected",
        [
            ("a, b;c|d", ("a", "b", "c", "d")),
            (["x", None, " y "], ("x", "y")),
            ("solo", ("solo",)),
            (None, ()),
            ("", ()),
            (7, ("7",)),
        ],
    )
    def test_splitting_and_cleaning(self, value, expected):
        assert _strings(value) == expected

    def test_duplicates_collapse_but_order_survives(self):
        assert _strings("b, a, b, c") == ("b", "a", "c")


class TestBbox:
    def test_a_sequence_is_taken_as_west_south_east_north(self):
        assert _bbox([1, 2, 3, 4]) == (1.0, 2.0, 3.0, 4.0)

    def test_extra_elements_are_ignored(self):
        assert _bbox([1, 2, 3, 4, 5, 6]) == (1.0, 2.0, 3.0, 4.0)

    @pytest.mark.parametrize(
        "value",
        [
            {"west": 1, "south": 2, "east": 3, "north": 4},
            {"xmin": 1, "ymin": 2, "xmax": 3, "ymax": 4},
            {"min_lon": 1, "min_lat": 2, "max_lon": 3, "max_lat": 4},
            {"minx": 1, "miny": 2, "maxx": 3, "maxy": 4},
        ],
    )
    def test_every_accepted_mapping_spelling(self, value):
        assert _bbox(value) == (1.0, 2.0, 3.0, 4.0)

    @pytest.mark.parametrize("value", [None, "1,2,3,4", [1, 2, 3], ["a", "b", "c", "d"], 5])
    def test_unusable_input_is_none_rather_than_a_guess(self, value):
        assert _bbox(value) is None


class TestSize:
    @pytest.mark.parametrize(
        "value,expected",
        [(123, 123), ("123", 123), ("1,234,567", 1234567), (0, 0),
         (None, None), ("", None), ("big", None), (-5, None)],
    )
    def test_parsing(self, value, expected):
        assert _size(value) == expected


class TestSha256:
    def test_plain_field(self):
        assert _sha256({"sha256": DIGEST}) == DIGEST

    @pytest.mark.parametrize("prefix", ["sha256:", "sha256-", "sha-256:"])
    def test_common_prefixes_are_stripped(self, prefix):
        assert _sha256({"sha256": prefix + DIGEST}) == DIGEST

    def test_uppercase_is_normalised(self):
        assert _sha256({"sha256": DIGEST.upper()}) == DIGEST

    def test_nested_checksums_mapping(self):
        assert _sha256({"checksums": {"sha-256": DIGEST}}) == DIGEST

    def test_generic_checksum_and_hash_fields(self):
        assert _sha256({"checksum": DIGEST}) == DIGEST
        assert _sha256({"hash": DIGEST}) == DIGEST

    @pytest.mark.parametrize(
        "record",
        [{}, {"sha256": "deadbeef"}, {"sha256": 12345}, {"sha256": "z" * 64},
         {"checksums": {"md5": "0" * 32}}],
    )
    def test_anything_not_a_64_hex_digest_is_dropped(self, record):
        """A half-recognised checksum is worse than none: it would validate nothing."""
        assert _sha256(record) is None


class TestTimeExtent:
    @pytest.mark.parametrize(
        "record",
        [
            {"start": "1950", "end": "2025"},
            {"time_start": "1950", "time_end": "2025"},
            {"start_date": "1950", "end_date": "2025"},
            {"temporal_extent": {"start": "1950", "end": "2025"}},
            {"time_range": {"from": "1950", "to": "2025"}},
            {"interval": ["1950", "2025"]},
        ],
    )
    def test_every_accepted_spelling(self, record):
        assert _time_extent(record) == ("1950", "2025")

    def test_a_single_datetime_fills_both_ends(self):
        assert _time_extent({"datetime": "1990-06"}) == ("1990-06", "1990-06")

    def test_explicit_fields_win_over_an_extent(self):
        record = {"start": "1961", "temporal_extent": {"start": "1950", "end": "2025"}}
        assert _time_extent(record) == ("1961", "2025")

    def test_missing_is_none_not_empty_string(self):
        assert _time_extent({}) == (None, None)
        assert _time_extent({"start": ""}) == (None, None)


class TestReferences:
    def test_absolute_urls_pass_through(self):
        assert resolve_reference("https://h/x.nc", "https://b/c/") == "https://h/x.nc"

    def test_relative_hrefs_resolve_against_the_catalog(self):
        assert resolve_reference("a/x.nc", "https://b/c/") == "https://b/c/a/x.nc"

    def test_backslashes_are_normalised_before_joining(self):
        """A Windows-style relative href must not become an opaque segment."""
        assert resolve_reference("a\\x.nc", "https://b/c/") == "https://b/c/a/x.nc"

    def test_an_absolute_local_path_becomes_a_file_uri(self, tmp_path):
        target = tmp_path / "x.nc"
        assert resolve_reference(str(target), "https://b/c/").startswith("file://")

    def test_origin_of_a_local_path_is_a_file_uri(self, tmp_path):
        assert _origin(str(tmp_path)).startswith("file://")

    def test_origin_of_an_http_reference_is_unchanged(self):
        assert _origin("https://h/catalog.json") == "https://h/catalog.json"


def test_default_catalog_url_prefers_the_environment(monkeypatch):
    monkeypatch.setenv("ERA5EX_CATALOG_URL", "https://mirror.example/catalog/")
    assert default_catalog_url() == "https://mirror.example/catalog/"
    monkeypatch.delenv("ERA5EX_CATALOG_URL")
    assert default_catalog_url().startswith("http")


# ------------------------------------------------------------ load_payload

class TestLoadPayloadLocal:
    def test_a_mapping_is_returned_as_is(self):
        payload, origin = load_payload({"files": [{"id": "a"}]}, timeout=1)
        assert payload["files"][0]["id"] == "a"
        assert origin.startswith("memory://")

    def test_a_bare_list_is_treated_as_files(self, tmp_path):
        path = tmp_path / "catalog.json"
        path.write_text(json.dumps([{"id": "a"}]), encoding="utf-8")
        payload, _ = load_payload(str(path), timeout=1)
        assert payload["files"] == [{"id": "a"}]

    def test_a_csv_becomes_file_records(self, tmp_path):
        path = tmp_path / "files.csv"
        path.write_text("layer_id,frequency\nTXx,monthly\n", encoding="utf-8")
        payload, _ = load_payload(str(path), timeout=1)
        assert payload["files"] == [{"layer_id": "TXx", "frequency": "monthly"}]

    def test_a_tsv_uses_tabs(self, tmp_path):
        path = tmp_path / "files.tsv"
        path.write_text("layer_id\tfrequency\nTXx\tmonthly\n", encoding="utf-8")
        payload, _ = load_payload(str(path), timeout=1)
        assert payload["files"] == [{"layer_id": "TXx", "frequency": "monthly"}]

    def test_a_directory_merges_the_four_documents(self, tmp_path):
        (tmp_path / "indices.json").write_text(
            json.dumps({"indices": [{"id": "TXx"}], "license": "CC BY 4.0"}), encoding="utf-8")
        (tmp_path / "files.json").write_text(
            json.dumps({"files": [{"id": "f1"}]}), encoding="utf-8")
        (tmp_path / "availability.json").write_text(
            json.dumps({"rows": [{"index_id": "TXx"}]}), encoding="utf-8")
        payload, origin = load_payload(str(tmp_path), timeout=1)
        assert payload["indices"] == [{"id": "TXx"}]
        assert payload["files"] == [{"id": "f1"}]
        assert payload["availability"] == [{"index_id": "TXx"}]   # read from "rows"
        assert payload["license"] == "CC BY 4.0"                  # shared field carried over
        assert origin.endswith("catalog.json")

    def test_a_directory_with_none_of_the_documents_names_what_it_looked_for(self, tmp_path):
        (tmp_path / "unrelated.txt").write_text("hello", encoding="utf-8")
        with pytest.raises(CatalogError, match=r"No indices\.json.*files\.json"):
            load_payload(str(tmp_path), timeout=1)

    def test_invalid_json_in_a_directory_names_the_offending_file(self, tmp_path):
        (tmp_path / "files.json").write_text("{ not json", encoding="utf-8")
        with pytest.raises(CatalogError, match="not valid JSON"):
            load_payload(str(tmp_path), timeout=1)

    def test_a_document_that_is_not_an_object_is_rejected(self, tmp_path):
        (tmp_path / "files.json").write_text("[1, 2, 3]", encoding="utf-8")
        with pytest.raises(CatalogError, match="must contain an object"):
            load_payload(str(tmp_path), timeout=1)

    def test_invalid_json_in_a_single_file_is_reported(self, tmp_path):
        path = tmp_path / "catalog.json"
        path.write_text("{ nope", encoding="utf-8")
        with pytest.raises(CatalogError, match="not valid JSON"):
            load_payload(str(path), timeout=1)

    def test_a_scalar_root_is_rejected(self, tmp_path):
        path = tmp_path / "catalog.json"
        path.write_text('"just a string"', encoding="utf-8")
        with pytest.raises(CatalogError, match="must be an object or a list"):
            load_payload(str(path), timeout=1)

    def test_a_utf8_bom_does_not_break_parsing(self, tmp_path):
        path = tmp_path / "catalog.json"
        path.write_text(json.dumps({"files": []}), encoding="utf-8-sig")
        payload, _ = load_payload(str(path), timeout=1)
        assert payload["files"] == []


class TestReadText:
    def test_a_directory_falls_back_to_known_filenames(self, tmp_path):
        (tmp_path / "manifest.json").write_text('{"files": []}', encoding="utf-8")
        text, origin = _read_text(str(tmp_path), timeout=1)
        assert json.loads(text) == {"files": []}
        assert origin.endswith("manifest.json")

    def test_a_directory_with_nothing_recognisable_is_an_error(self, tmp_path):
        with pytest.raises(CatalogError, match="No catalog.json"):
            _read_text(str(tmp_path), timeout=1)

    def test_a_missing_file_is_reported_as_a_catalog_error(self, tmp_path):
        with pytest.raises(CatalogError, match="Unable to load catalog"):
            _read_text(str(tmp_path / "absent.json"), timeout=1)


# -------------------------------------------------------------- over HTTP

def _serve(documents: dict[str, str]):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def do_GET(self):
            name = self.path.lstrip("/")
            body = documents.get(name)
            if body is None:
                self.send_response(404)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            encoded = body.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(encoded)))
            self.end_headers()
            self.wfile.write(encoded)

    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{port}/"


@pytest.fixture
def no_proxy(monkeypatch):
    for var in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("NO_PROXY", "*")


class TestLoadPayloadHttp:
    def test_a_trailing_slash_url_merges_the_four_documents(self, no_proxy):
        server, base = _serve({
            "indices.json": json.dumps({"indices": [{"id": "TXx"}], "dataset_id": "era5-ex"}),
            "collections.json": json.dumps({"collections": [{"id": "monthly-v1"}]}),
            "files.json": json.dumps({"files": [{"id": "f1"}]}),
            "availability.json": json.dumps({"rows": [{"index_id": "TXx"}]}),
        })
        try:
            payload, origin = load_payload(base, timeout=10)
        finally:
            server.shutdown()
        assert payload["indices"] == [{"id": "TXx"}]
        assert payload["collections"] == [{"id": "monthly-v1"}]
        assert payload["files"] == [{"id": "f1"}]
        assert payload["availability"] == [{"index_id": "TXx"}]
        assert payload["dataset_id"] == "era5-ex"
        assert origin.endswith("catalog.json")

    def test_missing_documents_are_skipped_rather_than_fatal(self, no_proxy):
        """A catalogue that publishes only files.json is still usable."""
        server, base = _serve({"files.json": json.dumps({"files": [{"id": "f1"}]})})
        try:
            payload, _ = load_payload(base, timeout=10)
        finally:
            server.shutdown()
        assert payload["files"] == [{"id": "f1"}]
        assert payload.get("indices", []) == []

    def test_a_document_that_is_not_json_is_skipped(self, no_proxy):
        server, base = _serve({
            "indices.json": "<html>not json</html>",
            "files.json": json.dumps({"files": [{"id": "f1"}]}),
        })
        try:
            payload, _ = load_payload(base, timeout=10)
        finally:
            server.shutdown()
        assert payload["files"] == [{"id": "f1"}]

    def test_a_url_serving_nothing_is_an_error(self, no_proxy):
        server, base = _serve({})
        try:
            with pytest.raises(CatalogError, match="No catalog documents"):
                load_payload(base, timeout=10)
        finally:
            server.shutdown()

    def test_a_single_json_url_is_loaded_directly(self, no_proxy):
        server, base = _serve({"catalog.json": json.dumps({"files": [{"id": "f1"}]})})
        try:
            payload, origin = load_payload(base + "catalog.json", timeout=10)
        finally:
            server.shutdown()
        assert payload["files"] == [{"id": "f1"}]
        assert origin.endswith("catalog.json")


# ------------------------------------------------------- Catalog behaviour

class TestCatalogNormalisation:
    def test_records_are_normalised_from_varied_field_names(self):
        catalog = Catalog({
            "files": [{
                "layer_id": "TXx",
                "frequency": "monthly",
                "filename": "TXx_monthly.nc",
                "storage_key": "global/monthly/TXx_monthly.nc",
                "bytes": "1,234",
                "sha256": "SHA256:" + DIGEST,
                "status": "ready",
            }],
        })
        asset = catalog.files[0]
        assert asset.size == 1234
        assert asset.sha256 == DIGEST
        assert asset.storage_key == "global/monthly/TXx_monthly.nc"

    def test_an_empty_catalog_raises_rather_than_returning_nothing(self):
        """A catalogue with no records cannot serve anyone, so it fails loudly.

        Returning an empty Catalog would push the failure to a later step, where
        it would look like "your selection matched nothing" instead of "the
        catalogue is broken".
        """
        with pytest.raises(CatalogError, match="no usable index or file records"):
            Catalog({"files": []})


class TestCatalogVocabularyAliases:
    """The catalogue JSON and the dataclass spell some fields differently.

    Someone who has read indices.json will reasonably write `row.title`,
    `row.units` or `asset.href`. Raising AttributeError at them is a pointless
    papercut, so both spellings resolve.
    """

    @pytest.fixture
    def record(self):
        return Catalog({
            "indices": [{
                "id": "TX90p",
                "title": "Warm days",
                "definition": "Percentage of days above the calendar-day 90th percentile.",
                "units": "%",
                "recombines_to_annual_by": "daymean",
                "family": "single",
                "frequencies": ["monthly", "annual"],
            }],
        }).indices[0]

    def test_title_and_label_are_the_same_value(self, record):
        assert record.title == record.label == "Warm days"

    def test_units_and_unit_are_the_same_value(self, record):
        assert record.units == record.unit == "%"

    def test_definition_and_description_are_the_same_value(self, record):
        assert record.definition == record.description
        assert record.definition.startswith("Percentage of days")

    def test_the_aggregation_rule_is_a_real_field_not_buried_in_raw(self, record):
        """It is the attribute the whole product turns on; .raw is not good enough."""
        assert record.recombines_to_annual_by == "daymean"
        assert record.to_dict()["recombines_to_annual_by"] == "daymean"

    def test_the_older_recombination_spelling_is_also_accepted(self):
        record = Catalog({
            "indices": [{"id": "CDD", "recombination": "none"}],
        }).indices[0]
        assert record.recombines_to_annual_by == "none"

    def test_a_missing_rule_is_empty_rather_than_absent(self):
        record = Catalog({"indices": [{"id": "X"}]}).indices[0]
        assert record.recombines_to_annual_by == ""

    def test_asset_href_mirrors_url(self):
        catalog = Catalog({
            "files": [{"layer_id": "TXx", "filename": "a.nc", "href": "https://h/a.nc"}],
        })
        asset = catalog.files[0]
        assert asset.href == asset.url == "https://h/a.nc"

    def test_asset_href_is_none_when_no_endpoint_serves_the_file(self):
        catalog = Catalog({
            "files": [{"layer_id": "TXx", "filename": "a.nc",
                       "storage_key": "global/monthly/a.nc", "href": None}],
        })
        assert catalog.files[0].href is None
