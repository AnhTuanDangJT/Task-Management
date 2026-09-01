"""Persistent inference worker — loads model once, reads one message per stdin line."""
import json
import sys

from inference import load_model, predict


def main():
    nlp = load_model()
    sys.stdout.write(json.dumps({"status": "ready"}) + "\n")
    sys.stdout.flush()

    for line in sys.stdin:
        text = line.strip()
        if not text:
            continue
        if text.lower() in {"quit", "exit"}:
            break
        try:
            result = predict(text, nlp)
            sys.stdout.write(json.dumps(result) + "\n")
            sys.stdout.flush()
        except Exception as exc:
            sys.stdout.write(json.dumps({"error": str(exc)}) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
