"""Fine-tune XLM-RoBERTa for joint intent classification and slot tagging."""
import collections
import json
import os
import random
import re
import time
from pathlib import Path

# Train only with local files: no downloaded "hub kernels", no calls to Hugging Face.
os.environ["USE_HUB_KERNELS"] = "NO"
os.environ["HF_HUB_OFFLINE"] = "1"

import torch
from torch import nn
from transformers import AutoModel, AutoTokenizer, get_linear_schedule_with_warmup

ML = Path(__file__).resolve().parents[1]
BASE = ML / "models" / "xlm-roberta-base"
OUT = ML / "models" / "xlmr-v2"
PILOT = ML / "data" / "v2" / "pilot"

INTENTS = ["create", "change", "delete", "complete", "view", "free_time",
           "confirm", "reject", "help", "chat", "unknown"]
TAGS = ["task", "date", "time", "new_date", "new_time", "duration",
        "priority", "repeat", "new_task", "shift"]
LABELS = ["O"] + [f"{p}-{t}" for t in TAGS for p in "BI"]
MAX_LEN, BATCH, EPOCHS, PATIENCE, LR, SEED = 96, 16, 25, 5, 2e-5, 42


# Second input segment, added only while the app waits for an answer to a suggestion.
CONTEXT = "waiting for yes or no"


def tokenize(tokenizer, text, pending, **options):
    return tokenizer(text, CONTEXT if pending else None, truncation=True, max_length=MAX_LEN,
                     return_offsets_mapping=True, **options)


def spans(row):
    """Character spans for each tag value; whole words only, no overlaps."""
    found = []
    # Longest first, so that "1" is not placed inside "12" or "1 hour".
    for tag, value in sorted(row["tags"].items(), key=lambda kv: -len(kv[1])):
        for m in re.finditer(rf"(?<!\w){re.escape(value)}(?!\w)", row["text"]):
            if all(m.end() <= s or m.start() >= e for s, e, _ in found):
                found.append((m.start(), m.end(), tag))
                break
    return found


def encode(row, tokenizer):
    enc = tokenize(tokenizer, row["text"], row.get("pending", False))
    segments = enc.sequence_ids()
    labels, previous, sp = [], None, spans(row)
    for segment, (start, end) in zip(segments, enc.pop("offset_mapping")):
        if segment != 0 or start == end or not row.get("tags_trusted", True):
            labels.append(-100)
            previous = None
            continue
        hit = next((s for s in sp if start < s[1] and end > s[0]), None)
        if hit is None:
            labels.append(0)
        else:
            labels.append(LABELS.index(f"{'I' if previous == hit else 'B'}-{hit[2]}"))
        previous = hit
    return {**enc, "labels": labels, "intent": INTENTS.index(row["intent"])}


class Model(nn.Module):
    def __init__(self):
        super().__init__()
        self.encoder = AutoModel.from_pretrained(BASE, add_pooling_layer=False)
        hidden = self.encoder.config.hidden_size
        self.drop = nn.Dropout(0.1)
        self.intent = nn.Linear(hidden, len(INTENTS))
        self.tags = nn.Linear(hidden, len(LABELS))

    def forward(self, input_ids, attention_mask):
        h = self.drop(self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state)
        return self.intent(h[:, 0]), self.tags(h)


def batches(items, pad_id, device):
    for i in range(0, len(items), BATCH):
        part = items[i:i + BATCH]
        width = max(len(x["input_ids"]) for x in part)
        pad = lambda key, value: torch.tensor([x[key] + [value] * (width - len(x[key])) for x in part], device=device)
        yield (pad("input_ids", pad_id), pad("attention_mask", 0), pad("labels", -100),
               torch.tensor([x["intent"] for x in part], device=device))


def chunks(sequence):
    """Set of (tag, first_token, last_token) from a BIO label sequence."""
    result, current = set(), None
    for i, label in enumerate(sequence + ["O"]):
        if current and label != f"I-{current[0]}":
            result.add((current[0], current[1], i - 1))
            current = None
        if label != "O" and current is None:
            current = (label[2:], i)
    return result


def f1(tp, fp, fn):
    return 2 * tp / (2 * tp + fp + fn) if tp else 0.0


@torch.no_grad()
def evaluate(model, rows, items, pad_id, device):
    model.eval()
    predictions, span_counts, i = [], collections.defaultdict(lambda: [0, 0, 0]), 0
    for ids, mask, labels, _ in batches(items, pad_id, device):
        with torch.autocast("cuda", dtype=torch.float16):
            intent_logits, tag_logits = model(ids, mask)
        probs = intent_logits.float().softmax(-1)
        for p, pred_tags, gold_tags in zip(probs, tag_logits.argmax(-1).tolist(), labels.tolist()):
            confidence, index = p.max(0)
            predictions.append((INTENTS[index], confidence.item()))
            if rows[i].get("tags_trusted", True):
                keep = [j for j, g in enumerate(gold_tags) if g != -100]
                gold = chunks([LABELS[gold_tags[j]] for j in keep])
                pred = chunks([LABELS[pred_tags[j]] for j in keep])
                for tag, *_ in gold & pred:
                    span_counts[tag][0] += 1
                for tag, *_ in pred - gold:
                    span_counts[tag][1] += 1
                for tag, *_ in gold - pred:
                    span_counts[tag][2] += 1
            i += 1
    per_intent = {}
    for name in INTENTS:
        tp = sum(r["intent"] == name == p for r, (p, _) in zip(rows, predictions))
        fp = sum(r["intent"] != name == p for r, (p, _) in zip(rows, predictions))
        fn = sum(r["intent"] == name != p for r, (p, _) in zip(rows, predictions))
        per_intent[name] = {"f1": f1(tp, fp, fn), "n": tp + fn}
    total = [sum(c[k] for c in span_counts.values()) for k in range(3)]
    return {
        "macro_f1": sum(v["f1"] for v in per_intent.values()) / len(INTENTS),
        "accuracy": sum(r["intent"] == p for r, (p, _) in zip(rows, predictions)) / len(rows),
        "tag_f1": f1(*total),
        "per_intent": per_intent,
        "per_tag": {t: {"f1": f1(*c), "n": c[0] + c[2]} for t, c in span_counts.items()},
    }, predictions


def main():
    random.seed(SEED)
    torch.manual_seed(SEED)
    device = "cuda"
    tokenizer = AutoTokenizer.from_pretrained(BASE)
    load = lambda name: [json.loads(line) for line in open(PILOT / f"{name}.jsonl", encoding="utf-8")]
    train_rows, valid_rows = load("train"), load("valid")
    train = [encode(r, tokenizer) for r in train_rows]
    valid = [encode(r, tokenizer) for r in valid_rows]

    model = Model().to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=LR, weight_decay=0.01)
    steps = EPOCHS * ((len(train) + BATCH - 1) // BATCH)
    scheduler = get_linear_schedule_with_warmup(optimizer, steps // 10, steps)
    scaler = torch.amp.GradScaler()
    loss_fn = nn.CrossEntropyLoss(ignore_index=-100)

    best, waited, started = -1.0, 0, time.time()
    for epoch in range(1, EPOCHS + 1):
        model.train()
        random.shuffle(train)
        total = 0.0
        for ids, mask, labels, intent in batches(train, tokenizer.pad_token_id, device):
            optimizer.zero_grad()
            with torch.autocast("cuda", dtype=torch.float16):
                intent_logits, tag_logits = model(ids, mask)
                loss = loss_fn(intent_logits, intent) + loss_fn(tag_logits.flatten(0, 1), labels.flatten())
            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            scaler.step(optimizer)
            scaler.update()
            scheduler.step()
            total += loss.item() * len(ids)

        metrics, predictions = evaluate(model, valid_rows, valid, tokenizer.pad_token_id, device)
        print(f"epoch {epoch:2d} loss {total / len(train):.3f} macro_f1 {metrics['macro_f1']:.3f} "
              f"tag_f1 {metrics['tag_f1']:.3f} ({time.time() - started:.0f}s)", flush=True)
        score = (metrics["macro_f1"] + metrics["tag_f1"]) / 2
        if score > best:
            best, waited = score, 0
            OUT.mkdir(parents=True, exist_ok=True)
            torch.save(model.state_dict(), OUT / "model.pt")
            errors = [{"text": r["text"], "true": r["intent"], "predicted": p, "confidence": round(c, 3), "source": r["source"]}
                      for r, (p, c) in zip(valid_rows, predictions) if r["intent"] != p]
            report = {"epoch": epoch, **metrics, "errors": errors}
            (OUT / "validation.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
        else:
            waited += 1
            if waited >= PATIENCE:
                break
    model.load_state_dict(torch.load(OUT / "model.pt", weights_only=True))
    check = [json.loads(line) for line in open(PILOT.parent / "context-check.jsonl", encoding="utf-8")]
    _, predictions = evaluate(model, check, [encode(r, tokenizer) for r in check], tokenizer.pad_token_id, device)
    wrong = [(r["text"], r["pending"], p) for r, (p, _) in zip(check, predictions) if r["intent"] != p]
    print(f"context check {len(check) - len(wrong)}/{len(check)} wrong: {wrong}")
    print(f"peak GPU memory {torch.cuda.max_memory_allocated() // 2**20} MB")


if __name__ == "__main__":
    main()
