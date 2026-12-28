"""Summarize failed NLU parses and optionally export rows for labeling.

Usage:
  python logic/ml/scripts/summarize_failed_parses.py
  python logic/ml/scripts/summarize_failed_parses.py --export
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from config import DATA_DIR

LOG_PATH = DATA_DIR / "failed-parses.jsonl"
EXPORT_PATH = DATA_DIR / "failed-parses-for-labeling.csv"


def load_entries(path: Path):
    if not path.exists():
        return []
    entries = []
    with path.open(encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                entries.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    return entries


def summarize(entries):
    print(f"Failed parses: {len(entries)} ({LOG_PATH})")
    if not entries:
        print("No failures logged yet. Use the chat app; unknown/clarify are recorded automatically.")
        return

    by_intent = Counter(e.get("intent") or "unknown" for e in entries)
    by_missing = Counter()
    text_counts = Counter((e.get("text") or "").strip().lower() for e in entries)

    for e in entries:
        missing = e.get("missingSlots") or []
        if missing:
            by_missing[",".join(sorted(missing))] += 1
        else:
            by_missing["(none)"] += 1

    print("\nBy intent:")
    for intent, count in by_intent.most_common():
        print(f"  {intent}: {count}")

    print("\nBy missing slots:")
    for key, count in by_missing.most_common():
        print(f"  {key}: {count}")

    print("\nTop repeated messages:")
    for text, count in text_counts.most_common(15):
        if not text:
            continue
        preview = text if len(text) <= 80 else f"{text[:77]}..."
        print(f"  {count}x  {preview}")


def export_for_labeling(entries):
    # Deduplicate by normalized text; keep newest slot hints.
    latest = {}
    for e in entries:
        text = (e.get("text") or "").strip()
        if not text:
            continue
        key = text.lower()
        latest[key] = e

    EXPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "text",
        "intent",
        "title",
        "estimated_minutes",
        "deadline_date",
        "deadline_time",
        "priority",
        "preferred_time",
        "date_reference",
        "task_span",
        "duration_span",
        "deadline_span",
        "notes",
    ]

    with EXPORT_PATH.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for e in latest.values():
            slots = e.get("slots") or {}
            minutes = slots.get("estimatedMinutes")
            writer.writerow(
                {
                    "text": e.get("text") or "",
                    "intent": "",  # labeler fills
                    "title": slots.get("title") or "",
                    "estimated_minutes": minutes if minutes is not None else "",
                    "deadline_date": slots.get("deadlineDate") or "",
                    "deadline_time": "",
                    "priority": slots.get("priority") or "",
                    "preferred_time": "",
                    "date_reference": "",
                    "task_span": slots.get("title") or "",
                    "duration_span": "",
                    "deadline_span": "",
                    "notes": f"auto from failed-parses ({e.get('intent')})",
                }
            )

    print(f"\nExported {len(latest)} unique rows -> {EXPORT_PATH.name}")
    print("Fill intent + spans, then merge into labeling-template.csv and run ml:prepare.")


def main():
    parser = argparse.ArgumentParser(description="Summarize NLU failure log")
    parser.add_argument(
        "--export",
        action="store_true",
        help="Export unique failures to CSV for labeling",
    )
    args = parser.parse_args()

    entries = load_entries(LOG_PATH)
    summarize(entries)
    if args.export:
        export_for_labeling(entries)


if __name__ == "__main__":
    main()
