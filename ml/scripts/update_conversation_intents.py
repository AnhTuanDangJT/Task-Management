"""Migrate help intent to bot_capabilities and how_to in conversation-template.csv."""
import csv
from collections import Counter
from pathlib import Path

path = Path(__file__).resolve().parents[1] / "data" / "conversation-template.csv"
FIELDS = [
    "text",
    "intent",
    "title",
    "estimated_minutes",
    "deadline_date",
    "deadline_time",
    "priority",
    "preferred_time",
    "date_reference",
    "notes",
]

HOW_TEXTS = {
    "how does this work",
    "how does this app work",
    "how do I use this",
    "help me understand",
    "what should I say",
    "give me examples",
    "I need help using this",
    "how do I schedule something",
    "I'm new here",
    "first time using this",
    "not sure what to type",
    "how should I talk to you",
    "guide me",
    "instructions please",
    "I don't know how to start",
}

rows = []
with path.open(encoding="utf-8", newline="") as f:
    for row in csv.DictReader(f):
        text = (row.get("text") or "").strip()
        if not text or text == "text":
            continue
        intent = (row.get("intent") or "").strip()
        if intent == "help":
            intent = "how_to" if text in HOW_TEXTS else "bot_capabilities"
        row["intent"] = intent
        rows.append(row)

extra = [
    ("what features do you have", "bot_capabilities", "feature list"),
    ("what do you support", "bot_capabilities", "support overview"),
    ("tell me your capabilities", "bot_capabilities", "capabilities"),
    ("what can this bot do", "bot_capabilities", "capabilities"),
    ("how can you support me", "bot_capabilities", "support"),
    ("what scheduling features exist", "bot_capabilities", "features"),
    ("list what you can help with", "bot_capabilities", "list capabilities"),
    ("what are you able to do", "bot_capabilities", "capabilities"),
    ("help me understand what you support", "bot_capabilities", "support"),
    ("what is this chatbot for", "bot_capabilities", "purpose"),
    ("how do I create a task", "how_to", "create task steps"),
    ("how to create a task", "how_to", "create task steps"),
    ("how do I add a task", "how_to", "create task steps"),
    ("show me how to schedule", "how_to", "schedule steps"),
    ("walk me through scheduling", "how_to", "walkthrough"),
    ("step by step how to use this", "how_to", "tutorial"),
    ("how do I view my schedule", "how_to", "view schedule"),
    ("how to check my calendar", "how_to", "view schedule"),
    ("how do I find free time", "how_to", "suggest times"),
    ("how to find open slots", "how_to", "suggest times"),
    ("how do I reschedule a task", "how_to", "reschedule"),
    ("how to move a task to another day", "how_to", "reschedule"),
    ("how do I change my timezone", "how_to", "settings"),
    ("how to update my profile", "how_to", "settings"),
    ("getting started guide", "how_to", "onboarding"),
    ("tutorial please", "how_to", "tutorial"),
    ("teach me how to use the app", "how_to", "tutorial"),
    ("show me how this works step by step", "how_to", "walkthrough"),
    ("how should I create my first task", "how_to", "first task"),
    ("instructions for scheduling", "how_to", "scheduling instructions"),
    ("how do I use chat to plan my week", "how_to", "planning"),
]

texts = {r["text"].strip() for r in rows}
for text, intent, note in extra:
    if text not in texts:
        rows.append({**{k: "" for k in FIELDS}, "text": text, "intent": intent, "notes": note})
        texts.add(text)

with path.open("w", encoding="utf-8", newline="") as f:
    writer = csv.DictWriter(f, fieldnames=FIELDS)
    writer.writeheader()
    for row in rows:
        writer.writerow({k: row.get(k, "") or "" for k in FIELDS})

print(f"Updated {path.name}: {len(rows)} rows")
print(dict(Counter(r["intent"] for r in rows)))
