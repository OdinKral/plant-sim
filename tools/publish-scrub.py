"""Never-list scrub over the tracked files and the lines added since a base ref (polish round 2, 2026-12-19).

Prints COUNTS and FILE NAMES only, never the matched text: the term lists are private and a log line is a leak.
This file holds no terms itself. It reads them from two private places named by environment variables:

  SCRUB_CHECKS_DIR  a folder with checks.py giving scrub_terms() and COMMON_WORDS (the identity-map gate of another
                    of the owner's sites; the publish gates of 0.3.0 and 0.4.0 used the same one)
  SCRUB_EXTRA       a text file, one extra term per line (home path, user name, private hosts, private folders ...)

usage:  SCRUB_CHECKS_DIR=... SCRUB_EXTRA=... python3 tools/publish-scrub.py [BASE_REF]     (exit 1 on any hit)
"""
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def pat(t):
    return re.compile(r"(?<![A-Za-z0-9])" + re.escape(t).replace(r"\ ", r"[ _-]") + r"(?![A-Za-z0-9])", re.IGNORECASE)


def main():
    checks, extra = os.environ.get("SCRUB_CHECKS_DIR"), os.environ.get("SCRUB_EXTRA")
    if not checks or not extra:
        print("publish-scrub: set SCRUB_CHECKS_DIR and SCRUB_EXTRA (see the header); NOT RUN")
        return 2
    sys.path.insert(0, checks)
    from checks import COMMON_WORDS, scrub_terms  # a private module, found at run time

    ident = [pat(t) for t in scrub_terms()]
    extras = [t.strip() for t in Path(extra).read_text(encoding="utf-8").splitlines() if t.strip() and not t.startswith("#")]
    ext = [(i, pat(t)) for i, t in enumerate(extras)]
    files = subprocess.run(["git", "-C", str(ROOT), "ls-files"], capture_output=True, text=True, check=True).stdout.split()
    bad = 0
    for f in files:
        try:
            s = (ROOT / f).read_text(encoding="utf-8")
        except (UnicodeDecodeError, IsADirectoryError, FileNotFoundError):
            continue
        n = sum(1 for p in ident for m in p.finditer(s) if m.group(0) not in COMMON_WORDS)
        k = {i: len(p.findall(s)) for i, p in ext}
        k = {i: c for i, c in k.items() if c}
        if n or k:
            bad += n + sum(k.values())
            print(f"  HIT {f}: identity {n}" + "".join(f", extra#{i} {c}" for i, c in k.items()))
    print(f"tree: {len(files)} files, {len(ident)} identity terms + {len(ext)} extra terms, {bad} hits")
    if len(sys.argv) > 1:
        diff = subprocess.run(["git", "-C", str(ROOT), "diff", f"{sys.argv[1]}..HEAD"], capture_output=True, text=True, check=True).stdout
        added = "\n".join(line for line in diff.splitlines() if line.startswith("+"))
        n = sum(1 for p in ident for m in p.finditer(added) if m.group(0) not in COMMON_WORDS) + sum(len(p.findall(added)) for _, p in ext)
        print(f"lines added since {sys.argv[1]}: {n} hits")
        bad += n
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
