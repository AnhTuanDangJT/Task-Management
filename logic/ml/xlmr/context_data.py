"""Write short replies (in both contexts), gibberish, and a held-out context check."""
import json
import random
from pathlib import Path

V2 = Path(__file__).resolve().parents[1] / "data" / "v2"

# A bare acknowledgement means "yes" after a suggestion, and small talk otherwise.
TRAIN = """fine|Fine.|alright|Alright|ok|okay|Ok!|k|kk|okay then|alright then|ok bro|okay bro|fine bro
cool|Cool|nice|great|sure|sure bro|good|sounds good|all good|alright man|ok man|aight|ight
ok sure|yeah ok|mhm|yep|yup|yeah|Yes|good with me|ok fine|fine then|cool cool|okok|oki|alr""".replace("\n", "|").split("|")
# Never trained on: shows whether the context signal works on new wording.
HELD_OUT = ["Okay.", "fine man", "alright bro", "okie", "cool bro", "ya", "ok great", "sure thing", "fineee", "kay"]


def row(text, intent, pending):
    return {"text": text, "intent": intent, "tags": {}, "pending": pending}


def write(path, rows):
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    print(path.name, len(rows))


def main():
    rng = random.Random(7)
    rows = [row(t, "confirm" if p else "chat", p) for t in TRAIN for p in (True, False)]
    home = ["asdf", "ghjk", "qwer", "uiop", "zxcv", "bnm", "jkl", "sdfg", "hjkl", "rtyu"]
    junk = set()
    while len(junk) < 60:
        word = "".join(rng.choice(home) if rng.random() < 0.5 else rng.choice("qwertyuiopasdfghjklzxcvbnm") for _ in range(rng.randint(2, 4)))
        junk.add(word if rng.random() < 0.8 else f"{word} {word[::-1]}")
    junk.discard("afasg")
    rows += [row(t, "unknown", rng.random() < 0.3) for t in sorted(junk)]
    write(V2 / "context-train.jsonl", rows)
    write(V2 / "context-check.jsonl", [row(t, "confirm" if p else "chat", p) for t in HELD_OUT for p in (True, False)])


if __name__ == "__main__":
    main()
