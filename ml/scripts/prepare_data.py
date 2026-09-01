"""Convert labeling CSVs to train.json and spaCy splits."""
import csv
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from config import (
    CSV_PATH,
    CONVERSATION_CSV_PATH,
    TRAIN_JSON_PATH,
    SPACY_TRAIN_PATH,
    SPACY_DEV_PATH,
    SPACY_TEST_PATH,
    NER_TRAIN_PATH,
    TRAIN_RATIO,
    DEV_RATIO,
    RANDOM_SEED,
)

import re


DURATION_FINDER = re.compile(
    r"(?i)\b(?:an?\s+hour and a half|half(?:\s+an)?\s+hour|(?:an|one)\s+hour|"
    r"\d+(?:\.\d+)?\s*(?:hours?|hrs?|hr|h)|"
    r"\d+\s*(?:minutes?|mins?)|\d+m)\b"
)

DEADLINE_FINDER = re.compile(
    r"(?i)\b(?:today|tomorrow|tonight|this week|next week|"
    r"monday|tuesday|wednesday|thursday|friday|saturday|sunday|"
    r"(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}"
    r"(?:\s*,?\s*\d{4})?|"
    r"\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}(?:/\d{2,4})?)\b"
)


def find_span(text, needle):
    if not text or not needle:
        return None
    idx = text.lower().find(needle.lower())
    if idx < 0:
        return None
    return {"start": idx, "end": idx + len(needle), "label": None}


def infer_entities(text, slots, row):
    """Build spaCy-style entities from explicit span columns or slot values."""
    entities = []

    def overlaps(start, end):
        for s, e, _ in entities:
            if not (end <= s or start >= e):
                return True
        return False

    def add_entity(start, end, label):
        if start >= end or overlaps(start, end):
            return
        entities.append((start, end, label))

    for label, key in (
        ("TASK", "task_span"),
        ("DURATION", "duration_span"),
        ("DEADLINE", "deadline_span"),
    ):
        span_text = (row.get(key) or "").strip()
        if not span_text:
            continue
        hit = find_span(text, span_text)
        if hit:
            add_entity(hit["start"], hit["end"], label)

    title = slots.get("title")
    if title and not any(lbl == "TASK" for _, _, lbl in entities):
        hit = find_span(text, title)
        if hit:
            add_entity(hit["start"], hit["end"], "TASK")

    if not any(lbl == "DURATION" for _, _, lbl in entities):
        match = DURATION_FINDER.search(text)
        if match:
            add_entity(match.start(), match.end(), "DURATION")

    if not any(lbl == "DEADLINE" for _, _, lbl in entities):
        match = DEADLINE_FINDER.search(text)
        if match:
            add_entity(match.start(), match.end(), "DEADLINE")

    entities.sort(key=lambda item: item[0])
    return entities


def row_to_example(row):
    slots = {
        "title": (row.get("title") or "").strip() or None,
        "estimatedMinutes": int(row["estimated_minutes"])
        if (row.get("estimated_minutes") or "").strip()
        else None,
        "deadlineDate": (row.get("deadline_date") or "").strip() or None,
        "deadlineTime": (row.get("deadline_time") or "").strip() or None,
        "priority": (row.get("priority") or "").strip() or "medium",
        "preferredTime": (row.get("preferred_time") or "").strip() or None,
        "dateReference": (row.get("date_reference") or "").strip() or None,
    }
    text = row["text"].strip()
    entities = infer_entities(text, slots, row)
    return {
        "text": text,
        "intent": row["intent"].strip(),
        "slots": slots,
        "entities": entities,
        "spans": {
            "task": (row.get("task_span") or "").strip() or None,
            "duration": (row.get("duration_span") or "").strip() or None,
            "deadline": (row.get("deadline_span") or "").strip() or None,
        },
        "source": row.get("_source_file", "unknown"),
    }


def load_csv(path, source_name):
    if not path.exists():
        return []
    with path.open(encoding="utf-8", newline="") as f:
        rows = []
        for row in csv.DictReader(f):
            if not (row.get("text") or "").strip():
                continue
            row["_source_file"] = source_name
            rows.append(row_to_example(row))
        return rows


def load_all_examples():
    scheduling = load_csv(CSV_PATH, CSV_PATH.name)
    conversation = load_csv(CONVERSATION_CSV_PATH, CONVERSATION_CSV_PATH.name)
    return scheduling, conversation


def to_spacy_format(examples):
    return [(ex["text"], {"cats": {ex["intent"]: 1.0}}) for ex in examples]


def to_ner_format(examples):
    ner_examples = []
    for ex in examples:
        if not ex.get("entities"):
            continue
        ner_examples.append(
            {
                "text": ex["text"],
                "entities": [
                    {"start": start, "end": end, "label": label}
                    for start, end, label in ex["entities"]
                ],
                "intent": ex["intent"],
                "source": ex.get("source"),
            }
        )
    return ner_examples


def split_data(examples):
    rng = random.Random(RANDOM_SEED)
    by_intent = {}
    for ex in examples:
        by_intent.setdefault(ex["intent"], []).append(ex)

    train, dev, test = [], [], []
    for intent, items in by_intent.items():
        rng.shuffle(items)
        n = len(items)
        n_train = max(1, int(n * TRAIN_RATIO))
        n_dev = max(1, int(n * DEV_RATIO)) if n >= 10 else (1 if n >= 3 else 0)
        n_test = max(1, n - n_train - n_dev) if n - n_train - n_dev > 0 else 0

        if n < 3:
            train.extend(items)
            continue

        train.extend(items[:n_train])
        dev.extend(items[n_train : n_train + n_dev])
        test.extend(items[n_train + n_dev : n_train + n_dev + n_test])

    rng.shuffle(train)
    rng.shuffle(dev)
    rng.shuffle(test)
    return train, dev, test


def main():
    scheduling, conversation = load_all_examples()
    examples = scheduling + conversation

    if not examples:
        print("ERROR: No training examples found.")
        sys.exit(1)

    TRAIN_JSON_PATH.write_text(json.dumps(examples, indent=2), encoding="utf-8")

    train, dev, test = split_data(examples)
    SPACY_TRAIN_PATH.write_text(
        json.dumps(to_spacy_format(train), indent=2), encoding="utf-8"
    )
    SPACY_DEV_PATH.write_text(
        json.dumps(to_spacy_format(dev), indent=2), encoding="utf-8"
    )
    SPACY_TEST_PATH.write_text(
        json.dumps(to_spacy_format(test), indent=2), encoding="utf-8"
    )

    ner_examples = to_ner_format(examples)
    NER_TRAIN_PATH.write_text(
        json.dumps(ner_examples, indent=2), encoding="utf-8"
    )

    with_task = sum(1 for ex in ner_examples if any(e["label"] == "TASK" for e in ex["entities"]))
    with_duration = sum(
        1 for ex in ner_examples if any(e["label"] == "DURATION" for e in ex["entities"])
    )
    with_deadline = sum(
        1 for ex in ner_examples if any(e["label"] == "DEADLINE" for e in ex["entities"])
    )

    print("Merged datasets:")
    print(f"  {CSV_PATH.name}: {len(scheduling)} examples")
    print(f"  {CONVERSATION_CSV_PATH.name}: {len(conversation)} examples")
    print(f"  total: {len(examples)} examples -> {TRAIN_JSON_PATH.name}")
    print(f"  train: {len(train)}  dev: {len(dev)}  test: {len(test)}")
    print(
        f"  NER: {len(ner_examples)} examples -> {NER_TRAIN_PATH.name} "
        f"(TASK={with_task}, DURATION={with_duration}, DEADLINE={with_deadline})"
    )


if __name__ == "__main__":
    main()
