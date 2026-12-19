"""Collection points: public listings, owner-managed writes, protected private details."""
from uuid import uuid4

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

import access
import auth
import db
import views
from common import (ApiError, MAX_QTY, now_iso, opt_str, parse_item_type,
                    req_area, req_int, req_str, success)

PROFILE = "#PROFILE"


def group_rows(items):
    """Internal grouping of raw rows. Never returned directly to clients."""
    points = {}
    for it in items:
        entry = points.setdefault(it["pointId"], {"profile": None, "inventory": []})
        if it["itemType"] == PROFILE:
            entry["profile"] = it
        else:
            entry["inventory"].append(it)
    return [p for p in points.values() if p["profile"]]


def _load_point(point_id):
    resp = db.table(db.COLLECTION_TABLE).query(
        KeyConditionExpression=Key("pointId").eq(point_id), ConsistentRead=True)
    groups = group_rows(resp.get("Items", []))
    if not groups:
        raise ApiError(404, "POINT_NOT_FOUND", "Collection point not found.")
    return groups[0]


# ---- Public reads -----------------------------------------------------------

def list_points(req):
    groups = group_rows(db.scan_all(db.COLLECTION_TABLE))
    if req.query.get("itemType"):
        itype = parse_item_type(req.query["itemType"])
        groups = [g for g in groups
                  if any(i["itemType"] == itype and i["quantityAvailable"] > 0 for i in g["inventory"])]
    groups.sort(key=lambda g: g["profile"].get("createdAt", ""), reverse=True)
    data = [views.public_point(g["profile"], g["inventory"]) for g in groups]
    return success(data, count=len(data))


def get_point(req):
    g = _load_point(req.params["pointId"])
    return success(views.public_point(g["profile"], g["inventory"]))

def my_points(req):
    """Collection points owned by the caller, with private details."""
    user = auth.require_role(req, auth.MANAGER)
    groups = [g for g in group_rows(db.scan_all(db.COLLECTION_TABLE))
              if g["profile"].get("ownerId") == user.id]
    groups.sort(key=lambda g: g["profile"].get("createdAt", ""), reverse=True)
    data = [views.private_point(g["profile"], g["inventory"], True) for g in groups]
    return success(data, count=len(data))

# ---- Protected reads ----------------------------------------------------------

def private_point(req):
    """Full address and contacts: owner, admin, or a volunteer with an active claim."""
    user = auth.require_user(req)
    point_id = req.params["pointId"]
    g = _load_point(point_id)
    is_owner = g["profile"].get("ownerId") == user.id
    if not (user.is_admin or is_owner or access.has_active_claim(user.id, point_id=point_id)):
        raise ApiError(403, "FORBIDDEN", "You do not have access to this collection point's private details.")
    return success(views.private_point(g["profile"], g["inventory"], is_owner))


# ---- Protected writes -----------------------------------------------------------

def create(req):
    user = auth.require_role(req, auth.MANAGER)
    body = req.json()
    name = req_str(body, "name", 100)
    address = req_str(body, "address", 300)
    area = req_area(body, address)
    contact_name = opt_str(body, "contactName", 100)
    contact_phone = opt_str(body, "contactPhone", 30)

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
    profile = {"pointId": point_id, "itemType": PROFILE, "name": name, "area": area,
               "address": address, "ownerId": user.id, "createdAt": now, "updatedAt": now}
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
    return success(views.private_point(profile, rows_out, True), 201)


def update_point(req):
    user = auth.require_role(req, auth.MANAGER)
    point_id = req.params["pointId"]
    body = req.json()
    names, values = {}, {":now": now_iso()}
    sets = ["updatedAt = :now"]
    for field, max_len in (("name", 100), ("address", 300), ("contactName", 100), ("contactPhone", 30)):
        if field in body:
            names[f"#{field}"] = field
            values[f":{field}"] = req_str(body, field, max_len)
            sets.append(f"#{field} = :{field}")
    if "area" in body:
        names["#area"] = "area"
        values[":area"] = req_area(body)
        sets.append("#area = :area")
    if len(sets) == 1:
        raise ApiError(400, "VALIDATION_ERROR", "No updatable fields were provided.")

    condition = "attribute_exists(pointId)"
    if not user.is_admin:
        condition += " AND ownerId = :uid"
        values[":uid"] = user.id
    try:
        db.table(db.COLLECTION_TABLE).update_item(
            Key={"pointId": point_id, "itemType": PROFILE},
            UpdateExpression="SET " + ", ".join(sets),
            ConditionExpression=condition,
            ExpressionAttributeNames=names or None,
            ExpressionAttributeValues=values) if names else db.table(db.COLLECTION_TABLE).update_item(
            Key={"pointId": point_id, "itemType": PROFILE},
            UpdateExpression="SET " + ", ".join(sets),
            ConditionExpression=condition,
            ExpressionAttributeValues=values)
    except ClientError as err:
        if err.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        _load_point(point_id)  # raises 404 if it does not exist
        raise ApiError(403, "FORBIDDEN", "You can only edit collection points you own.")
    g = _load_point(point_id)
    return success(views.private_point(g["profile"], g["inventory"], g["profile"].get("ownerId") == user.id))


def adjust_inventory(req):
    """Atomically add (+delta) or remove (-delta) stock; the ownership check is in the same transaction."""
    user = auth.require_role(req, auth.MANAGER)
    point_id = req.params["pointId"]
    body = req.json()
    itype = parse_item_type(body.get("itemType"))
    delta = req_int(body, "delta", -MAX_QTY, MAX_QTY)
    if delta == 0:
        raise ApiError(400, "VALIDATION_ERROR", "'delta' must not be zero.")

    check_cond, check_values = "attribute_exists(pointId)", None
    if not user.is_admin:
        check_cond += " AND ownerId = :uid"
        check_values = {":uid": user.id}

    now = now_iso()
    values = {":d": delta, ":zero": 0, ":now": now}
    condition = None
    if delta < 0:
        values[":need"] = -delta
        condition = "quantityAvailable >= :need"

    ops = [
        db.tx_check(db.COLLECTION_TABLE, {"pointId": point_id, "itemType": PROFILE},
                    check_cond, check_values),
        db.tx_update(db.COLLECTION_TABLE, {"pointId": point_id, "itemType": itype},
                     "SET quantityAvailable = if_not_exists(quantityAvailable, :zero) + :d, "
                     "updatedAt = :now", values, condition),
    ]
    try:
        db.transact(ops)
    except db.TransactionFailed as exc:
        r = exc.reasons
        if r[0]["code"] == "ConditionalCheckFailed":
            if r[0]["item"] is None:
                raise ApiError(404, "POINT_NOT_FOUND", "Collection point not found.")
            raise ApiError(403, "FORBIDDEN", "You can only manage inventory at collection points you own.")
        if r[1]["code"] == "ConditionalCheckFailed":
            available = r[1]["item"]["quantityAvailable"] if r[1]["item"] else 0
            raise ApiError(409, "INSUFFICIENT_STOCK",
                           f"Cannot remove {-delta}; only {available} available.",
                           {"available": available})
        raise ApiError(409, "CONFLICT", "Concurrent update in progress. Please retry.")
    row = db.get_item(db.COLLECTION_TABLE, {"pointId": point_id, "itemType": itype})
    return success({"pointId": point_id, "itemType": itype,
                    "quantityAvailable": row["quantityAvailable"], "updatedAt": row["updatedAt"]})