"""Type a message and see what the pilot model understands. Type q to quit."""
import json
import re
import sys

from train import INTENTS, LABELS, ML, OUT, BASE, Model, tokenize  # sets offline mode first

import torch
from transformers import AutoTokenizer

LOG = ML / "data" / "v2" / "tried.jsonl"


def whole_words(text, spans):
    """The model can tag part of a word ("wing" in "sewing"), so each tag is widened to whole words."""
    def inside(i):  # is there no word break between text[i - 1] and text[i]?
        if not 0 < i < len(text):
            return False
        before, after = text[i - 1], text[i]
        if before.isalnum() and after.isalnum():
            return True
        # an apostrophe between letters belongs to the word: "mum's"
        if after in "'’":
            return before.isalpha() and text[i + 1:i + 2].isalpha()
        return before in "'’" and after.isalpha() and text[i - 2:i - 1].isalpha()

    wide = []
    for tag, start, end in spans:
        while start < end and text[start].isspace():
            start += 1
        while inside(start):
            start -= 1
        while inside(end):
            end += 1
        # "th" and "5" from "the 5th" are one date, not also a time.
        if tag in ("time", "new_time") and re.fullmatch(r"\d+(st|nd|rd|th)", text[start:end].strip(), re.I):
            continue
        if wide and wide[-1][0] == tag and start <= wide[-1][2]:
            wide[-1][2] = max(end, wide[-1][2])
        else:
            wide.append([tag, start, end])
    return {tag: text[start:end].strip() for tag, start, end in wide}


def predict(text, model, tokenizer, device, pending=False):
    enc = tokenize(tokenizer, text, pending, return_tensors="pt")
    segments = enc.sequence_ids()
    offsets = enc.pop("offset_mapping")[0].tolist()
    with torch.no_grad():
        intent_logits, tag_logits = model(enc["input_ids"].to(device), enc["attention_mask"].to(device))
    confidence, index = intent_logits[0].softmax(-1).max(0)

    found, current = [], None  # current = [tag, start, end]
    for segment, (start, end), label in zip(segments, offsets, tag_logits[0].argmax(-1).tolist()):
        name = LABELS[label]
        if segment != 0 or start == end or name == "O":
            current = None
        elif name.startswith("I-") and current and current[0] == name[2:]:
            current[2] = end
        else:
            current = [name[2:], start, end]
            found.append(current)
    tags = whole_words(text, found)
    return {"text": text, "pending": pending, "intent": INTENTS[index], "confidence": round(confidence.item(), 3), "tags": tags}


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    if not sys.stdin.isatty():
        sys.stdin.reconfigure(encoding="utf-8")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print("Loading the model...", flush=True)
    tokenizer = AutoTokenizer.from_pretrained(BASE)
    model = Model()
    model.load_state_dict(torch.load(OUT / "model.pt", map_location="cpu", weights_only=True))
    model.to(device).eval()
    print("Ready. Type a message, or q to quit.")
    print("Type /s to switch 'a suggestion is waiting' on or off.\n", flush=True)
    pending = False

    while True:
        try:
            text = input("you (answering a suggestion)> " if pending else "you> ").strip()
        except (EOFError, KeyboardInterrupt):
            break
        if text.lower() in {"q", "quit", "exit"}:
            break
        if not text:
            continue
        if text == "/s":
            pending = not pending
            continue
        result = predict(text, model, tokenizer, device, pending)
        print(f"  intent: {result['intent']}  ({result['confidence']:.0%})")
        for tag, value in result["tags"].items():
            print(f"  {tag}: {value}")
        print()
        # Kept for review only; training never reads this file.
        if sys.stdin.isatty():
            with open(LOG, "a", encoding="utf-8") as f:
                f.write(json.dumps(result, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
