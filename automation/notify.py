"""Telegram alerts for the CRM. Run with "new" or "followups".

This repo is public, so its run logs are too: print counts only.
"""
import json
import os
import sys
from datetime import datetime, timedelta, timezone

import firebase_admin
import requests
from firebase_admin import credentials, firestore

DASHBOARD = "https://tusdio.online/Nav%20Bar/auth/owner/owner.html"


def send(text):
    response = requests.post(
        f"https://api.telegram.org/bot{os.environ['TELEGRAM_BOT_TOKEN']}/sendMessage",
        json={"chat_id": os.environ["TELEGRAM_CHAT_ID"], "text": text[:4000],
              "reply_markup": {"inline_keyboard": [[{"text": "Open Owner Dashboard", "url": DASHBOARD}]]}},
        timeout=30,
    )
    if not response.ok:  # do not print the URL, it contains the token
        sys.exit(f"Telegram refused the message: {response.status_code}")


def new_inquiries(leads):
    count = 0
    for doc in leads.where("alerted", "==", False).stream():
        d = doc.to_dict()
        send("New website inquiry\n"
             f"{d.get('name', '')} ({d.get('company', '')})\n"
             f"Needs: {d.get('serviceInterested', '')}\n"
             f"Email: {d.get('email', '')}\nPhone: {d.get('phone', '')}")
        doc.reference.update({"alerted": True})
        count += 1
    print(f"Sent {count} alerts.")


def followups(leads):
    today = datetime.now(timezone(timedelta(hours=5, minutes=30))).date().isoformat()
    due = []
    for doc in leads.where("nextFollowUpAt", "<=", today).stream():
        d = doc.to_dict()
        if d.get("nextFollowUpAt") and d.get("status") not in ("WON", "LOST"):
            due.append(d)
    due.sort(key=lambda d: d["nextFollowUpAt"], reverse=True)
    if due:
        lines = [f"- {d.get('company') or d.get('name', '')} ({d.get('status', 'NEW')})" for d in due[:30]]
        send(f"{len(due)} follow-ups due\n" + "\n".join(lines))
    print(f"{len(due)} follow-ups due.")


if __name__ == "__main__":
    key = json.loads(os.environ["FIREBASE_KEY"], strict=False)
    firebase_admin.initialize_app(credentials.Certificate(key))
    collection = firestore.client().collection("leads")
    {"new": new_inquiries, "followups": followups}[sys.argv[1]](collection)
