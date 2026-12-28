# Schedule Companion — NLU / ML Training

## Phase status

| Phase | Status |
|-------|--------|
| 1 — Rules + NLU pipeline | Done |
| 2 — Labeled dataset | Done (`data/labeling-template.csv`) |
| 3 — Train spaCy model | Done |
| 4 — Node integration | Done |
| 5 — Smart assistant | Done |

## Training datasets (merged automatically)

| File | Purpose |
|------|---------|
| `data/labeling-template.csv` | Scheduling: `create_task`, `list_schedule`, `suggest_times`, `unknown` |
| `data/conversation-template.csv` | Daily chat: `greeting`, `thanks`, `goodbye`, `help`, `small_talk` |

`prepare_data.py` **merges both files** into one `train.json` before training. The model learns all intents from the combined dataset.

## Quick start

```bash
cd logic/ml
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS/Linux:
# source venv/bin/activate

pip install -r requirements.txt
python -m spacy download en_core_web_sm   # optional; blank model works too

python scripts/validate_dataset.py
python scripts/prepare_data.py
python train.py
python evaluate.py
python inference.py "Block 2 hours tomorrow for gym"
```

## What gets created

| File | Purpose |
|------|---------|
| `data/train.json` | **Merged** dataset from both CSVs |
| `data/spacy_train.json` | 80% training split |
| `data/spacy_dev.json` | 10% validation split |
| `data/spacy_test.json` | 10% test split |
| `data/metrics.json` | Evaluation results |
| `models/schedule-nlu/` | Trained spaCy intent model |

## Intents trained

**Scheduling** (`labeling-template.csv`):

- `create_task`
- `list_schedule`
- `suggest_times`
- `unknown`

**Conversation** (`conversation-template.csv`):

- `greeting`
- `thanks`
- `goodbye`
- `bot_capabilities` — what the bot can do / support overview
- `how_to` — step-by-step usage instructions
- `small_talk`

(`clarify` is derived at runtime when slots are missing — not trained separately.)

## Smart learning loop (Phases A–C)

The backend improves from unrecognized chats automatically:

| Layer | What it does | Env |
|-------|----------------|-----|
| **A — Scheduling rescue** | Scheduling-ish `unknown` → `clarify` with partial slots | Always on |
| **B — Similarity rescue** | Match against `train.json` via TF-IDF cosine similarity | `NLU_SIMILARITY_THRESHOLD` (default `0.72`) |
| **B — Auto-train** | Retrain when enough safe (non-unknown) items are queued | `NLU_AUTO_TRAIN_ENABLED=1`, `NLU_AUTO_TRAIN_THRESHOLD=20` |
| **C — LLM fallback** | OpenAI-compatible API for unknown runtime + admin pre-label | `NLU_LLM_ENABLED=1`, `OPENAI_API_KEY` |

Admin → **Unrecognized Chat Queue**: pick **Train as** intent per row (or **LLM Pre-label**), then **Train**.

## Retrain after adding data

1. Add rows to `data/labeling-template.csv` and/or `data/conversation-template.csv`
2. `python scripts/validate_dataset.py`
3. `python scripts/prepare_data.py`  ← merges both CSVs
4. `python train.py`
5. `python evaluate.py`

## Backend integration (Phase 4)

Set in `.env`:

```
NLU_MODE=hybrid
```

| Mode | Behavior |
|------|----------|
| `rules` | Regex + chrono-node only (default) |
| `model` | spaCy intent only; unknown if model unavailable |
| `hybrid` | Model intent + rule slot filling; falls back to rules if model fails |

The Node app spawns `logic/ml/inference_worker.py` (persistent Python process) for fast inference.
Requires Python with spaCy and the trained model at `models/schedule-nlu/`.

Optional env vars: `ML_PYTHON`, `NLU_MODEL_MIN_CONFIDENCE` (default `0.65`), `ML_USE_CLI=1` to use one-shot CLI instead of worker.
