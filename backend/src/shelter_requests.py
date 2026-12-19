"""Shelter requests: public listings, owner-managed writes, protected private details."""
from uuid import uuid4

from botocore.exceptions import ClientError

import access
import auth
import db
import views
from common import (ApiError, now_iso, opt_str, parse_item_type, req_area,
                    req_int, req_str, success)

URGENCIES = {"LOW": 1, "MEDIUM": 2, "HIGH": 3}
TEXT_FIELDS = {"shelterName": 100, "address": 300, "contactName": 100,
               "contactPhone": 30, "notes": 500}


def _urgency(value):
    if not isinstance(value, str) or value.upper() not in URGENCIES:
        raise ApiError(400, "VALIDATION_ERROR", "'urgency' must be LOW, MEDIUM or HIGH.")
    return value.upper()


def _load(request_id):
    item = db.get_item(db.REQUEST_TABLE, {"requestId": request_id})
    if not item:
        raise ApiError(404, "REQUEST_NOT_FOUND", "Shelter request not found.")
    return item


# ---- Public reads -----------------------------------------------------------

def list_requests(req):
    items = db.scan_all(db.REQUEST_TABLE)
    if req.query.get("itemType"):
        itype = parse_item_type(req.query["itemType"])
        items = [i for i in items if i["itemType"] == itype]
    if req.query.get("status"):
        items = [i for i in items if i["status"] == req.query["status"].upper()]
    if req.query.get("openOnly", "").lower() == "true":
        items = [i for i in items if i["status"] == "ACTIVE" and i["quantityOutstanding"] > 0]
    items.sort(key=lambda i: (-URGENCIES.get(i.get("urgency"), 2), i["createdAt"]))
    return success([views.public_request(i) for i in items], count=len(items))


def get_request(req):
    return success(views.public_request(_load(req.params["requestId"])))

def my_requests(req):
    """Shelter requests owned by the caller, with private details."""
    user = auth.require_role(req, auth.SHELTER)
    items = [i for i in db.scan_all(db.REQUEST_TABLE) if i.get("ownerId") == user.id]
    items.sort(key=lambda i: i["createdAt"], reverse=True)
    return success([views.private_request(i, True) for i in items], count=len(items))

# ---- Protected reads ----------------------------------------------------------

def private_request(req):
    """Full address, contacts, notes: owner, admin, or a volunteer with an active claim."""
    user = auth.require_user(req)
    request_id = req.params["requestId"]
    item = _load(request_id)
    is_owner = item.get("ownerId") == user.id
    if not (user.is_admin or is_owner or access.has_active_claim(user.id, request_id=request_id)):
        raise ApiError(403, "FORBIDDEN", "You do not have access to this shelter request's private details.")
    return success(views.private_request(item, is_owner))


# ---- Protected writes -----------------------------------------------------------

def create(req):
    user = auth.require_role(req, auth.SHELTER)
    body = req.json()
    needed = req_int(body, "quantityNeeded")
    address = req_str(body, "address", 300)
    now = now_iso()
    item = {
        "requestId": "sr_" + uuid4().hex[:12],
        "shelterName": req_str(body, "shelterName", 100),
        "area": req_area(body, address),
        "address": address,
        "itemType": parse_item_type(body.get("itemType")),
        "quantityNeeded": needed,
        "quantityAllocated": 0,
        "quantityDelivered": 0,
        "quantityOutstanding": needed,
        "urgency": _urgency(body["urgency"]) if "urgency" in body else "MEDIUM",
        "status": "ACTIVE",
        "ownerId": user.id,
        "createdAt": now,
        "updatedAt": now,
    }
    for field in ("contactName", "contactPhone", "notes"):
        value = opt_str(body, field, TEXT_FIELDS[field])
        if value:
            item[field] = value
    db.table(db.REQUEST_TABLE).put_item(Item=item, ConditionExpression="attribute_not_exists(requestId)")
    return success(views.private_request(item, True), 201)


def update(req):
    user = auth.require_role(req, auth.SHELTER)
    request_id = req.params["requestId"]
    body = req.json()
    names, values = {}, {":now": now_iso()}
    sets, conds = ["updatedAt = :now"], ["attribute_exists(requestId)"]

    for field, max_len in TEXT_FIELDS.items():
        if field in body:
            names[f"#{field}"] = field
            values[f":{field}"] = req_str(body, field, max_len)
            sets.append(f"#{field} = :{field}")
    if "area" in body:
        names["#area"] = "area"
        values[":area"] = req_area(body)
        sets.append("#area = :area")
    if "urgency" in body:
        names["#urgency"] = "urgency"
        values[":urgency"] = _urgency(body["urgency"])
        sets.append("#urgency = :urgency")
    if "status" in body:
        if body["status"] not in ("ACTIVE", "CLOSED"):
            raise ApiError(400, "VALIDATION_ERROR", "'status' must be ACTIVE or CLOSED.")
        names["#status"] = "status"
        values[":status"] = body["status"]
        sets.append("#status = :status")
    if "quantityNeeded" in body:
        values[":needed"] = req_int(body, "quantityNeeded")
        sets += ["quantityNeeded = :needed", "quantityOutstanding = :needed - quantityAllocated"]
        conds.append("quantityAllocated <= :needed")  # cannot drop below committed pickups
    if len(sets) == 1:
        raise ApiError(400, "VALIDATION_ERROR", "No updatable fields were provided.")
    if not user.is_admin:
        conds.append("ownerId = :uid")
        values[":uid"] = user.id

    kwargs = dict(Key={"requestId": request_id}, UpdateExpression="SET " + ", ".join(sets),
                  ConditionExpression=" AND ".join(conds),
                  ExpressionAttributeValues=values, ReturnValues="ALL_NEW")
    if names:
        kwargs["ExpressionAttributeNames"] = names
    try:
        resp = db.table(db.REQUEST_TABLE).update_item(**kwargs)
    except ClientError as err:
        if err.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        current = _load(request_id)  # 404 if missing
        if not user.is_admin and current.get("ownerId") != user.id:
            raise ApiError(403, "FORBIDDEN", "You can only edit shelter requests you own.")
        raise ApiError(409, "QUANTITY_BELOW_ALLOCATED",
                       f"Cannot reduce below the {current['quantityAllocated']} already committed to pickups.",
                       {"quantityAllocated": current["quantityAllocated"]})
    return success(views.private_request(resp["Attributes"], resp["Attributes"].get("ownerId") == user.id))