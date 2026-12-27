"""Package private monthly map rasters separately from lightweight web releases."""
from pathlib import Path
import hashlib
import json
import tarfile

ROOT=Path(__file__).resolve().parents[1]
SOURCE=ROOT/"outputs/map-rasters"


def main():
    manifest=json.loads((SOURCE/"manifest.json").read_text(encoding="utf-8"))
    assert len(manifest["ids"])==66
    target=ROOT/"outputs/lan-deploy/era5ex-monthly-maps.tar.gz"
    with tarfile.open(target,"w:gz",compresslevel=1) as bundle:
        bundle.add(SOURCE/"manifest.json",arcname="manifest.json")
        for n,identifier in enumerate(manifest["ids"],1):
            metadata=json.loads((SOURCE/f"{identifier}.json").read_text(encoding="utf-8"))
            assert (SOURCE/f"{identifier}.bin").stat().st_size==metadata["months"]*metadata["width"]*metadata["height"]*2
            for extension in ["json","bin"]:
                bundle.add(SOURCE/f"{identifier}.{extension}",arcname=f"{identifier}.{extension}")
            if n%8==0 or n==66:print(f"Packaged {n}/66 spatial layers",flush=True)
    with target.open("rb") as stream:checksum=hashlib.file_digest(stream,"sha256").hexdigest()
    result={"archive":str(target),"sha256":checksum,"bytes":target.stat().st_size,"layers":66,"months":912}
    (target.parent/"map-release.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
    print(json.dumps(result),flush=True)


if __name__=="__main__":main()
