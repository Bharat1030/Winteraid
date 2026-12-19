"""Shelter supply requests."""
from uuid import uuid4

from botocore.exceptions import ClientError

import db
from common import (ApiError, now_iso, opt_str, parse_item_type, req_int,
                    req_str, success)

URGENCIES = {"LOW": 1, "MEDIUM": 2, "HIGH": 3}
TEXT_FIELDS = {"shelterName": 100, "address": 300, "contactName": 100,
               "contactPhone": 30, "notes": 500}


def _present(item):
    needed, allocated, delivered = item["quantityNeeded"], item["quantityAllocated"], item["quantityDelivered"]
    if delivered >= needed:
        fulfillment = "FULFILLED"
    elif allocated >= needed:
        fulfillment = "FULLY_ALLOCATED"
    elif allocated > 0:
        fulfillment = "PARTIALLY_ALLOCATED"
    else:
        fulfillment = "OPEN"
    return {**item, "fulfillment": fulfillment}


def _urgency(value):
    if not isinstance(value, str) or value.upper() not in URGENCIES:
        raise ApiError(400, "VALIDATION_ERROR", "'urgency' must be LOW, MEDIUM or HIGH.")
    return value.upper()


def create(req):
    body = req.json()
    needed = req_int(body, "quantityNeeded")
    now = now_iso()
    item = {
        "requestId": "sr_" + uuid4().hex[:12],
        "shelterName": req_str(body, "shelterName", 100),
        "address": req_str(body, "address", 300),
        "itemType": parse_item_type(body.get("itemType")),
        "quantityNeeded": needed,
        "quantityAllocated": 0,
        "quantityDelivered": 0,
        "quantityOutstanding": needed,
        "urgency": _urgency(body["urgency"]) if "urgency" in body else "MEDIUM",
        "status": "ACTIVE",
        "ownerId": opt_str(body, "ownerId", 64) or "anonymous",
        "createdAt": now,
        "updatedAt": now,
    }
    for field in ("contactName", "contactPhone", "notes"):
        value = opt_str(body, field, TEXT_FIELDS[field])
        if value:
            item[field] = value
    db.table(db.REQUEST_TABLE).put_item(Item=item, ConditionExpression="attribute_not_exists(requestId)")
    return success(_present(item), 201)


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
    return success([_present(i) for i in items], count=len(items))


def get_request(req):
    item = db.get_item(db.REQUEST_TABLE, {"requestId": req.params["requestId"]})
    if not item:
        raise ApiError(404, "REQUEST_NOT_FOUND", "Shelter request not found.")
    return success(_present(item))


def update(req):
    request_id = req.params["requestId"]
    body = req.json()
    now = now_iso()
    names, values = {}, {":now": now}
    sets, conds = ["updatedAt = :now"], ["attribute_exists(requestId)"]

    for field, max_len in TEXT_FIELDS.items():
        if field in body:
            names[f"#{field}"] = field
            values[f":{field}"] = req_str(body, field, max_len)
            sets.append(f"#{field} = :{field}")
    if "urgency" in body:
        names["#urgency"] = "urgency"
        values[":urgency"] = _urgency(body["urgency"])
        sets.append("#urgency = :urgency")
    if "status" in body:
        status = body["status"]
        if status not in ("ACTIVE", "CLOSED"):
            raise ApiError(400, "VALIDATION_ERROR", "'status' must be ACTIVE or CLOSED.")
        names["#status"] = "status"
        values[":status"] = status
        sets.append("#status = :status")
    if "quantityNeeded" in body:
        values[":needed"] = req_int(body, "quantityNeeded")
        sets += ["quantityNeeded = :needed", "quantityOutstanding = :needed - quantityAllocated"]
        conds.append("quantityAllocated <= :needed")  # cannot drop below committed pickups

    if len(sets) == 1:
        raise ApiError(400, "VALIDATION_ERROR", "No updatable fields were provided.")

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
        current = db.get_item(db.REQUEST_TABLE, {"requestId": request_id})
        if not current:
            raise ApiError(404, "REQUEST_NOT_FOUND", "Shelter request not found.")
        raise ApiError(409, "QUANTITY_BELOW_ALLOCATED",
                       f"Cannot reduce below the {current['quantityAllocated']} already committed to pickups.",
                       {"quantityAllocated": current["quantityAllocated"]})
    return success(_present(resp["Attributes"]))
