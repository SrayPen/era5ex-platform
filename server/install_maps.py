"""Verify and install private map data, outside all web static directories."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import tarfile


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive",type=Path)
    parser.add_argument("--sha256",required=True)
    args=parser.parse_args()
    with args.archive.open("rb") as stream:checksum=hashlib.file_digest(stream,"sha256").hexdigest()
    assert checksum==args.sha256,"Map archive checksum mismatch"
    root=Path.home()/"psl_project/ERA5EX_Atlas"
    target=root/"private-maps"/checksum[:16]
    if not (target/"READY").exists():
        target.mkdir(parents=True,exist_ok=True)
        with tarfile.open(args.archive) as bundle:
            members=bundle.getmembers()
            for member in members:
                resolved=(target/member.name).resolve()
                if not resolved.is_relative_to(target.resolve()) or member.issym() or member.islnk():raise ValueError("Unsafe map archive member")
                if not member.isfile() or Path(member.name).suffix not in {".json",".bin"}:raise ValueError("Unexpected map archive member")
            bundle.extractall(target,members=members,filter="data")
        manifest=json.loads((target/"manifest.json").read_text())
        assert manifest["layers"]==66 and len(manifest["ids"])==66
        for identifier in manifest["ids"]:
            metadata=json.loads((target/f"{identifier}.json").read_text())
            assert metadata["id"]==identifier and metadata["months"]==912 and metadata["resolution_degrees"]==1
            assert (target/f"{identifier}.bin").stat().st_size==metadata["width"]*metadata["height"]*metadata["months"]*2
        (target/"READY").write_text(checksum)
    current=root/"map-data"
    if current.exists() and not current.is_symlink():raise ValueError("Map data alias must be a symlink")
    if current.is_symlink():assert current.resolve().is_relative_to((root/"private-maps").resolve())
    temporary=root/f".map-data-{os.getpid()}"
    temporary.symlink_to(target,target_is_directory=True);temporary.replace(current)
    print("Private monthly spatial data installed: 66 layers x 912 months",flush=True)


if __name__=="__main__":main()
