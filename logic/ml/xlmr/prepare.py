"""Merge the new v2 data with the relabelled old CSVs and split into train/validation.

The test set (data/v2/test.jsonl) is only used to keep its sentences out.
"""
import collections
import csv
import glob
import json
import random
import re
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
V2 = DATA / "v2"
OUT = V2 / "pilot"

INTENT_MAP = {
    "create_task": "create", "list_schedule": "view", "suggest_times": "free_time",
    "greeting": "chat", "thanks": "chat", "goodbye": "chat", "small_talk": "chat",
    "bot_capabilities": "help", "how_to": "help", "unknown": "unknown",
}

TIME = re.compile(r"(?<!\w)(\d{1,2}(:\d{2}|h\d{0,2})?\s?(am|pm)|\d{1,2}:\d{2}|\d{1,2}h\d{0,2}(?= )|morning|afternoon|evening|noon|midnight)(?!\w)", re.I)
PRIORITY = re.compile(r"(?<!\w)(urgently|urgent|asap|important|high priority|low priority)(?!\w)", re.I)
REPEAT = re.compile(r"(?<!\w)(every\s+\w+|daily|weekly|monthly)(?!\w)", re.I)


def norm(text):
    return re.sub(r"\W+", " ", text.lower()).strip()


def group_key(text):
    """Sentences that differ only in day, month or number stay in the same split."""
    days = r"monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|tonight|january|february|march|april|may|june|july|august|september|october|november|december"
    return re.sub(rf"\b({days})\b|\d+", "#", norm(text))


def old_rows():
    for name in ("labeling-template.csv", "conversation-template.csv"):
        for row in csv.DictReader(open(DATA / name, encoding="utf-8")):
            text = (row.get("text") or "").strip()
            if not text:
                continue
            intent = INTENT_MAP[row["intent"].strip()]
            # A few old rows belong to intents that did not exist before.
            if intent == "unknown" and re.match(r"(edit|change|move|reschedule|rename)\b.*\b(task|meeting|schedule|event|it)\b", text, re.I):
                intent = "change"
            elif intent == "unknown" and re.match(r"(delete|remove|cancel)\b.*\b(task|meeting|schedule|event|it)\b", text, re.I):
                intent = "delete"
            elif intent == "view" and re.search(r"\bfree\b", text, re.I):
                intent = "free_time"

            tags, trusted = {}, True
            if intent in ("create", "view", "free_time"):
                for tag, column in (("task", "task_span"), ("duration", "duration_span"), ("date", "deadline_span")):
                    value = (row.get(column) or "").strip()
                    if not value and tag == "task" and intent == "create":
                        value = (row.get("title") or "").strip()
                    at = text.lower().find(value.lower()) if value else -1
                    if at >= 0:
                        tags[tag] = text[at:at + len(value)]
                for tag, pattern in (("time", TIME), ("priority", PRIORITY), ("repeat", REPEAT)):
                    match = pattern.search(text)
                    if match and not any(match.group(0).lower() in v.lower() for v in tags.values()):
                        tags[tag] = match.group(0)
                # No task found in a create sentence: the tags are incomplete, so do not learn from them.
                trusted = not (intent == "create" and "task" not in tags)
            elif intent in ("change", "delete"):
                trusted = False
            yield {"text": text, "intent": intent, "tags": tags, "tags_trusted": trusted, "source": "old"}


def new_rows():
    for path in sorted(glob.glob(str(V2 / "raw" / "*.jsonl"))):
        for line in open(path, encoding="utf-8"):
            yield {**json.loads(line), "tags_trusted": True, "source": "new"}


def add_context(train, valid):
    """Mark whether a suggestion is waiting for an answer."""
    rng = random.Random(7)
    short = re.compile(r"\b(ok|okay|okie|fine|alright|cool|sure|good|great|nice)\b", re.I)
    for row in valid:
        row["pending"] = row["intent"] in ("confirm", "reject")
    for row in train:
        if row["intent"] in ("confirm", "reject"):
            row["pending"] = True
        else:
            # Other messages also arrive while a suggestion waits, so the flag alone must not mean yes or no.
            row["pending"] = not (row["intent"] == "chat" and short.search(row["text"])) and rng.random() < 0.25
    extra = [json.loads(line) for line in open(V2 / "context-train.jsonl", encoding="utf-8")]
    # The new short replies replace older copies of the same words.
    words = {norm(r["text"]) for r in extra}
    held = {norm(r["text"]) for r in valid}
    train[:] = [r for r in train if norm(r["text"]) not in words]
    train += [{**r, "tags_trusted": True, "source": "context"} for r in extra if norm(r["text"]) not in held]


def main():
    seen = {norm(json.loads(line)["text"]) for line in open(V2 / "test.jsonl", encoding="utf-8")}
    rows = []
    for row in [*new_rows(), *old_rows()]:  # new labels win over old duplicates
        if norm(row["text"]) not in seen:
            seen.add(norm(row["text"]))
            rows.append(row)

    groups = collections.defaultdict(list)
    for row in rows:
        groups[group_key(row["text"])].append(row)
    by_intent = collections.defaultdict(list)
    for group in groups.values():
        by_intent[group[0]["intent"]].append(group)

    frozen = OUT / "valid.jsonl"
    if frozen.exists():
        # Keep the validation sentences fixed so that runs can be compared.
        valid = [json.loads(line) for line in open(frozen, encoding="utf-8")]
        held = {group_key(r["text"]) for r in valid}
        train = [r for key, group in groups.items() if key not in held for r in group]
    else:
        rng = random.Random(42)
        train, valid = [], []
        for intent in sorted(by_intent):
            items = by_intent[intent]
            rng.shuffle(items)
            target, taken = round(0.2 * sum(len(g) for g in items)), 0
            for group in items:
                if taken < target:
                    valid += group
                    taken += len(group)
                else:
                    train += group

    add_context(train, valid)

    OUT.mkdir(exist_ok=True)
    for name, part in (("train", train), ("valid", valid)):
        with open(OUT / f"{name}.jsonl", "w", encoding="utf-8") as f:
            f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in part)
        print(name, len(part), dict(sorted(collections.Counter(r["intent"] for r in part).items())))
    print("tags not learned from", sum(not r["tags_trusted"] for r in rows), "old rows")


if __name__ == "__main__":
    main()
