"""Dashboard metrics."""
from collections import defaultdict

import db
from common import success
from collection_points import PROFILE


def get_stats(req):
    rows = db.scan_all(db.COLLECTION_TABLE)
    requests = db.scan_all(db.REQUEST_TABLE)
    pickups = db.scan_all(db.PICKUP_TABLE)

    by_type = defaultdict(lambda: {"available": 0, "needed": 0, "allocated": 0,
                                   "delivered": 0, "outstanding": 0})
    points = 0
    for r in rows:
        if r["itemType"] == PROFILE:
            points += 1
        else:
            by_type[r["itemType"]]["available"] += r["quantityAvailable"]

    active_requests = 0
    for r in requests:
        t = by_type[r["itemType"]]
        t["allocated"] += r["quantityAllocated"]
        t["delivered"] += r["quantityDelivered"]
        if r["status"] == "ACTIVE":
            active_requests += 1
            t["needed"] += r["quantityNeeded"]
            t["outstanding"] += r["quantityOutstanding"]

    totals = {k: sum(t[k] for t in by_type.values())
              for k in ("available", "needed", "allocated", "delivered", "outstanding")}

    counts = defaultdict(int)
    for p in pickups:
        counts[p["status"]] += 1

    return success({
        "collectionPoints": points,
        "activeShelterRequests": active_requests,
        "totals": totals,
        "byItemType": dict(by_type),
        "pickups": {
            "active": counts["CLAIMED"] + counts["PICKED_UP"],
            "completed": counts["DELIVERED"],
            "issues": counts["ISSUE_REPORTED"],
            "cancelled": counts["CANCELLED"],
            "returned": counts["RETURNED"],
            "lost": counts["LOST"],
            "total": len(pickups),
        },
    })