"""
Scores a local Ollama model on the held-out test files and prints a comparison table.

  python ml/evaluate.py --model synapse-writer              # fine-tuned model (after you import it)
  python ml/evaluate.py --model qwen3.5:4b --label base-4b  # an un-tuned model, for the comparison
  python ml/evaluate.py --table                             # print every saved result side by side

Metrics (per task, per test file):
  fact_all   share of replies that contain EVERY required fact (ids, units, times, names, amounts)
  exact      share of replies identical to the reference (meaningful for staff_task, a fixed format)
  no_invent  share of replies whose numbers all appear in the input (no invented figures)
  sec        average seconds per reply
Results are saved to ml/results/<label>.json. Only the local Ollama server is called (no external API).
"""
from __future__ import annotations

import argparse
import json
import re
import time
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).parent
RESULTS = ROOT / "results"
NUM = re.compile(r"\d+")


def chat(host: str, model: str, messages: list[dict], max_tokens: int) -> str:
    body = json.dumps({"model": model, "messages": messages, "stream": False, "think": False,
                       "options": {"temperature": 0, "num_predict": max_tokens}}).encode()
    req = urllib.request.Request(f"{host}/api/chat", data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return json.load(r)["message"]["content"].strip()


def score(task: str, user: str, ref: str, facts: list[str], out: str) -> dict:
    in_nums = set(NUM.findall(user))
    return {
        "fact_all": all(f in out for f in facts),
        "exact": out.strip() == ref.strip(),
        "no_invent": all(n in in_nums for n in NUM.findall(out)),
    }


def run(args: argparse.Namespace) -> None:
    RESULTS.mkdir(exist_ok=True)
    label = args.label or args.model
    report: dict = {"model": args.model, "label": label, "files": {}}
    for name in ("test_seen", "test_unseen"):
        rows = [json.loads(l) for l in (ROOT / "data" / f"{name}.jsonl").read_text(encoding="utf-8").splitlines()]
        if args.limit:
            rows = rows[: args.limit]
        agg: dict[str, dict[str, list]] = defaultdict(lambda: defaultdict(list))
        for i, row in enumerate(rows):
            sys_msg, user, ref = row["messages"]
            t0 = time.time()
            out = chat(args.host, args.model, [sys_msg, user], 700)
            sec = time.time() - t0
            s = score(row["meta"]["task"], user["content"], ref["content"], row["meta"]["facts"], out)
            for k, v in {**s, "sec": sec}.items():
                agg[row["meta"]["task"]][k].append(v)
            if args.verbose and i < 3:
                print(f"\n[{name}/{row['meta']['task']}]\n{out}\n")
        report["files"][name] = {t: {k: round(sum(v) / len(v), 3) for k, v in m.items()} | {"n": len(m["sec"])} for t, m in agg.items()}
        print(name, json.dumps(report["files"][name], ensure_ascii=False))
    (RESULTS / f"{re.sub(r'[^A-Za-z0-9_.-]', '_', label)}.json").write_text(json.dumps(report, indent=2), encoding="utf-8")


def table() -> None:
    reports = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(RESULTS.glob("*.json"))]
    print(f"{'model':<22}{'test':<13}{'task':<18}{'fact_all':>9}{'exact':>7}{'no_invent':>10}{'sec':>7}")
    for r in reports:
        for fname, tasks in r["files"].items():
            for task, m in tasks.items():
                print(f"{r['label']:<22}{fname:<13}{task:<18}{m['fact_all']:>9.2f}{m['exact']:>7.2f}{m['no_invent']:>10.2f}{m['sec']:>7.1f}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--model")
    ap.add_argument("--label")
    ap.add_argument("--host", default="http://localhost:11434")
    ap.add_argument("--limit", type=int, default=0, help="rows per test file (0 = all)")
    ap.add_argument("--verbose", action="store_true")
    ap.add_argument("--table", action="store_true")
    a = ap.parse_args()
    table() if a.table else run(a)
