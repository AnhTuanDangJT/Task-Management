"""Train spaCy intent classifier for Schedule Companion NLU."""
import json
import random
import shutil
import sys
from pathlib import Path

import spacy
from spacy.training import Example
from spacy.util import compounding, minibatch

from config import (
    MODEL_DIR,
    SPACY_DEV_PATH,
    SPACY_TRAIN_PATH,
    VALID_INTENTS,
    N_ITER,
    BATCH_SIZE,
    DROPOUT,
    RANDOM_SEED,
)

BEST_MODEL_DIR = MODEL_DIR.parent / "schedule-nlu-best"


def load_spacy_data(path):
    return json.loads(path.read_text(encoding="utf-8"))


def build_examples(nlp, data):
    examples = []
    for text, annotations in data:
        doc = nlp.make_doc(text)
        examples.append(Example.from_dict(doc, annotations))
    return examples


def evaluate_examples(nlp, examples):
    correct = 0
    for ex in examples:
        doc = nlp(ex.reference.text)
        pred = max(doc.cats, key=doc.cats.get)
        true = max(ex.reference.cats, key=ex.reference.cats.get)
        if pred == true:
            correct += 1
    return correct / len(examples) if examples else 0.0


def train():
    if not SPACY_TRAIN_PATH.exists():
        print("Run: python scripts/prepare_data.py first")
        sys.exit(1)

    train_data = load_spacy_data(SPACY_TRAIN_PATH)
    dev_data = load_spacy_data(SPACY_DEV_PATH) if SPACY_DEV_PATH.exists() else []

    nlp = spacy.blank("en")
    textcat = nlp.add_pipe("textcat")

    for label in sorted(VALID_INTENTS):
        textcat.add_label(label)

    train_examples = build_examples(nlp, train_data)
    dev_examples = build_examples(nlp, dev_data) if dev_data else []

    nlp.initialize()
    random.Random(RANDOM_SEED)

    print(f"Training on {len(train_examples)} examples for {N_ITER} iterations...", flush=True)
    best_acc = 0.0

    if BEST_MODEL_DIR.exists():
        shutil.rmtree(BEST_MODEL_DIR)

    for i in range(N_ITER):
        losses = {}
        batches = minibatch(train_examples, size=compounding(4.0, BATCH_SIZE, 1.001))
        for batch in batches:
            nlp.update(batch, drop=DROPOUT, losses=losses)

        print(f"PROGRESS {i + 1}/{N_ITER}", flush=True)

        if dev_examples and (i + 1) % 5 == 0:
            acc = evaluate_examples(nlp, dev_examples)
            print(
                f"  iter {i + 1:>2}  loss={losses.get('textcat', 0):.4f}  dev_acc={acc:.2%}",
                flush=True,
            )
            if acc >= best_acc:
                best_acc = acc
                BEST_MODEL_DIR.mkdir(parents=True, exist_ok=True)
                nlp.to_disk(BEST_MODEL_DIR)

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    source = BEST_MODEL_DIR if BEST_MODEL_DIR.exists() else None
    if source:
        if MODEL_DIR.exists():
            shutil.rmtree(MODEL_DIR)
        shutil.copytree(BEST_MODEL_DIR, MODEL_DIR)
        print(f"\nSaved best dev model ({best_acc:.2%}) to {MODEL_DIR}", flush=True)
    else:
        nlp.to_disk(MODEL_DIR)
        print(f"\nModel saved to {MODEL_DIR}", flush=True)


if __name__ == "__main__":
    train()
