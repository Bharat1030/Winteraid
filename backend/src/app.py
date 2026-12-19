"""WinterAid Lambda entry point: routes API Gateway HTTP API events to handlers."""
import re

import auth
import collection_points as cp
import opportunities
import pickups as pk
import shelter_requests as sr
import stats
from common import (ApiError, DEFAULT_ITEM_TYPES, Request, failure, logger,
                    now_iso, success)


def health(req):
    return success({"application": "WinterAid", "status": "healthy",
                    "message": "WinterAid backend is running!", "timestamp": now_iso()})


def item_types(req):
    return success(DEFAULT_ITEM_TYPES, note="Suggestions only; any valid slug is accepted.")


def me(req):
    user = auth.require_user(req)
    return success({"userId": user.id, "name": user.name, "roles": sorted(user.roles)})


def _route(method, pattern, handler):
    regex = re.compile("^" + re.sub(r"\{(\w+)\}", r"(?P<\1>[A-Za-z0-9_-]{1,64})", pattern) + "$")
    return method, regex, handler


ROUTES = [
    # Public (API Gateway has no authorizer on these; handlers return public fields only)
    _route("GET", "/health", health),
    _route("GET", "/item-types", item_types),
    _route("GET", "/stats", stats.get_stats),
    _route("GET", "/opportunities", opportunities.list_opportunities),
    _route("GET", "/collection-points", cp.list_points),
    _route("GET", "/collection-points/{pointId}", cp.get_point),
    _route("GET", "/shelter-requests", sr.list_requests),
    _route("GET", "/shelter-requests/{requestId}", sr.get_request),
    # Protected (Cognito JWT required; handlers also enforce roles and ownership)
    _route("GET", "/me", me),
    _route("GET", "/my/collection-points", cp.my_points),
    _route("GET", "/my/shelter-requests", sr.my_requests),
    _route("POST", "/collection-points", cp.create),
    _route("PUT", "/collection-points/{pointId}", cp.update_point),
    _route("PUT", "/collection-points/{pointId}/inventory", cp.adjust_inventory),
    _route("GET", "/collection-points/{pointId}/private", cp.private_point),
    _route("POST", "/shelter-requests", sr.create),
    _route("PUT", "/shelter-requests/{requestId}", sr.update),
    _route("GET", "/shelter-requests/{requestId}/private", sr.private_request),
    _route("POST", "/pickups/claim", pk.claim),
    _route("GET", "/pickups", pk.list_pickups),
    _route("GET", "/pickups/{pickupId}", pk.get_pickup),
    _route("PUT", "/pickups/{pickupId}/status", pk.update_status),
    _route("POST", "/admin/pickups/{pickupId}/resolve", pk.admin_resolve),
]


def lambda_handler(event, context):
    http = event.get("requestContext", {}).get("http", {})
    method = http.get("method", "").upper()
    path = event.get("rawPath", "/")
    if len(path) > 1:
        path = path.rstrip("/")
        
    if method == "OPTIONS":
        return {"statusCode": 204, "headers": {"Cache-Control": "no-store"}, "body": ""}
    
    try:
        handler, params, allowed = None, {}, []
        for route_method, regex, fn in ROUTES:
            match = regex.match(path)
            if not match:
                continue
            if route_method == method:
                handler, params = fn, match.groupdict()
                break
            allowed.append(route_method)
        if handler is None:
            if allowed:
                raise ApiError(405, "METHOD_NOT_ALLOWED", f"Allowed methods: {', '.join(allowed)}.")
            raise ApiError(404, "NOT_FOUND", "Endpoint not found.")
        response = handler(Request(event, params))
    except ApiError as err:
        response = failure(err)
    except Exception:
        logger.exception("Unhandled error")
        response = failure(ApiError(500, "INTERNAL_ERROR", "An unexpected error occurred."))

    # Log only method, path and status. Never request bodies, tokens or identity.
    logger.info("%s %s -> %s", method, path, response["statusCode"])
    return response