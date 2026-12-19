import csv
import json
import re
from pathlib import Path

BASE = Path(__file__).parent
CSV_PATH = BASE / "raw_data.csv"
OUT_PATH = BASE / "data.js"

ZONE_RE = re.compile(r"^\d{1,3}(?:\s*-\s*[A-Z])?$")
CAP_RE = re.compile(r"^\d{5}$")

STREET_PREFIXES = (
    "VIA ", "VIALE ", "VICOLO ", "PIAZZA ", "PIAZZALE ", "PIAZZETTA ",
    "CORSO ", "LUNGARGINE ", "RIVIERA ", "STRADA ", "GALLERIA ", "PONTE ",
    "PASSAGGIO ", "PASSEGGIATA ", "CORTE ", "LARGO ", "SELCIATO ",
    "SOTTOPASSAGGIO ", "SOTTOPORTICO ", "VOLTO ", "CAVALCAVIA ", "LOCALITA' "
)

def normalize_zone_code(raw_zone: str) -> str:
    return re.sub(r"\s*-\s*", "", raw_zone.strip())

def parse_and_validate():
    records = []
    zone_expected = {}
    zone_actual = {}
    comune_expected = {}
    comune_actual = {}
    cap_expected = {}
    cap_actual = {}
    grand_expected = None

    cur_zone = None
    cur_comune = None
    cur_cap = None
    errors = []

    with CSV_PATH.open("r", encoding="utf-8") as f:
        reader = csv.reader(f)
        for lineno, row in enumerate(reader, start=1):
            if not row or not row[0].strip():
                continue
            label = row[0].strip()
            count_str = row[1].strip() if len(row) > 1 else ""

            # Skip header rows
            if label in ("Ufficio", "Etichette di riga"):
                continue

            if label.lower() == "totale complessivo":
                grand_expected = int(count_str)
                continue

            try:
                count = int(count_str)
            except ValueError:
                errors.append(f"Line {lineno}: invalid count '{count_str}' for '{label}'")
                continue

            if ZONE_RE.match(label):
                cur_zone = label
                cur_comune = None
                cur_cap = None
                zone_expected[cur_zone] = count
                zone_actual[cur_zone] = 0
            elif CAP_RE.match(label):
                if cur_zone is None or cur_comune is None:
                    errors.append(f"Line {lineno}: CAP '{label}' without zone/comune")
                    continue
                cur_cap = label
                key = (cur_zone, cur_comune, cur_cap)
                cap_expected[key] = count
                cap_actual[key] = 0
            elif label.startswith(STREET_PREFIXES):
                if cur_zone is None or cur_comune is None or cur_cap is None:
                    errors.append(f"Line {lineno}: street '{label}' missing hierarchy")
                    continue
                records.append([
                    cur_zone,
                    cur_comune,
                    cur_cap,
                    label,
                    count
                ])
                zone_actual[cur_zone] += count
                comune_actual[(cur_zone, cur_comune)] += count
                cap_actual[(cur_zone, cur_comune, cur_cap)] += count
            else:
                # Comune row
                if cur_zone is None:
                    errors.append(f"Line {lineno}: unrecognized top-level row '{label}'")
                    continue
                cur_comune = label
                cur_cap = None
                key = (cur_zone, cur_comune)
                comune_expected[key] = count
                comune_actual[key] = 0

    # Validate subtotals
    for z, exp in zone_expected.items():
        act = zone_actual.get(z, 0)
        if act != exp:
            errors.append(f"Zone mismatch {z}: expected {exp}, got {act}")

    for k, exp in comune_expected.items():
        act = comune_actual.get(k, 0)
        if act != exp:
            errors.append(f"Comune mismatch {k}: expected {exp}, got {act}")

    for k, exp in cap_expected.items():
        act = cap_actual.get(k, 0)
        if act != exp:
            errors.append(f"CAP mismatch {k}: expected {exp}, got {act}")

    grand_actual = sum(r[4] for r in records)
    if grand_expected is not None and grand_actual != grand_expected:
        errors.append(f"Grand total mismatch: expected {grand_expected}, got {grand_actual}")

    if errors:
        print("VALIDATION ERRORS:")
        for e in errors:
            print("  -", e)
        raise SystemExit(1)

    # Sort zones numerically then by letter (e.g. 1 - A, 1 - B, 2 - A, ..., 79 - B)
    def zone_sort_key(z):
        m = re.match(r"^(\d+)(?:\s*-\s*([A-Z]))?$", z)
        return (int(m.group(1)), m.group(2) or "")

    zones_sorted = sorted(zone_expected.keys(), key=zone_sort_key)
    comuni_sorted = sorted({r[1] for r in records})

    # Unique (via, comune) pairs
    unique_streets = len({(r[3], r[1]) for r in records})

    zone_stats = {}
    for z in zones_sorted:
        z_recs = [r for r in records if r[0] == z]
        z_comuni = sorted({r[1] for r in z_recs})
        zone_stats[z] = {
            "short": normalize_zone_code(z),
            "civici": zone_actual[z],
            "vie": len(z_recs),
            "comuni": z_comuni
        }

    meta = {
        "totalCivici": grand_actual,
        "totalRecords": len(records),
        "totalUniqueStreets": unique_streets,
        "totalZones": len(zones_sorted),
        "totalComuni": len(comuni_sorted),
        "zones": zones_sorted,
        "comuni": comuni_sorted,
        "zoneStats": zone_stats
    }

    js_content = (
        "// Generato automaticamente da build_data.py e validato sui totali originali.\n"
        "// Formato record: [zona, comune, cap, via, civici]\n"
        f"window.ZONA_META = {json.dumps(meta, ensure_ascii=False, separators=(',', ':'))};\n"
        f"window.ZONA_DATA = {json.dumps(records, ensure_ascii=False, separators=(',', ':'))};\n"
    )
    OUT_PATH.write_text(js_content, encoding="utf-8")

    print(f"OK! Validati {grand_actual} civici (atteso: {grand_expected})")
    print(f"Record: {len(records)}, Vie uniche (via+comune): {unique_streets}")
    print(f"Zone: {len(zones_sorted)}, Comuni: {len(comuni_sorted)}: {', '.join(comuni_sorted)}")

    # Quick sanity check on user's example
    bragni = [r for r in records if "BRAGNI" in r[3]]
    print("Check VIA BRAGNI:", bragni)

if __name__ == "__main__":
    parse_and_validate()
