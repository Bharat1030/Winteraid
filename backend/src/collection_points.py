"""Collection points and their per-item-type inventory."""
from uuid import uuid4

from boto3.dynamodb.conditions import Key

import db
from common import (ApiError, MAX_QTY, now_iso, opt_str, parse_item_type,
                    req_int, req_str, success)

PROFILE = "#PROFILE"


def _group(items):
    points = {}
    for it in items:
        entry = points.setdefault(it["pointId"], {"pointId": it["pointId"], "inventory": []})
        if it["itemType"] == PROFILE:
            entry.update({k: v for k, v in it.items() if k != "itemType"})
        else:
            entry["inventory"].append({
                "itemType": it["itemType"],
                "quantityAvailable": it["quantityAvailable"],
                "updatedAt": it.get("updatedAt"),
            })
    result = []
    for p in points.values():
        if "name" not in p:  # inventory row without a profile: ignore
            continue
        p["inventory"].sort(key=lambda i: i["itemType"])
        p["totalAvailable"] = sum(i["quantityAvailable"] for i in p["inventory"])
        result.append(p)
    return result


def create(req):
    body = req.json()
    name = req_str(body, "name", 100)
    address = req_str(body, "address", 300)
    contact_name = opt_str(body, "contactName", 100)
    contact_phone = opt_str(body, "contactPhone", 30)
    owner_id = opt_str(body, "ownerId", 64) or "anonymous"  # replaced by Cognito later

    rows = body.get("inventory", [])
    if not isinstance(rows, list) or len(rows) > 20:
        raise ApiError(400, "VALIDATION_ERROR", "'inventory' must be a list of at most 20 entries.")
    stock = {}
    for row in rows:
        if not isinstance(row, dict):
            raise ApiError(400, "VALIDATION_ERROR", "Each inventory entry must be an object.")
        itype = parse_item_type(row.get("itemType"))
        if itype in stock:
            raise ApiError(400, "VALIDATION_ERROR", f"Duplicate itemType '{itype}' in inventory.")
        stock[itype] = req_int(row, "quantity")

    point_id = "cp_" + uuid4().hex[:12]
    now = now_iso()
    profile = {"pointId": point_id, "itemType": PROFILE, "name": name, "address": address,
               "ownerId": owner_id, "createdAt": now, "updatedAt": now}
    if contact_name:
        profile["contactName"] = contact_name
    if contact_phone:
        profile["contactPhone"] = contact_phone

    ops = [db.tx_put(db.COLLECTION_TABLE, profile, "attribute_not_exists(pointId)")]
    rows_out = []
    for itype, qty in stock.items():
        row = {"pointId": point_id, "itemType": itype, "quantityAvailable": qty, "updatedAt": now}
        rows_out.append(row)
        ops.append(db.tx_put(db.COLLECTION_TABLE, row, "attribute_not_exists(pointId)"))
    try:
        db.transact(ops)
    except db.TransactionFailed:
        raise ApiError(409, "CONFLICT", "Could not create the collection point. Please retry.")
    return success(_group([profile] + rows_out)[0], 201)


def list_points(req):
    points = _group(db.scan_all(db.COLLECTION_TABLE))
    if req.query.get("itemType"):
        itype = parse_item_type(req.query["itemType"])
        points = [p for p in points
                  if any(i["itemType"] == itype and i["quantityAvailable"] > 0 for i in p["inventory"])]
    points.sort(key=lambda p: p.get("createdAt", ""), reverse=True)
    return success(points, count=len(points))


def get_point(req):
    resp = db.table(db.COLLECTION_TABLE).query(
        KeyConditionExpression=Key("pointId").eq(req.params["pointId"]), ConsistentRead=True)
    points = _group(resp.get("Items", []))
    if not points:
        raise ApiError(404, "POINT_NOT_FOUND", "Collection point not found.")
    return success(points[0])


def adjust_inventory(req):
    """Atomically add (+delta) or remove (-delta) stock. Never overwrites with an absolute value."""
    point_id = req.params["pointId"]
    body = req.json()
    itype = parse_item_type(body.get("itemType"))
    delta = req_int(body, "delta", -MAX_QTY, MAX_QTY)
    if delta == 0:
        raise ApiError(400, "VALIDATION_ERROR", "'delta' must not be zero.")

    now = now_iso()
    values = {":d": delta, ":zero": 0, ":now": now}
    condition = None
    if delta < 0:
        values[":need"] = -delta
        condition = "quantityAvailable >= :need"

    ops = [
        db.tx_check(db.COLLECTION_TABLE, {"pointId": point_id, "itemType": PROFILE},
                    "attribute_exists(pointId)"),
        db.tx_update(db.COLLECTION_TABLE, {"pointId": point_id, "itemType": itype},
                     "SET quantityAvailable = if_not_exists(quantityAvailable, :zero) + :d, "
                     "updatedAt = :now", values, condition),
    ]
    try:
        db.transact(ops)
    except db.TransactionFailed as exc:
        r = exc.reasons
        if r[0]["code"] == "ConditionalCheckFailed":
            raise ApiError(404, "POINT_NOT_FOUND", "Collection point not found.")
        if r[1]["code"] == "ConditionalCheckFailed":
            available = r[1]["item"]["quantityAvailable"] if r[1]["item"] else 0
            raise ApiError(409, "INSUFFICIENT_STOCK",
                           f"Cannot remove {-delta}; only {available} available.",
                           {"available": available})
        raise ApiError(409, "CONFLICT", "Concurrent update in progress. Please retry.")
    return success(db.get_item(db.COLLECTION_TABLE, {"pointId": point_id, "itemType": itype}))