"""DynamoDB access and transaction helpers."""
import os
import random
import time

import boto3
from boto3.dynamodb.types import TypeDeserializer, TypeSerializer
from botocore.exceptions import ClientError

COLLECTION_TABLE = os.environ["COLLECTION_TABLE"]
REQUEST_TABLE = os.environ["REQUEST_TABLE"]
PICKUP_TABLE = os.environ["PICKUP_TABLE"]

_resource = boto3.resource("dynamodb")
_client = boto3.client("dynamodb")
_ser = TypeSerializer()
_de = TypeDeserializer()


def table(name):
    return _resource.Table(name)


def serialize(data):
    return {k: _ser.serialize(v) for k, v in data.items()}


def deserialize(data):
    return {k: _de.deserialize(v) for k, v in data.items()}


def get_item(table_name, key):
    return table(table_name).get_item(Key=key, ConsistentRead=True).get("Item")


def scan_all(table_name, **kwargs):
    tbl = table(table_name)
    items = []
    while True:
        resp = tbl.scan(**kwargs)
        items.extend(resp.get("Items", []))
        last = resp.get("LastEvaluatedKey")
        if not last:
            return items
        kwargs["ExclusiveStartKey"] = last


# ---- Transaction operation builders -------------------------------------

def tx_update(table_name, key, expression, values, condition=None, names=None):
    op = {
        "TableName": table_name,
        "Key": serialize(key),
        "UpdateExpression": expression,
        "ExpressionAttributeValues": serialize(values),
        "ReturnValuesOnConditionCheckFailure": "ALL_OLD",
    }
    if condition:
        op["ConditionExpression"] = condition
    if names:
        op["ExpressionAttributeNames"] = names
    return {"Update": op}


def tx_put(table_name, item, condition=None):
    op = {
        "TableName": table_name,
        "Item": serialize(item),
        "ReturnValuesOnConditionCheckFailure": "ALL_OLD",
    }
    if condition:
        op["ConditionExpression"] = condition
    return {"Put": op}


def tx_check(table_name, key, condition, values=None, names=None):
    op = {
        "TableName": table_name,
        "Key": serialize(key),
        "ConditionExpression": condition,
        "ReturnValuesOnConditionCheckFailure": "ALL_OLD",
    }
    if values:
        op["ExpressionAttributeValues"] = serialize(values)
    if names:
        op["ExpressionAttributeNames"] = names
    return {"ConditionCheck": op}


# ---- Transaction runner -------------------------------------------------

class TransactionFailed(Exception):
    """reasons[i] = {"code", "message", "item"} for the i-th operation."""

    def __init__(self, reasons):
        super().__init__("Transaction cancelled")
        self.reasons = reasons


def _parse_reasons(err):
    reasons = []
    for r in err.response.get("CancellationReasons", []):
        item = r.get("Item")
        reasons.append({
            "code": r.get("Code", "None"),
            "message": r.get("Message"),
            "item": deserialize(item) if item else None,
        })
    return reasons


def transact(items, max_attempts=4):
    """Run an all-or-nothing transaction. Retries only on pure TransactionConflict."""
    for attempt in range(max_attempts):
        try:
            _client.transact_write_items(TransactItems=items)
            return
        except ClientError as err:
            code = err.response["Error"]["Code"]
            if code != "TransactionCanceledException":
                raise
            reasons = _parse_reasons(err)
            codes = {r["code"] for r in reasons}
            conflict_only = "TransactionConflict" in codes and "ConditionalCheckFailed" not in codes
            if conflict_only and attempt < max_attempts - 1:
                time.sleep(random.uniform(0.05, 0.15) * (attempt + 1))
                continue
            raise TransactionFailed(reasons)