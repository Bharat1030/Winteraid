
import json
from datetime import datetime, timezone


def lambda_handler(event, context):

    method = event.get(
        "requestContext", {}
    ).get("http", {}).get("method", "")

    path = event.get("rawPath", "")

    if method == "GET" and path == "/health":

        return {
            "statusCode": 200,
            "headers": {
                "Content-Type": "application/json"
            },
            "body": json.dumps({
                "application": "WinterAid",
                "status": "healthy",
                "message": "WinterAid backend is running!",
                "timestamp": datetime.now(
                    timezone.utc
                ).isoformat()
            })
        }

    return {
        "statusCode": 404,
        "headers": {
            "Content-Type": "application/json"
        },
        "body": json.dumps({
            "error": "Endpoint not found"
        })
    }
