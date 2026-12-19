"""Identity and roles. API Gateway verifies the JWT; Lambda only reads its claims."""
import re

from common import ApiError

ADMIN = "admin"
MANAGER = "collection-manager"
SHELTER = "shelter-rep"
VOLUNTEER = "volunteer"  # implicit for every signed-in user
PRIVILEGED_GROUPS = {ADMIN, MANAGER, SHELTER}


class User:
    def __init__(self, user_id, name, groups):
        self.id = user_id
        self.name = name
        self.roles = (set(groups) & PRIVILEGED_GROUPS) | {VOLUNTEER}

    @property
    def is_admin(self):
        return ADMIN in self.roles


def _parse_groups(raw):
    # HTTP API delivers array claims as a string such as "[admin shelter-rep]".
    if raw is None:
        return []
    if isinstance(raw, list):
        return [str(g) for g in raw]
    text = str(raw).strip()
    if text.startswith("[") and text.endswith("]"):
        text = text[1:-1]
    return [g for g in re.split(r"[,\s]+", text) if g]


def current_user(req):
    authorizer = (req.event.get("requestContext") or {}).get("authorizer") or {}
    claims = (authorizer.get("jwt") or {}).get("claims") or {}
    user_id = claims.get("sub")
    if not user_id:
        return None
    name = str(claims.get("name") or "Volunteer").strip()[:100] or "Volunteer"
    return User(user_id, name, _parse_groups(claims.get("cognito:groups")))


def require_user(req):
    user = current_user(req)
    if user is None:
        raise ApiError(401, "UNAUTHENTICATED", "Sign in to perform this action.")
    return user


def require_role(req, *roles):
    """Admins pass every role check."""
    user = require_user(req)
    if not user.is_admin and not (user.roles & set(roles)):
        raise ApiError(403, "FORBIDDEN", "Your account does not have permission for this action.")
    return user