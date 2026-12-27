"""Package the built atlas and small private chart previews, excluding raw data."""
from pathlib import Path
import hashlib
import json
import tarfile

ROOT = Path(__file__).resolve().parents[1]


def main():
    previews = ROOT/"outputs/grid-previews"
    assert len(list((previews/"monthly").glob("*.json"))) == 66
    assert len(list((previews/"annual").glob("*.json"))) == 34
    destination = ROOT/"outputs/lan-deploy/era5ex-lan.tar.gz"
    with tarfile.open(destination,"w:gz",compresslevel=6) as bundle:
        for source,prefix in [(ROOT/"dist","dist"),(ROOT/"server","server"),(previews,"preview-data")]:
            for path in sorted(source.rglob("*")):
                if not path.is_file() or path.suffix in {".nc",".ipynb",".map",".pyc"} or "__pycache__" in path.parts:
                    continue
                relative = path.relative_to(source)
                if prefix == "dist" and relative.as_posix() == "client/catalog/files.json":
                    continue
                bundle.add(path,arcname=str(Path(prefix)/relative),recursive=False)
    checksum = hashlib.sha256(destination.read_bytes()).hexdigest()
    metadata = {"archive":str(destination),"sha256":checksum,"bytes":destination.stat().st_size,"monthly":66,"annual":34}
    (destination.parent/"release.json").write_text(json.dumps(metadata,indent=2),encoding="utf-8")
    print(json.dumps(metadata))


if __name__ == "__main__":
    main()
