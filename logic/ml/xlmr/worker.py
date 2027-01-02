"""Keeps the model loaded and answers one JSON request per line: {"text", "pending"}.

The server names the model file to load as the first argument.
"""
import json
import sys

from chat import predict  # imports train.py first, which sets offline mode
from train import BASE, Model

import torch
from transformers import AutoTokenizer


def reply(payload):
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def main():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    tokenizer = AutoTokenizer.from_pretrained(BASE)
    model = Model()
    model.load_state_dict(torch.load(sys.argv[1], map_location="cpu", weights_only=True))
    model.to(device).eval()
    reply({"status": "ready", "device": device, "model": sys.argv[1]})

    for line in sys.stdin:
        try:
            request = json.loads(line)
            reply(predict(request["text"], model, tokenizer, device, bool(request.get("pending"))))
        except Exception as error:  # answer every request, so the server never waits for nothing
            reply({"error": str(error)})


if __name__ == "__main__":
    main()
