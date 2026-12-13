import os
import time

import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb")
table = dynamodb.Table(os.environ["TABLE_NAME"])
RETENTION_SECONDS = int(os.environ["RETENTION_SECONDS"])

THING_NAME = os.environ["THING_NAME"]
DEFAULT_LIMIT = 20


def handler(event, context):
    field_name = event.get("info", {}).get("fieldName")

    if field_name == "logLedCommand":
        return log_command(event)
    if field_name == "getLedHistory":
        return get_history(event)

    raise ValueError(f"Unsupported field: {field_name}")


def log_command(event):
    command = event["arguments"]["command"]
    ts = int(time.time())

    item = {
        "thing_name": THING_NAME,
        "ts": ts,
        "command": command,
        "expiresAt": ts + RETENTION_SECONDS,
    }
    table.put_item(Item=item)

    return {"thing_name": THING_NAME, "command": command, "ts": ts}


def get_history(event):
    limit = event.get("arguments", {}).get("limit") or DEFAULT_LIMIT

    response = table.query(
        KeyConditionExpression=Key("thing_name").eq(THING_NAME),
        ScanIndexForward=False,
        Limit=limit,
    )

    return [
        {
            "thing_name": item["thing_name"],
            "command": item["command"],
            "ts": int(item["ts"]),
        }
        for item in response.get("Items", [])
    ]
