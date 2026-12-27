"""Keeps leads in the same Firestore `leads` collection as the TUSDIO CRM."""
import json
from datetime import datetime, timezone

import pandas as pd
import streamlit as st

# app column -> CRM field (columns not listed keep their name)
NAMES = {"category": "industry", "service": "serviceInterested", "maps_url": "mapsUrl",
         "instagram_dm": "instagramDm", "email_subject": "emailSubject", "email_body": "emailBody",
         "followup_message": "followupMessage", "followup_date": "nextFollowUpAt"}
STATUS = {"New": "NEW", "Contacted": "CONTACTED", "No reply": "NO_REPLY", "Replied": "QUALIFIED", "Call booked": "MEETING",
          "Proposal": "PROPOSAL", "Negotiation": "NEGOTIATION", "Won": "WON", "Not a fit": "LOST"}
LABEL = {v: k for k, v in STATUS.items()}


@st.cache_resource
def connect(key):
    import firebase_admin
    from firebase_admin import credentials, firestore
    app = firebase_admin.initialize_app(credentials.Certificate(json.loads(key, strict=False)))
    return firestore.client(app).collection("leads")


def load(key, cols):
    rows = []
    for doc in connect(key).where("leadSource", "==", "Lead Finder").stream():
        data = doc.to_dict()
        row = {c: str(data.get(NAMES.get(c, c), "") or "") for c in cols}
        row["score"] = str(data.get("score", ""))
        row["company"] = row["company"] or data.get("name", "")
        row["status"] = LABEL.get(data.get("status"), "New")
        row["id"] = doc.id
        rows.append(row)
    st.session_state["snapshot"] = {r["id"]: dict(r) for r in rows}
    return pd.DataFrame(rows, columns=[*cols, "id"]).fillna("")


def to_crm(column, value):
    if column == "status":
        return STATUS.get(value, "NEW")
    if column == "score" and value:
        number = pd.to_numeric(value, errors="coerce")  # the AI may return text
        return "" if pd.isna(number) else int(number)
    return value


def save(key, df, cols):
    """Write only what changed, so edits made in the CRM are not overwritten."""
    collection, before = connect(key), st.session_state.setdefault("snapshot", {})
    if "id" not in df:
        df["id"] = ""
    df["id"] = df["id"].fillna("")
    for i in df.index:
        row = {c: "" if pd.isna(df.at[i, c]) else str(df.at[i, c]) for c in cols}
        ref = collection.document(df.at[i, "id"] or None)
        old = before.get(ref.id)
        data = {NAMES.get(c, c): to_crm(c, v) for c, v in row.items()
                if old is None or old[c] != v}
        if not data:
            continue
        now = datetime.now(timezone.utc).isoformat()
        data["updatedAt"] = now
        if "company" in data:
            data["name"] = data["company"]
        if old is None:
            data.update(leadSource="Lead Finder", createdAt=now, convertedClientId=None)
        ref.set(data, merge=True)
        df.at[i, "id"] = ref.id
        before[ref.id] = {**row, "id": ref.id}
    for gone in set(before) - set(df["id"]):
        collection.document(gone).delete()
        del before[gone]
