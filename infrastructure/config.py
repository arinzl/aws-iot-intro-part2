"""Shared, account/device-specific configuration for the CDK app, the
Lambda resolvers, and deploy_frontend.sh.

Edit the three values below for your own AWS account and device, then
redeploy with `cdk deploy --all` (and re-run deploy_frontend.sh so the
frontend config picks up any change).
"""

# AWS region to deploy into. 
AWS_REGION = "ap-southeast-2"

# The AWS IoT "Thing" name configured on the device - must match
# CLIENT_IDENTIFIER in the firmware's mqtt_demo_mutual_auth.c. Determines
# the MQTT topics this stack subscribes/publishes to:
# "<THING_NAME>/telemetry" and "<THING_NAME>/led/set".
THING_NAME = "esp32_demo_thing"

# Your account's AWS IoT Core data-plane endpoint (ATS), used by the
# frontend's MQTT-over-WebSockets client. This is account- and
# region-specific - obtain it with:
#
#   aws iot describe-endpoint --endpoint-type iot:Data-ATS --region ap-southeast-2
#
# (swap in your own AWS_REGION above if different). Copy the
# "endpointAddress" value from the output below.
IOT_ENDPOINT = "XXXXXXX-ats.iot.ap-southeast-2.amazonaws.com"
