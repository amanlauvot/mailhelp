#!/usr/bin/env python3
"""Local Mailhelp CSV analyzer backed by pandas, NumPy, and Matplotlib."""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path

os.environ.setdefault("MPLCONFIGDIR", "/tmp/mailhelp-matplotlib")
Path(os.environ["MPLCONFIGDIR"]).mkdir(parents=True, exist_ok=True)

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd


MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 5000
LOCAL_WEB_PORTS = (8000, *range(8010, 8021))
ALLOWED_ORIGINS = {
    f"http://{host}:{port}"
    for host in ("localhost", "127.0.0.1")
    for port in LOCAL_WEB_PORTS
}

RULES = [
    ("verify your account", "scam", 3, "Asks you to verify account access"),
    ("confirm your password", "scam", 4, "Requests a password"),
    ("share your password", "scam", 4, "Requests a password"),
    ("social security number", "scam", 4, "Requests sensitive identity information"),
    ("one-time code", "scam", 4, "Requests a security code"),
    ("one time code", "scam", 4, "Requests a security code"),
    ("gift cards", "scam", 3, "Gift card payment is a common scam signal"),
    ("wire transfer", "scam", 3, "Requests an unusual payment method"),
    ("crypto wallet", "scam", 3, "Mentions cryptocurrency payment"),
    ("urgent action required", "scam", 2, "Creates pressure to act quickly"),
    ("account will be suspended", "scam", 3, "Threatens account suspension"),
    ("click here immediately", "scam", 2, "Pressures you to follow a link"),
    ("unclaimed prize", "spam", 2, "Prize claim language is often unsolicited"),
    ("you have won", "spam", 2, "Unexpected winnings can signal spam"),
    ("limited time offer", "spam", 1, "Promotional urgency language"),
    ("act now", "spam", 1, "Promotional urgency language"),
    ("free gift", "spam", 1, "Common unsolicited promotion phrase"),
    ("unsubscribe", "spam", 0, "Often appears in mailing lists"),
    ("100% free", "spam", 2, "Common unsolicited promotion phrase"),
    ("congratulations", "spam", 1, "Can appear in unsolicited prize messages"),
]
COMPILED_RULES = [
    (re.compile(r"(?<![a-z0-9])" + r"\s+".join(re.escape(word) for word in phrase.split()) + r"(?![a-z0-9])", re.I), phrase, kind, weight, reason)
    for phrase, kind, weight, reason in RULES
]


def find_matches(text: str) -> list[dict]:
    found = []
    for pattern, phrase, kind, weight, reason in COMPILED_RULES:
        if pattern.search(text):
            found.append({"phrase": phrase, "type": kind, "weight": weight, "reason": reason})
    return found


def analyze_csv(raw: bytes) -> dict:
    try:
        frame = pd.read_csv(BytesIO(raw), dtype=str, keep_default_na=False, encoding="utf-8-sig")
    except Exception as exc:
        raise ValueError(f"Could not read CSV: {exc}") from exc
    if frame.empty:
        raise ValueError("The CSV needs a header row and at least one email.")

    frame.columns = [re.sub(r"[\s-]+", "_", str(column).strip().lower()) for column in frame.columns]

    def column(*names: str) -> str | None:
        return next((name for name in names if name in frame.columns), None)

    body_col = column("body", "email_body", "message", "email", "content", "email_content")
    if not body_col:
        raise ValueError('Could not find a message column. Add a "body" or "message" column.')
    subject_col = column("subject", "title")
    sender_col = column("sender", "from", "from_address", "email_address")
    expected_col = column("expected_category", "category", "label", "actual_category")

    def values(name: str | None) -> pd.Series:
        return frame[name].fillna("").astype(str).str.strip() if name else pd.Series([""] * len(frame), index=frame.index)

    subject = values(subject_col)
    sender = values(sender_col)
    body = values(body_col)
    expected = values(expected_col).str.lower()
    emails = pd.DataFrame({"sender": sender, "subject": subject, "body": body, "expected": expected})
    emails = emails.loc[(emails["sender"] != "") | (emails["subject"] != "") | (emails["body"] != "")].copy()
    if emails.empty:
        raise ValueError("No email rows were found in this CSV.")
    if len(emails) > MAX_ROWS:
        raise ValueError(f"This demo accepts up to {MAX_ROWS:,} emails per CSV.")

    emails["_text"] = emails["subject"] + "\n" + emails["body"]
    emails["matches"] = emails["_text"].map(find_matches)
    emails["scam_score"] = emails["matches"].map(lambda matches: sum(m["weight"] for m in matches if m["type"] == "scam"))
    emails["spam_score"] = emails["matches"].map(lambda matches: sum(m["weight"] for m in matches if m["type"] == "spam"))

    scam_score = emails["scam_score"].to_numpy(dtype=int)
    spam_score = emails["spam_score"].to_numpy(dtype=int)
    emails["kind"] = np.select(
        [scam_score >= 3, (spam_score >= 2) | (scam_score > 0)],
        ["scam", "spam"],
        default="ham",
    )
    chosen_score = np.where(emails["kind"].to_numpy() == "scam", scam_score,
                            np.where(emails["kind"].to_numpy() == "spam", np.maximum(spam_score, scam_score), 0))
    emails["strength"] = np.select([chosen_score >= 4, chosen_score >= 2], ["Strong", "Moderate"], default="Weak")
    both_scores = (spam_score > 0) & (scam_score > 0)
    emails["review"] = ((emails["kind"].to_numpy() == "ham") | ((scam_score > 0) & (scam_score < 3)) |
                         (both_scores & (np.abs(spam_score - scam_score) <= 1)))
    emails["expected"] = emails["expected"].where(emails["expected"].isin(["ham", "spam", "scam"]), "")
    emails["correct"] = np.where(emails["expected"] == "", None, emails["expected"].to_numpy() == emails["kind"].to_numpy())
    emails["signals"] = emails["matches"].map(lambda matches: [m["phrase"] for m in matches if m["weight"] > 0])

    category_counts = emails["kind"].value_counts().reindex(["ham", "spam", "scam"], fill_value=0)
    labeled = emails.loc[emails["expected"] != ""]
    match_count = int(labeled["correct"].map(bool).sum()) if len(labeled) else 0
    records = emails[["sender", "subject", "body", "kind", "matches", "signals", "strength", "review", "expected", "correct"]].to_dict(orient="records")
    chart_data = create_category_chart(category_counts)
    return {
        "rows": records,
        "counts": {name: int(category_counts[name]) for name in ("ham", "spam", "scam")},
        "metrics": {"total": len(emails), "labeled": len(labeled), "matched": match_count,
                    "mismatched": len(labeled) - match_count},
        "chart": chart_data,
    }


def create_category_chart(counts: pd.Series) -> str:
    labels = ["Ham", "Spam", "Scam"]
    values = [int(counts[name.lower()]) for name in labels]
    colors = ["#3478d4", "#e2a53b", "#df6964"]
    fig, ax = plt.subplots(figsize=(7.8, 3.2), dpi=150)
    fig.patch.set_facecolor("#ffffff")
    ax.set_facecolor("#ffffff")
    bars = ax.bar(labels, values, color=colors, width=0.52, zorder=3)
    ax.set_title("Email Categories", loc="left", color="#334b65", fontsize=13, fontweight="bold", pad=16)
    ax.set_ylabel("Number of emails", color="#6f7e8b", fontsize=9, labelpad=9)
    ax.set_ylim(0, max(values + [1]) * 1.22)
    ax.yaxis.grid(True, color="#eaf0f6", linewidth=0.8, zorder=0)
    ax.set_axisbelow(True)
    ax.spines[["top", "right", "left"]].set_visible(False)
    ax.spines["bottom"].set_color("#dfe7f0")
    ax.tick_params(axis="y", length=0, labelcolor="#82909e", labelsize=8)
    ax.tick_params(axis="x", length=0, labelcolor="#40566d", labelsize=9, pad=8)
    for bar, value in zip(bars, values):
        ax.annotate(f"{value:,}", (bar.get_x() + bar.get_width() / 2, bar.get_height()),
                    xytext=(0, 5), textcoords="offset points", ha="center", va="bottom",
                    color="#334b65", fontsize=9, fontweight="bold")
    fig.tight_layout(pad=1.3)
    image = BytesIO()
    fig.savefig(image, format="png", facecolor=fig.get_facecolor(), bbox_inches="tight")
    plt.close(fig)
    encoded = base64.b64encode(image.getvalue()).decode("ascii")
    return f"data:image/png;base64,{encoded}"


class Handler(BaseHTTPRequestHandler):
    server_version = "MailhelpLocal/1.0"

    def _cors(self) -> None:
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

    def do_OPTIONS(self) -> None:
        origin = self.headers.get("Origin", "")
        if origin not in ALLOWED_ORIGINS:
            self.send_error(403, "This local page origin is not allowed.")
            return
        self.send_response(204)
        self._cors()
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS, GET")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def do_GET(self) -> None:
        if self.path == "/api/health":
            self.send_json(200, {
                "ok": True,
                "build": "mailhelp-multiscreen-20261116",
                "engine": "Python + pandas + NumPy + Matplotlib",
            })
        else:
            self.send_error(404)

    def do_POST(self) -> None:
        if self.path != "/api/analyze":
            self.send_error(404)
            return
        origin = self.headers.get("Origin", "")
        if origin not in ALLOWED_ORIGINS:
            self.send_error(403, "This local page origin is not allowed.")
            return
        length = int(self.headers.get("Content-Length", "0"))
        if length > MAX_BYTES:
            self.send_json(413, {"error": "Please choose a CSV smaller than 5 MB."})
            return
        try:
            result = analyze_csv(self.rfile.read(length))
            self.send_json(200, result)
        except ValueError as exc:
            self.send_json(400, {"error": str(exc)})
        except Exception as exc:  # Keep unexpected errors legible to the local user.
            self.send_json(500, {"error": f"Python analysis failed: {exc}"})

    def send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False, allow_nan=False,
                          default=lambda value: value.item() if isinstance(value, np.generic) else str(value)).encode("utf-8")
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt: str, *args) -> None:
        print(f"[Mailhelp Python API] {self.address_string()} - {fmt % args}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the local Mailhelp pandas/NumPy/Matplotlib analysis API")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8004)
    args = parser.parse_args()
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Mailhelp Python API ready at http://{args.host}:{args.port} (pandas {pd.__version__}, NumPy {np.__version__}, Matplotlib {matplotlib.__version__})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nMailhelp Python API stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
