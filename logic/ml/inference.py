"""CLI inference for trained Schedule Companion NLU model."""
import json
import sys

import spacy

from config import MODEL_DIR, VALID_INTENTS


def load_model():
    if not MODEL_DIR.exists():
        raise FileNotFoundError(
            f"Model not found at {MODEL_DIR}. Run: python train.py"
        )
    return spacy.load(MODEL_DIR)


def predict(text, nlp=None):
    if nlp is None:
        nlp = load_model()

    doc = nlp(text.strip())
    intent = max(doc.cats, key=doc.cats.get)
    confidence = float(doc.cats[intent])

    return {
        "text": text.strip(),
        "intent": intent,
        "confidence": round(confidence, 4),
        "scores": {k: round(v, 4) for k, v in doc.cats.items() if k in VALID_INTENTS},
    }


def main():
    nlp = load_model()

    if len(sys.argv) > 1:
        text = " ".join(sys.argv[1:])
        print(json.dumps(predict(text, nlp), indent=2))
        return

    print("Schedule NLU inference (type 'quit' to exit)")
    while True:
        try:
            text = input("> ").strip()
        except (EOFError, KeyboardInterrupt):
            break
        if not text or text.lower() in {"quit", "exit"}:
            break
        print(json.dumps(predict(text, nlp), indent=2))


if __name__ == "__main__":
    main()
