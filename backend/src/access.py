"""Does this user hold an active pickup claim on a given record?"""
from boto3.dynamodb.conditions import Attr

import db

ACTIVE_STATUSES = ["CLAIMED", "PICKED_UP"]


def has_active_claim(user_id, point_id=None, request_id=None):
    field, value = ("pointId", point_id) if point_id else ("requestId", request_id)
    kwargs = {
        "FilterExpression": (Attr("volunteerId").eq(user_id) & Attr(field).eq(value)
                             & Attr("status").is_in(ACTIVE_STATUSES)),
        "ConsistentRead": True,
    }
    tbl = db.table(db.PICKUP_TABLE)
    while True:
        resp = tbl.scan(**kwargs)
        if resp.get("Items"):
            return True
        last = resp.get("LastEvaluatedKey")
        if not last:
            return False
        kwargs["ExclusiveStartKey"] = last