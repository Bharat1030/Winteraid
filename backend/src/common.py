"""Shared helpers: JSON responses, errors, request parsing, validation."""
import base64
import json
import logging
import os
import re
from datetime import datetime, timezone
from decimal import Decimal

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

MAX_QTY = 100000

# Suggestions for the UI only. Any valid slug is accepted by the API.
DEFAULT_ITEM_TYPES = [
    "blanket", "jacket", "sweater", "shawl", "socks",
    "gloves", "woolen-cap", "thermal-wear",
]

ITEM_TYPE_RE = re.compile(r"^[a-z][a-z0-9-]{1,29}$")
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
IDEMPOTENCY_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


class ApiError(Exception):
    def __init__(self, status, code, message, details=None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def _json_default(value):
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    raise TypeError(f"Cannot serialize {type(value)}")


def respond(status, payload):
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
        "body": json.dumps(payload, default=_json_default),
    }

def success(data, status=200, **extra):
    return respond(status, {"data": data, **extra})


def failure(err):
    body = {"code": err.code, "message": err.message}
    if err.details:
        body["details"] = err.details
    return respond(err.status, {"error": body})


class Request:
    def __init__(self, event, params):
        self.event = event
        self.params = params
        self.query = event.get("queryStringParameters") or {}
        self.headers = {k.lower(): v for k, v in (event.get("headers") or {}).items()}

    def json(self):
        raw = self.event.get("body")
        if not raw:
            raise ApiError(400, "INVALID_JSON", "Request body is required.")
        if self.event.get("isBase64Encoded"):
            raw = base64.b64decode(raw).decode("utf-8")
        try:
            data = json.loads(raw)
        except ValueError:
            raise ApiError(400, "INVALID_JSON", "Request body must be valid JSON.")
        if not isinstance(data, dict):
            raise ApiError(400, "INVALID_JSON", "Request body must be a JSON object.")
        return data


def _invalid(message):
    return ApiError(400, "VALIDATION_ERROR", message)


def req_str(data, field, max_len=200):
    value = data.get(field)
    if not isinstance(value, str) or not value.strip():
        raise _invalid(f"'{field}' is required and must be a non-empty string.")
    value = value.strip()
    if len(value) > max_len:
        raise _invalid(f"'{field}' must be at most {max_len} characters.")
    return value


def opt_str(data, field, max_len=200):
    if data.get(field) is None:
        return None
    return req_str(data, field, max_len)


def req_id(data, field):
    value = req_str(data, field, 64)
    if not ID_RE.match(value):
        raise _invalid(f"'{field}' has an invalid format.")
    return value


def req_int(data, field, minimum=1, maximum=MAX_QTY):
    value = data.get(field)
    if isinstance(value, bool) or not isinstance(value, int):
        raise _invalid(f"'{field}' must be a whole number.")
    if value < minimum or value > maximum:
        raise _invalid(f"'{field}' must be between {minimum} and {maximum}.")
    return value


def parse_item_type(value):
    if isinstance(value, str):
        value = value.strip().lower()
        if ITEM_TYPE_RE.match(value):
            return value
    raise _invalid(
        "'itemType' must be 2-30 characters: lowercase letters, digits or hyphens, "
        "starting with a letter (e.g. 'blanket', 'woolen-cap')."
    )
    
AREA_PLACEHOLDERS = {"n/a", "na", "none", "unknown", "null", "nil", "tbd", "xxx", "address"}
AREA_FORBIDDEN_CHARS = re.compile(r"[@<>{}\[\]\\|;=+*#$%^~`\"]")


def req_area(data, address=None):
    """A general locality for public display, e.g. 'Rishikesh, Uttarakhand'."""
    area = " ".join(req_str(data, "area", 100).split())
    lowered = area.lower()
    letters = sum(ch.isalpha() for ch in area)
    digits = sum(ch.isdigit() for ch in area)
    if (len(area) < 3 or letters < 3 or digits > 6
            or AREA_FORBIDDEN_CHARS.search(area)
            or lowered in AREA_PLACEHOLDERS
            or "http" in lowered or "www." in lowered
            or (address and lowered == address.strip().lower())):
        raise _invalid("'area' must be a general locality such as 'Rishikesh, Uttarakhand' "
                       "(no street address, phone number, email or link).")
    return area