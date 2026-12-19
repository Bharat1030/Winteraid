"""Public volunteer opportunities: open shelter needs matched to collection points with stock."""
from collections import defaultdict

import db
from collection_points import group_rows
from common import parse_item_type, success
from shelter_requests import URGENCIES


def list_opportunities(req):
    wanted = parse_item_type(req.query["itemType"]) if req.query.get("itemType") else None

    sources = defaultdict(list)
    for entry in group_rows(db.scan_all(db.COLLECTION_TABLE)):
        profile = entry["profile"]
        for row in entry["inventory"]:
            if row["quantityAvailable"] > 0:
                sources[row["itemType"]].append({
                    "pointId": profile["pointId"], "pointName": profile["name"],
                    "pointArea": profile.get("area"), "available": row["quantityAvailable"],
                })

    out = []
    for r in db.scan_all(db.REQUEST_TABLE):
        if r["status"] != "ACTIVE" or r["quantityOutstanding"] <= 0:
            continue
        if wanted and r["itemType"] != wanted:
            continue
        options = sorted(sources.get(r["itemType"], []), key=lambda s: -s["available"])
        if not options:
            continue
        out.append({
            "requestId": r["requestId"], "shelterName": r["shelterName"],
            "shelterArea": r.get("area"), "itemType": r["itemType"],
            "urgency": r.get("urgency", "MEDIUM"),
            "quantityOutstanding": r["quantityOutstanding"],
            "sources": [dict(s, maxClaim=min(s["available"], r["quantityOutstanding"])) for s in options],
        })
    out.sort(key=lambda o: (-URGENCIES.get(o["urgency"], 2), o["requestId"]))
    return success(out, count=len(out))