"""Mesurer hors ligne les écarts de réception d'événements appariés manuellement."""

import argparse
import csv
import re
from pathlib import Path
from statistics import median


HEADER = ["base", "evenement", "reference_ms", "receptions_ms"]
IDENTIFIER = r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}"


def microseconds(value, line):
    if not re.fullmatch(r"[0-9]{1,9}(?:\.[0-9]{1,3})?", value):
        raise ValueError(f"ligne {line} — temps invalide en ms (0 à 3 décimales)")
    whole, _, fraction = value.partition(".")
    return int(whole) * 1000 + int(fraction.ljust(3, "0"))


def read_events(stream):
    rows = csv.reader(stream, strict=True)
    if next(rows, None) != HEADER:
        raise ValueError("en-tête attendu — " + ",".join(HEADER))
    base = None
    seen = set()
    previous = -1
    pairs = []
    missing = multiple = extra = 0
    for row in rows:
        line = rows.line_num
        if len(row) != len(HEADER):
            raise ValueError(f"ligne {line} — quatre champs attendus")
        clock, event, reference, arrivals = row
        if not re.fullmatch(r"(synthetique|prise)-" + IDENTIFIER, clock):
            raise ValueError(f"ligne {line} — base attendue de type synthetique-ID ou prise-ID")
        if base is not None and clock != base:
            raise ValueError(f"ligne {line} — changement de base de temps")
        base = clock
        if not re.fullmatch(IDENTIFIER, event) or event in seen:
            raise ValueError(f"ligne {line} — identifiant d'événement invalide ou répété")
        seen.add(event)
        ref = microseconds(reference, line)
        if ref <= previous:
            raise ValueError(f"ligne {line} — références attendues en ordre strictement croissant")
        previous = ref
        times = [microseconds(t, line) for t in arrivals.split("|")] if arrivals else []
        if not times:
            missing += 1
        elif len(times) > 1:
            multiple += 1
            extra += len(times) - 1
        else:
            pairs.append((ref, times[0] - ref))
    if not seen:
        raise ValueError("aucun événement de référence")
    return base, pairs, missing, multiple, extra


def distribution(label, values):
    ordered = sorted(values)
    n = len(ordered)
    print(f"{label} (ms) — min={ordered[0] / 1000:.3f}  p50={median(ordered) / 1000:.3f}"
          f"  p95={ordered[(95 * n - 1) // 100] / 1000:.3f}"
          f"  p99={ordered[(99 * n - 1) // 100] / 1000:.3f}  max={ordered[-1] / 1000:.3f}")


def report(base, pairs, missing, multiple, extra):
    n = len(pairs)
    print(f"Base commune déclarée — {base} · Aucun verdict matériel.")
    print(f"Références={n + missing + multiple}  paires uniques={n}  absences={missing}"
          f"  réceptions multiples={multiple}  copies en excès={extra}")
    if not n:
        print("Aucune paire unique. Écarts, décalage, dérive et gigue indisponibles.")
        return
    elapsed = [ref - pairs[0][0] for ref, _ in pairs]
    delays = [delay for _, delay in pairs]
    print(f"Durée entre références appariées extrêmes={elapsed[-1] / 1e6:.6f} s")
    distribution("Retard signé", delays)
    distribution("Écart absolu", map(abs, delays))
    if n < 100:
        print("Moins de 100 paires. Le p99 est le maximum (p95 aussi sous 20 paires).")
    if n < 2:
        print("Une seule paire. Décalage fixe, dérive et gigue indisponibles.")
        return

    # Ajuster retard = décalage + pente × temps écoulé, en microsecondes.
    # Les sommes restent entières, y compris pour des prises longues.
    sx, sy = sum(elapsed), sum(delays)
    sxx = sum(x * x for x in elapsed)
    sxy = sum(x * y for x, y in zip(elapsed, delays))
    slope = (n * sxy - sx * sy) / (n * sxx - sx * sx)
    offset = (sy - slope * sx) / n
    print(f"Décalage fixe estimé à la première paire={offset / 1000:.3f} ms")
    print(f"Dérive linéaire={slope * 60000:.6f} ms/min"
          f"  variation ajustée={slope * elapsed[-1] / 1000:.3f} ms")
    if n == 2:
        print("Deux paires. Pente entre deux points seulement, gigue indisponible.")
        return
    residuals = (abs(y - offset - slope * x) for x, y in zip(elapsed, delays))
    distribution("Gigue résiduelle absolue", residuals)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("csv", type=Path, help="fichier CSV UTF-8, voir docs/mesure-reception.md")
    parser.add_argument("--horloge-commune", action="store_true", required=True,
                        help="confirmer une même horloge ou un même enregistrement pour tous les temps")
    args = parser.parse_args()
    try:
        if args.csv.suffix.lower() != ".csv" or not args.csv.is_file():
            raise ValueError("fichier ordinaire avec extension .csv attendu")
        with args.csv.open(encoding="utf-8-sig", newline="") as stream:
            report(*read_events(stream))
    except (OSError, ValueError, csv.Error) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
