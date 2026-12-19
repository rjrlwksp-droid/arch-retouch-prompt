"""Build the local-only Windows launcher from the explicitly served Studio files."""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
from importlib import metadata

if __package__:
    from .studio import PUBLIC
else:
    from studio import PUBLIC

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "dist"
WORK = ROOT / "build" / "local-launcher"


def main():
    if sys.platform != "win32" or sys.maxsize < 2**32:
        raise SystemExit("Use 64-bit Python on Windows.")
    package = metadata.distribution("pyinstaller")
    if int(package.version.split(".")[0]) < 6:
        raise SystemExit("PyInstaller 6 or newer is required.")
    license_path = next(
        package.locate_file(f) for f in package.files if f.name == "COPYING.txt"
    )
    licenses = {
        "Python.txt": Path(sys.base_prefix) / "LICENSE.txt",
        "PyInstaller.txt": Path(license_path),
        "Gongnyang.txt": ROOT / "references/gongnyang/LICENSE",
        "CONTRIBUTORS.md": ROOT / "CONTRIBUTORS.md",
    }
    notices = DEST / "notices"
    notices.mkdir(parents=True, exist_ok=True)
    params = [
        sys.executable, "-m", "PyInstaller", "--clean", "--noconfirm",
        "--noupx", "--onefile", "--windowed", "--name", "ArchRetouch",
        "--icon", str(ROOT / "studio/ArchRetouch.ico"),
        "--workpath", str(WORK), "--specpath", str(WORK),
        "--distpath", str(DEST),
    ]
    for name, source in licenses.items():
        shutil.copyfile(source, notices / name)
        params.extend(["--add-data", f"{notices / name}:notices"])
    assets = {Path("studio") / value[0] for value in PUBLIC.values()}
    assets.add(Path("references/gongnyang/palettes.json"))
    for relative in sorted(assets):
        source = ROOT / relative
        if source.is_symlink() or not source.is_file() or not source.resolve().is_relative_to(ROOT):
            raise SystemExit(f"Unexpected asset: {relative}")
        params.extend(["--add-data", f"{source}:{relative.parent}"])
    # No configuration, local runs, home directories or user files are data inputs.
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(("OPENAI_", "CODEX_", "AZURE_OPENAI_"))}
    subprocess.run([*params, str(ROOT / "ArchRetouch.pyw")], cwd=ROOT, env=env, check=True)
    exe = DEST / "ArchRetouch.exe"
    subprocess.run([str(exe), "--self-check"], check=True, timeout=60, cwd=DEST, env=env)
    digest = hashlib.sha256(exe.read_bytes()).hexdigest()
    (DEST / "SHA256SUMS.txt").write_text(f"{digest}  {exe.name}\n", encoding="ascii")
    print(f"Verified {exe.name}  {digest}")


if __name__ == "__main__":
    main()
