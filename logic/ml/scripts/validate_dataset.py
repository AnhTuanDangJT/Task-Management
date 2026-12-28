"""Validate scheduling + conversation labeling CSVs before training."""
import csv
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from config import (
    CSV_PATH,
    CONVERSATION_CSV_PATH,
    VALID_INTENTS,
    VALID_PRIORITIES,
    VALID_PREFERRED_TIMES,
)


def load_rows(path):
    if not path.exists():
        return []
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def validate():
    scheduling_rows = load_rows(CSV_PATH)
    conversation_rows = load_rows(CONVERSATION_CSV_PATH)

    if not scheduling_rows and not conversation_rows:
        print("ERROR: No dataset files found.")
        return False

    errors = []
    warnings = []
    text_to_intent = {}
    intent_counts = Counter()

    datasets = [
        (CSV_PATH.name, scheduling_rows),
        (CONVERSATION_CSV_PATH.name, conversation_rows),
    ]

    for source_name, rows in datasets:
        if not rows and source_name == CONVERSATION_CSV_PATH.name:
            warnings.append(f"{source_name} not found or empty (conversation intents skipped)")
            continue

        print(f"\n{source_name}: {len(rows)} rows")

        for i, row in enumerate(rows, start=2):
            text = (row.get("text") or "").strip()
            intent = (row.get("intent") or "").strip()
            line_ref = f"{source_name} line {i}"

            if not text:
                errors.append(f"{line_ref}: empty text")
                continue

            if intent not in VALID_INTENTS:
                errors.append(f"{line_ref}: invalid intent '{intent}'")

            intent_counts[intent] += 1

            priority = (row.get("priority") or "").strip()
            if priority and priority not in VALID_PRIORITIES:
                errors.append(f"{line_ref}: invalid priority '{priority}'")

            preferred = (row.get("preferred_time") or "").strip()
            if preferred and preferred not in VALID_PREFERRED_TIMES:
                errors.append(f"{line_ref}: invalid preferred_time '{preferred}'")

            minutes = (row.get("estimated_minutes") or "").strip()
            if minutes:
                try:
                    val = int(minutes)
                    if val <= 0:
                        errors.append(f"{line_ref}: estimated_minutes must be positive")
                except ValueError:
                    errors.append(f"{line_ref}: estimated_minutes must be a number")

            for span_key in ("task_span", "duration_span", "deadline_span"):
                span = (row.get(span_key) or "").strip()
                if span and span.lower() not in text.lower():
                    warnings.append(
                        f"{line_ref}: {span_key} '{span}' not found in text"
                    )

            if text in text_to_intent:
                prior = text_to_intent[text]
                if prior["intent"] != intent:
                    errors.append(
                        f"{line_ref}: conflicting intent for duplicate text '{text[:50]}' "
                        f"({prior['intent']} vs {intent})"
                    )
                else:
                    warnings.append(f"{line_ref}: duplicate text '{text[:50]}'")
            else:
                text_to_intent[text] = {"intent": intent, "source": source_name}

    total_rows = len(scheduling_rows) + len(conversation_rows)
    print(f"\nMerged total: {total_rows} rows")
    print("Intent distribution (both datasets combined):")
    for intent, count in sorted(intent_counts.items()):
        print(f"  {intent}: {count}")

    if warnings:
        print(f"\nWarnings ({len(warnings)}):")
        for w in warnings[:10]:
            print(f"  - {w}")
        if len(warnings) > 10:
            print(f"  ... and {len(warnings) - 10} more")

    if errors:
        print(f"\nErrors ({len(errors)}):")
        for e in errors[:20]:
            print(f"  - {e}")
        if len(errors) > 20:
            print(f"  ... and {len(errors) - 20} more")
        return False

    if total_rows < 150:
        warnings.append(f"Dataset has only {total_rows} rows; 300+ recommended")

    print("\nValidation passed. Both datasets will be merged when you run prepare_data.py.")
    return True


if __name__ == "__main__":
    ok = validate()
    sys.exit(0 if ok else 1)
