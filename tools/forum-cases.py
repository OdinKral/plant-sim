"""tools/forum-cases.py: check cases/forum-cases.yaml and print its coverage table.

    python3 tools/forum-cases.py            # check; exit 1 and list problems if any
    python3 tools/forum-cases.py --table    # also print the family x symptom table (markdown) for docs/FORUM-CASES.md
    python3 tools/forum-cases.py --verify CACHE_DIR   # re-read each source (defuddle, network) and test every quote verbatim

Needs PyYAML (python3-yaml on Ubuntu). A docs tool only: no page loads the YAML.
Checks: required fields, known family / symptom class / Find-the-fault id, unique ids, belief in 0..1,
at least one source with an http(s) url, every quote at most 25 words, no '@handle' in any text.
"""
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
FILE = ROOT / 'cases' / 'forum-cases.yaml'
FAMILIES = ['boilers', 'ahu', 'vav', 'heatpump', 'chiller', 'hydronics', 'controls']
SYMPTOMS = ['no-heat', 'no-cool', 'short-cycling', 'hunting', 'high-energy', 'noise', 'trip-lockout', 'low-flow',
            'sensor-wrong', 'comms-loss', 'humidity', 'pressure', 'leak-water']
FTF = ['htg-valve-open', 'clg-valve-closed', 'coil-fouled', 'econ-stuck', 'override', 'zone-drift', 'zone-flatline',
       'oat-open', 'boiler-shortcycle', 'pump-reverse', 'ch-lowcharge']
REQUIRED = ['id', 'family', 'equipment', 'symptom_class', 'symptom', 'checks', 'wrong_guesses', 'root_cause', 'fix',
            'would_show', 'solved_evidence', 'sources', 'belief', 'belief_why', 'in_find_the_fault']


def problems(doc):
    out, seen = [], set()
    cases = doc.get('cases') if isinstance(doc, dict) else None
    if not isinstance(cases, list):
        return ['top level must be a mapping with a "cases" list']
    for c in cases:
        cid = c.get('id', '?')
        for k in REQUIRED:
            if k not in c:
                out.append(f'{cid}: missing {k}')
        if cid in seen:
            out.append(f'{cid}: duplicate id')
        seen.add(cid)
        if c.get('family') not in FAMILIES:
            out.append(f'{cid}: unknown family {c.get("family")!r}')
        for s in c.get('symptom_class') or []:
            if s not in SYMPTOMS:
                out.append(f'{cid}: unknown symptom class {s!r}')
        b = c.get('belief')
        if not isinstance(b, (int, float)) or not 0 <= b <= 1:
            out.append(f'{cid}: belief must be 0..1')
        f = c.get('in_find_the_fault')
        if f is not None and f not in FTF:
            out.append(f'{cid}: unknown Find-the-fault id {f!r}')
        srcs = c.get('sources') or []
        if not srcs:
            out.append(f'{cid}: no sources')
        for s in srcs:
            if not str(s.get('url', '')).startswith(('http://', 'https://')):
                out.append(f'{cid}: source without url')
            q = str(s.get('quote', ''))
            if len(q.split()) > 25:
                out.append(f'{cid}: quote over 25 words ({len(q.split())})')
        if re.search(r'(?<![\w.])@[A-Za-z0-9_]{2,}', yaml.safe_dump(c)):
            out.append(f'{cid}: looks like an @handle')
    return out


def table(cases):
    rows = ['| family | cases | ' + ' | '.join(SYMPTOMS) + ' |', '|' + '---|' * (len(SYMPTOMS) + 2)]
    for fam in FAMILIES:
        cs = [c for c in cases if c['family'] == fam]
        cells = [str(sum(s in (c.get('symptom_class') or []) for c in cs) or '') for s in SYMPTOMS]
        rows.append(f'| {fam} | {len(cs)} | ' + ' | '.join(cells) + ' |')
    return '\n'.join(rows)


def _norm(s):
    s = s.replace('\u2019', "'").replace('\u2018', "'").replace('\u201c', '"').replace('\u201d', '"')
    s = s.replace('\u2013', '-').replace('\u2014', '-').replace('\u00a0', ' ')
    s = re.sub(r'[*_`>\[\]]', '', s)  # markdown marks defuddle adds
    return re.sub(r'\s+', ' ', s).strip().lower()


def verify(cases, cache):
    """Re-read every source page (defuddle, cached in `cache`) and test each quote word for word.
    Ellipses ('...') split a quote into parts that must each appear. Prints one line per quote."""
    import hashlib
    import subprocess
    cache.mkdir(parents=True, exist_ok=True)
    found = missing = unread = 0
    for c in cases:
        for s in c.get('sources') or []:
            q = str(s.get('quote', '')).strip().strip('"')
            if not q:
                continue
            f = cache / (hashlib.sha1(s['url'].encode()).hexdigest() + '.md')
            if not f.exists():
                r = subprocess.run(['defuddle', 'parse', s['url'], '--md'], capture_output=True, text=True, timeout=90, check=False)
                f.write_text(r.stdout if r.returncode == 0 else '', encoding='utf-8')
            page = _norm(f.read_text(encoding='utf-8'))
            parts = [p for p in re.split(r'\.\.\.|\u2026', q) if p.strip()]
            if not page:
                unread += 1
                print(f'UNREAD  {c["id"]} {s["url"]}')
            elif all(_norm(p) in page for p in parts):
                found += 1
                print(f'FOUND   {c["id"]}')
            else:
                missing += 1
                print(f'MISSING {c["id"]} {s["url"]} :: {q[:80]}')
    print(f'quotes: {found} found, {missing} missing, {unread} page unread')


def main():
    doc = yaml.safe_load(FILE.read_text(encoding='utf-8'))
    if '--verify' in sys.argv:
        verify(doc.get('cases', []), Path(sys.argv[sys.argv.index('--verify') + 1]))
        return 0
    bad = problems(doc)
    for p in bad:
        print('PROBLEM', p)
    cases = doc.get('cases', []) if isinstance(doc, dict) else []
    print(f'{len(cases)} cases, {len(bad)} problems')
    if '--table' in sys.argv and not bad:
        print(table(cases))
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
