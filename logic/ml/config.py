from pathlib import Path

ML_ROOT = Path(__file__).resolve().parent
DATA_DIR = ML_ROOT / "data"
MODELS_DIR = ML_ROOT / "models"
MODEL_DIR = MODELS_DIR / "schedule-nlu"

CSV_PATH = DATA_DIR / "labeling-template.csv"
CONVERSATION_CSV_PATH = DATA_DIR / "conversation-template.csv"
TRAIN_JSON_PATH = DATA_DIR / "train.json"
SPACY_TRAIN_PATH = DATA_DIR / "spacy_train.json"
SPACY_DEV_PATH = DATA_DIR / "spacy_dev.json"
SPACY_TEST_PATH = DATA_DIR / "spacy_test.json"
NER_TRAIN_PATH = DATA_DIR / "ner_train.json"
METRICS_PATH = DATA_DIR / "metrics.json"
FAILED_PARSES_PATH = DATA_DIR / "failed-parses.jsonl"

# Soft default when title + deadline exist but duration is missing (minutes).
DEFAULT_DURATION_MINUTES = 60

NER_LABELS = frozenset({"TASK", "DURATION", "DEADLINE"})

VALID_INTENTS = frozenset(
    {
        "create_task",
        "list_schedule",
        "suggest_times",
        "greeting",
        "thanks",
        "goodbye",
        "bot_capabilities",
        "how_to",
        "small_talk",
        "unknown",
    }
)

VALID_PRIORITIES = frozenset({"low", "medium", "high"})
VALID_PREFERRED_TIMES = frozenset({"morning", "afternoon", "evening"})

TRAIN_RATIO = 0.8
DEV_RATIO = 0.1
TEST_RATIO = 0.1
RANDOM_SEED = 42

N_ITER = 50
BATCH_SIZE = 8
DROPOUT = 0.35
MIN_CONFIDENCE = 0.8
