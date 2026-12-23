"""Weekly lead search, reusing the Lead Finder's own functions.

It only ADDS new leads; it never edits or deletes existing ones.
This repo is public, so its run logs are too: print counts only.
"""
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

FOLDER = Path(__file__).resolve().parent.parent / "lead-finder"
sys.path.insert(0, str(FOLDER))

# Load app.py's functions without running its screen (everything from set_page_config down).
source = (FOLDER / "app.py").read_text(encoding="utf-8")
app = {"__name__": "lead_finder"}
exec(compile(source.split("\nst.set_page_config")[0], "app.py", "exec"), app)
storage = app["storage"]


def split(name, default):
    return [x.strip() for x in (os.getenv(name) or default).split(";") if x.strip()]


def main():
    apify, gemini = os.getenv("APIFY_TOKEN", ""), os.getenv("GEMINI_API_KEY", "")
    app["groq"] = os.getenv("GROQ_API_KEY", "")
    if not (apify and (gemini or app["groq"])):
        sys.exit("Add APIFY_TOKEN and an AI key to the repository secrets.")
    limit = min(int(os.getenv("LIMIT") or 10), 30)
    skip = [w.lower() for w in split("SKIP", "salon; parlour")]
    collection = storage.connect(os.environ["FIREBASE_KEY"])
    known = set()
    for doc in collection.where("leadSource", "==", "Lead Finder").stream():
        data = doc.to_dict()
        known.add((str(data.get("company", "")).lower(), str(data.get("address", "")).lower()))

    added = failed = 0
    for niche in split("NICHES", "cafe; bakery"):
        for area in split("AREAS", "Gurugram, India"):
            try:
                items = app["scrape_maps"](apify, niche, area, limit)
            except Exception as error:
                print("A search failed:", type(error).__name__)
                failed += 1
                continue
            for item in items:
                lead = app["to_lead"](item)
                mark = (lead["company"].lower(), lead["address"].lower())
                if not lead["company"] or mark in known or any(w in lead["category"].lower() for w in skip):
                    continue
                try:
                    text = app["read_website"](lead) if lead["website"] else ""
                except Exception:
                    text = ""
                if sum(bool(lead[k]) for k in app["CONTACTS"]) < 2:
                    continue
                try:
                    app["ai_review"](gemini, lead, text)
                except Exception as error:
                    lead["gaps"] = "AI review failed"  # retry later from the Lead Finder
                    print("An AI review failed:", type(error).__name__)
                now = datetime.now(timezone.utc).isoformat()
                record = {storage.NAMES.get(c, c): storage.to_crm(c, v) for c, v in lead.items()}
                record.update(name=lead["company"], leadSource="Lead Finder",
                              createdAt=now, updatedAt=now, convertedClientId=None)
                collection.document().set(record)
                known.add(mark)
                added += 1
    print(f"Added {added} new leads.")
    if failed:
        sys.exit(f"{failed} searches failed. Check your Apify account.")


if __name__ == "__main__":
    main()
