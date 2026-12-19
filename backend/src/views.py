"""Response schemas. Every API response is built from these allow-lists, so a new
DynamoDB attribute stays hidden until it is added here on purpose."""

POINT_PUBLIC = ("pointId", "name", "area", "createdAt", "updatedAt")
POINT_PRIVATE = ("address", "contactName", "contactPhone")
INVENTORY_PUBLIC = ("itemType", "quantityAvailable", "updatedAt")

REQUEST_PUBLIC = ("requestId", "shelterName", "area", "itemType", "quantityNeeded",
                  "quantityAllocated", "quantityDelivered", "quantityOutstanding",
                  "urgency", "status", "createdAt", "updatedAt")
REQUEST_PRIVATE = ("address", "contactName", "contactPhone", "notes")

PICKUP_BASE = ("pickupId", "pointId", "requestId", "itemType", "quantity", "status",
               "volunteerName", "createdAt", "updatedAt", "pickedUpAt", "deliveredAt",
               "cancelledAt", "issueReportedAt", "resolvedAt")


def _pick(item, fields):
    return {k: item[k] for k in fields if k in item}


# ---- Collection points ----------------------------------------------------

def public_point(profile, inventory):
    out = _pick(profile, POINT_PUBLIC)
    out.setdefault("area", None)
    rows = sorted((_pick(i, INVENTORY_PUBLIC) for i in inventory), key=lambda i: i["itemType"])
    out["inventory"] = rows
    out["totalAvailable"] = sum(i["quantityAvailable"] for i in rows)
    return out


def private_point(profile, inventory, is_owner):
    out = public_point(profile, inventory)
    out.update(_pick(profile, POINT_PRIVATE))
    out["isOwner"] = is_owner
    return out


# ---- Shelter requests -----------------------------------------------------

def fulfillment(item):
    needed, allocated, delivered = item["quantityNeeded"], item["quantityAllocated"], item["quantityDelivered"]
    if delivered >= needed:
        return "FULFILLED"
    if allocated >= needed:
        return "FULLY_ALLOCATED"
    if allocated > 0:
        return "PARTIALLY_ALLOCATED"
    return "OPEN"


def public_request(item):
    out = _pick(item, REQUEST_PUBLIC)
    out.setdefault("area", None)
    out["fulfillment"] = fulfillment(item)
    return out


def private_request(item, is_owner):
    out = public_request(item)
    out.update(_pick(item, REQUEST_PRIVATE))
    out["isOwner"] = is_owner
    return out


# ---- Pickups (always authenticated) -----------------------------------------

def pickup_view(pickup, viewer):
    out = _pick(pickup, PICKUP_BASE)
    is_volunteer = pickup.get("volunteerId") == viewer.id
    if viewer.is_admin or is_volunteer:
        out["history"] = pickup.get("history", [])
    else:  # point/request owners see the timeline, but not notes or actor IDs
        out["history"] = [{"status": h["status"], "at": h["at"]} for h in pickup.get("history", [])]
    if viewer.is_admin:
        out["volunteerId"] = pickup.get("volunteerId")
    out["isMine"] = is_volunteer
    return out