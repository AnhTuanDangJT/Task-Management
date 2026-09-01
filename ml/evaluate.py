"""Evaluate trained NLU intent model on held-out test set."""
import json
import sys
from collections import defaultdict

import spacy

from config import METRICS_PATH, MODEL_DIR, SPACY_TEST_PATH, VALID_INTENTS


def load_spacy_data(path):
    return json.loads(path.read_text(encoding="utf-8"))


def evaluate():
    if not MODEL_DIR.exists():
        print(f"ERROR: Model not found at {MODEL_DIR}. Run train.py first.")
        sys.exit(1)

    if not SPACY_TEST_PATH.exists():
        print("ERROR: Test split missing. Run scripts/prepare_data.py first.")
        sys.exit(1)

    nlp = spacy.load(MODEL_DIR)
    test_data = load_spacy_data(SPACY_TEST_PATH)

    confusion = defaultdict(lambda: defaultdict(int))
    correct = 0

    for text, annotations in test_data:
        true_label = max(annotations["cats"], key=annotations["cats"].get)
        doc = nlp(text)
        pred_label = max(doc.cats, key=doc.cats.get)
        confusion[true_label][pred_label] += 1
        if pred_label == true_label:
            correct += 1

    total = len(test_data)
    accuracy = correct / total if total else 0.0

    print(f"Test examples: {total}")
    print(f"Intent accuracy: {accuracy:.2%} ({correct}/{total})\n")
    print("Per-intent results:")
    for intent in sorted(VALID_INTENTS):
        row = confusion.get(intent, {})
        intent_total = sum(row.values())
        if intent_total == 0:
            continue
        intent_correct = row.get(intent, 0)
        print(f"  {intent}: {intent_correct}/{intent_total} ({intent_correct/intent_total:.0%})")

    print("\nConfusion matrix (true -> predicted):")
    for true_label in sorted(VALID_INTENTS):
        row = confusion.get(true_label, {})
        if not row:
            continue
        parts = [f"{pred}:{count}" for pred, count in sorted(row.items())]
        print(f"  {true_label} -> {', '.join(parts)}")

    metrics = {
        "accuracy": round(accuracy, 4),
        "correct": correct,
        "total": total,
        "confusion": {k: dict(v) for k, v in confusion.items()},
    }
    METRICS_PATH.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(f"\nMetrics saved to {METRICS_PATH}")

    if accuracy < 0.80:
        print("\nNote: accuracy below 80% — add more varied examples or retrain.")
        sys.exit(1)
    elif accuracy < 0.85:
        print("\nNote: accuracy is usable but below 85%. Consider more list_schedule and unknown examples.")

    print("\nEvaluation complete.")


if __name__ == "__main__":
    evaluate()
