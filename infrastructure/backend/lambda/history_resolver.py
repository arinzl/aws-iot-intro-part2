import os
import time

import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb")
table = dynamodb.Table(os.environ["TABLE_NAME"])

THING_NAME = os.environ["THING_NAME"]

RANGE_SECONDS = {
    "1m": 60,
    "5m": 5 * 60,
    "15m": 15 * 60,
    "1h": 60 * 60,
    "24h": 24 * 60 * 60,
}


def handler(event, context):
    range_key = event.get("arguments", {}).get("range", "1m")
    window_seconds = RANGE_SECONDS.get(range_key, RANGE_SECONDS["1m"])

    now = int(time.time())
    start = now - window_seconds

    items = []
    exclusive_start_key = None
    while True:
        query_kwargs = {
            "KeyConditionExpression": Key("thing_name").eq(THING_NAME)
            & Key("ts").between(start, now),
        }
        if exclusive_start_key:
            query_kwargs["ExclusiveStartKey"] = exclusive_start_key

        response = table.query(**query_kwargs)
        items.extend(response.get("Items", []))

        exclusive_start_key = response.get("LastEvaluatedKey")
        if not exclusive_start_key:
            break

    return [
        {
            "device_id": item["device_id"],
            "temp_c": float(item["temp_c"]),
            "rssi": int(item["rssi"]),
            "free_heap": int(item["free_heap"]),
            "ts": int(item["ts"]),
        }
        for item in items
    ]
