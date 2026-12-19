"""Pickups: atomic claim, lifecycle, cancellation, admin resolution. All endpoints need login."""
import hashlib

import auth
import db
import views
from common import (ApiError, IDEMPOTENCY_RE, now_iso, opt_str, parse_item_type,
                    req_id, req_int, req_str, success)

TRANSITIONS = {
    "CLAIMED": {"PICKED_UP", "CANCELLED"},
    "PICKED_UP": {"DELIVERED", "ISSUE_REPORTED"},
}
VOLUNTEER_TARGETS = {"PICKED_UP", "DELIVERED", "CANCELLED", "ISSUE_REPORTED"}
ADMIN_RESOLUTIONS = {"DELIVERED", "RETURNED", "LOST"}
STAMP_FIELD = {
    "PICKED_UP": "pickedUpAt", "DELIVERED": "deliveredAt", "CANCELLED": "cancelledAt",
    "ISSUE_REPORTED": "issueReportedAt", "RETURNED": "resolvedAt", "LOST": "resolvedAt",
}


# ---- Reusable transaction operations -------------------------------------

def _stock_key(p):
    return {"pointId": p["pointId"], "itemType": p["itemType"]}


def _reserve_stock_op(p, now):
    return db.tx_update(
        db.COLLECTION_TABLE, _stock_key(p),
        "SET quantityAvailable = quantityAvailable - :q, updatedAt = :now",
        {":q": p["quantity"], ":now": now},
        condition="quantityAvailable >= :q")


def _reserve_request_op(p, now):
    return db.tx_update(
        db.REQUEST_TABLE, {"requestId": p["requestId"]},
        "SET quantityAllocated = quantityAllocated + :q, "
        "quantityOutstanding = quantityOutstanding - :q, updatedAt = :now",
        {":q": p["quantity"], ":now": now, ":type": p["itemType"], ":active": "ACTIVE"},
        condition="itemType = :type AND #s = :active AND quantityOutstanding >= :q",
        names={"#s": "status"})


def _restore_stock_op(p, now):
    return db.tx_update(
        db.COLLECTION_TABLE, _stock_key(p),
        "SET quantityAvailable = quantityAvailable + :q, updatedAt = :now",
        {":q": p["quantity"], ":now": now},
        condition="attribute_exists(pointId)")


def _restore_request_op(p, now):
    return db.tx_update(
        db.REQUEST_TABLE, {"requestId": p["requestId"]},
        "SET quantityAllocated = quantityAllocated - :q, "
        "quantityOutstanding = quantityOutstanding + :q, updatedAt = :now",
        {":q": p["quantity"], ":now": now},
        condition="quantityAllocated >= :q")


def _deliver_request_op(p, now):
    return db.tx_update(
        db.REQUEST_TABLE, {"requestId": p["requestId"]},
        "SET quantityDelivered = quantityDelivered + :q, updatedAt = :now",
        {":q": p["quantity"], ":now": now},
        condition="attribute_exists(requestId)")


def _pickup_status_op(p, to_status, now, note, actor):
    entry = {"status": to_status, "at": now}
    if note:
        entry["note"] = note
    if actor:
        entry["by"] = actor
    return db.tx_update(
        db.PICKUP_TABLE, {"pickupId": p["pickupId"]},
        f"SET #s = :to, updatedAt = :now, {STAMP_FIELD[to_status]} = :now, "
        "#h = list_append(#h, :entry)",
        {":to": to_status, ":from": p["status"], ":now": now, ":entry": [entry]},
        condition="#s = :from",
        names={"#s": "status", "#h": "history"})


# ---- Visibility -------------------------------------------------------------

def _can_view(pickup, user):
    return user.is_admin or user.id in (
        pickup.get("volunteerId"), pickup.get("pointOwnerId"), pickup.get("requestOwnerId"))


def _load(pickup_id):
    item = db.get_item(db.PICKUP_TABLE, {"pickupId": pickup_id})
    if not item:
        raise ApiError(404, "PICKUP_NOT_FOUND", "Pickup not found.")
    return item


def _load_visible(pickup_id, user):
    item = _load(pickup_id)
    if not _can_view(item, user):  # same answer as "missing": do not reveal existence
        raise ApiError(404, "PICKUP_NOT_FOUND", "Pickup not found.")
    return item


# ---- Claim ----------------------------------------------------------------

def claim(req):
    user = auth.require_user(req)
    body = req.json()
    point_id = req_id(body, "pointId")
    request_id = req_id(body, "requestId")
    itype = parse_item_type(body.get("itemType"))
    qty = req_int(body, "quantity")

    key = req.headers.get("idempotency-key") or body.get("idempotencyKey")
    if not isinstance(key, str) or not IDEMPOTENCY_RE.match(key):
        raise ApiError(400, "IDEMPOTENCY_KEY_REQUIRED",
                       "Send an 'Idempotency-Key' header (8-64 chars: letters, digits, - or _).")

    # Owners never change, so reading them before the transaction is safe.
    profile = db.get_item(db.COLLECTION_TABLE, {"pointId": point_id, "itemType": "#PROFILE"})
    if not profile:
        raise ApiError(404, "POINT_NOT_FOUND", "Collection point not found.")
    shelter = db.get_item(db.REQUEST_TABLE, {"requestId": request_id})
    if not shelter:
        raise ApiError(404, "REQUEST_NOT_FOUND", "Shelter request not found.")

    now = now_iso()
    pickup_id = "pu_" + hashlib.sha256(f"{user.id}\n{key}".encode()).hexdigest()[:32]
    pickup = {
        "pickupId": pickup_id, "pointId": point_id, "requestId": request_id,
        "itemType": itype, "quantity": qty,
        "volunteerId": user.id, "volunteerName": user.name,
        "pointOwnerId": profile.get("ownerId", "unknown"),
        "requestOwnerId": shelter.get("ownerId", "unknown"),
        "status": "CLAIMED", "createdAt": now, "updatedAt": now,
        "history": [{"status": "CLAIMED", "at": now}],
    }

    # ONE atomic transaction: all three succeed or none are applied.
    ops = [
        _reserve_stock_op(pickup, now),
        _reserve_request_op(pickup, now),
        db.tx_put(db.PICKUP_TABLE, pickup, "attribute_not_exists(pickupId)"),
    ]
    try:
        db.transact(ops)
    except db.TransactionFailed as exc:
        return _explain_claim_failure(exc.reasons, pickup, user)
    return success(views.pickup_view(pickup, user), 201)


def _explain_claim_failure(reasons, pickup, user):
    stock, request, put = reasons

    if put["code"] == "ConditionalCheckFailed":  # same pickupId already exists: a retry
        existing = db.get_item(db.PICKUP_TABLE, {"pickupId": pickup["pickupId"]})
        same = existing and all(existing.get(k) == pickup[k] for k in
                                ("pointId", "requestId", "itemType", "quantity", "volunteerId"))
        if same:
            return success(views.pickup_view(existing, user), 200, idempotentReplay=True)
        raise ApiError(422, "IDEMPOTENCY_KEY_REUSED",
                       "This Idempotency-Key was already used with different claim details.")

    problems = []
    if stock["code"] == "ConditionalCheckFailed":
        if stock["item"] is None:
            problems.append({"status": 404, "code": "STOCK_NOT_FOUND",
                             "message": "This collection point does not stock this item."})
        else:
            available = stock["item"]["quantityAvailable"]
            problems.append({"status": 409, "code": "INSUFFICIENT_STOCK",
                             "message": f"Only {available} available at this collection point.",
                             "available": available})
    if request["code"] == "ConditionalCheckFailed":
        item = request["item"]
        if item is None:
            problems.append({"status": 404, "code": "REQUEST_NOT_FOUND",
                             "message": "Shelter request not found."})
        elif item["itemType"] != pickup["itemType"]:
            problems.append({"status": 409, "code": "ITEM_TYPE_MISMATCH",
                             "message": f"This shelter request is for '{item['itemType']}'."})
        elif item["status"] != "ACTIVE":
            problems.append({"status": 409, "code": "REQUEST_CLOSED",
                             "message": "This shelter request is closed."})
        else:
            outstanding = item["quantityOutstanding"]
            problems.append({"status": 409, "code": "REQUEST_QUANTITY_EXCEEDED",
                             "message": f"The shelter still needs only {outstanding}.",
                             "outstanding": outstanding})
    if problems:
        first = problems[0]
        raise ApiError(first["status"], first["code"], first["message"],
                       [{k: v for k, v in p.items() if k != "status"} for p in problems])

    raise ApiError(409, "CLAIM_CONFLICT",
                   "Another update hit the same stock at the same moment. "
                   "Please retry with the same Idempotency-Key.")


# ---- Read -------------------------------------------------------------------

def list_pickups(req):
    user = auth.require_user(req)
    items = [p for p in db.scan_all(db.PICKUP_TABLE) if _can_view(p, user)]
    for field in ("status", "pointId", "requestId"):
        value = req.query.get(field)
        if value:
            value = value.upper() if field == "status" else value
            items = [i for i in items if i.get(field) == value]
    items.sort(key=lambda i: i["createdAt"], reverse=True)
    return success([views.pickup_view(i, user) for i in items], count=len(items))


def get_pickup(req):
    user = auth.require_user(req)
    return success(views.pickup_view(_load_visible(req.params["pickupId"], user), user))


# ---- Status changes -----------------------------------------------------------

def _apply(pickup, to_status, note, user):
    now = now_iso()
    ops = [_pickup_status_op(pickup, to_status, now, note, user.id)]
    if to_status == "DELIVERED":
        ops.append(_deliver_request_op(pickup, now))
    elif to_status in ("CANCELLED", "RETURNED"):
        ops += [_restore_stock_op(pickup, now), _restore_request_op(pickup, now)]
    elif to_status == "LOST":
        ops.append(_restore_request_op(pickup, now))
    try:
        db.transact(ops)
    except db.TransactionFailed as exc:
        r = exc.reasons
        if r[0]["code"] == "ConditionalCheckFailed":
            raise ApiError(409, "STATE_CHANGED",
                           "This pickup was updated by someone else. Refresh and try again.")
        if any(x["code"] == "ConditionalCheckFailed" for x in r):
            raise ApiError(409, "DATA_INCONSISTENT",
                           "Related stock or request records are missing or inconsistent.")
        raise ApiError(409, "CONFLICT", "Concurrent update in progress. Please retry.")
    return success(views.pickup_view(_load(pickup["pickupId"]), user))


def update_status(req):
    user = auth.require_user(req)
    pickup = _load_visible(req.params["pickupId"], user)
    if pickup["volunteerId"] != user.id and not user.is_admin:
        raise ApiError(403, "FORBIDDEN", "Only the assigned volunteer or an administrator can change this pickup.")

    body = req.json()
    target = req_str(body, "status", 20).upper()
    note = opt_str(body, "note", 300)
    if target not in VOLUNTEER_TARGETS:
        raise ApiError(400, "VALIDATION_ERROR",
                       "'status' must be one of: " + ", ".join(sorted(VOLUNTEER_TARGETS)) + ".")

    current = pickup["status"]
    if target == "CANCELLED" and current == "PICKED_UP":
        raise ApiError(409, "CANCELLATION_NOT_ALLOWED",
                       "Supplies were already collected. Report an issue (status ISSUE_REPORTED) "
                       "and an administrator will resolve it.")
    if target not in TRANSITIONS.get(current, set()):
        raise ApiError(409, "INVALID_TRANSITION", f"Cannot change a {current} pickup to {target}.")
    return _apply(pickup, target, note, user)


def admin_resolve(req):
    """Exceptional resolution of a collected pickup. Administrators only."""
    user = auth.require_role(req, auth.ADMIN)
    pickup = _load(req.params["pickupId"])
    body = req.json()
    resolution = req_str(body, "resolution", 20).upper()
    note = opt_str(body, "note", 300)
    if resolution not in ADMIN_RESOLUTIONS:
        raise ApiError(400, "VALIDATION_ERROR",
                       "'resolution' must be one of: " + ", ".join(sorted(ADMIN_RESOLUTIONS)) + ".")
    if pickup["status"] not in ("PICKED_UP", "ISSUE_REPORTED"):
        raise ApiError(409, "INVALID_TRANSITION",
                       f"Only PICKED_UP or ISSUE_REPORTED pickups can be resolved (current: {pickup['status']}).")
    return _apply(pickup, resolution, note, user)