#!/usr/bin/env bash
# Builds the frontend site, generates its config from the CDK stack outputs,
# and manually deploys it to the Amplify Hosting app (no git repo/CI needed).
#
# Prerequisites: both CDK stacks already deployed (`cdk deploy --all`), and
# `npm install` already run inside infrastructure/frontend.
set -euo pipefail

cd "$(dirname "$0")"

REGION=$(python3 -c "import config; print(config.AWS_REGION)")

echo "Reading stack outputs..."
BACKEND_OUTPUTS=$(aws cloudformation describe-stacks \
  --stack-name Esp32DashboardBackend \
  --region "$REGION" \
  --query "Stacks[0].Outputs" --output json)

FRONTEND_OUTPUTS=$(aws cloudformation describe-stacks \
  --stack-name Esp32DashboardFrontend \
  --region "$REGION" \
  --query "Stacks[0].Outputs" --output json)

get_output() {
  echo "$1" | python3 -c "import json,sys; print(next(o['OutputValue'] for o in json.load(sys.stdin) if o['OutputKey']=='$2'))"
}

IDENTITY_POOL_ID=$(get_output "$BACKEND_OUTPUTS" "IdentityPoolId")
APPSYNC_API_URL=$(get_output "$BACKEND_OUTPUTS" "AppSyncApiUrl")
AWS_REGION_OUT=$(get_output "$BACKEND_OUTPUTS" "AwsRegion")
IOT_ENDPOINT=$(get_output "$BACKEND_OUTPUTS" "IotEndpoint")
THING_NAME=$(get_output "$BACKEND_OUTPUTS" "ThingName")
APP_ID=$(get_output "$FRONTEND_OUTPUTS" "AmplifyAppId")
BRANCH_NAME=$(get_output "$FRONTEND_OUTPUTS" "AmplifyBranchName")
APP_URL=$(get_output "$FRONTEND_OUTPUTS" "AmplifyAppUrl")

echo "Generating frontend/config.js..."
sed \
  -e "s#__AWS_REGION__#${AWS_REGION_OUT}#g" \
  -e "s#__IDENTITY_POOL_ID__#${IDENTITY_POOL_ID}#g" \
  -e "s#__APPSYNC_API_URL__#${APPSYNC_API_URL}#g" \
  -e "s#__IOT_ENDPOINT__#${IOT_ENDPOINT}#g" \
  -e "s#__THING_NAME__#${THING_NAME}#g" \
  frontend/config.template.js > frontend/config.js

echo "Building frontend bundle..."
(cd frontend && npm run build)

echo "Packaging deployment..."
DEPLOY_DIR=$(mktemp -d)
cp frontend/index.html frontend/styles.css frontend/config.js "$DEPLOY_DIR/"
mkdir -p "$DEPLOY_DIR/dist"
cp frontend/dist/bundle.js "$DEPLOY_DIR/dist/"

ZIP_DIR=$(mktemp -d)
ZIP_PATH="$ZIP_DIR/site.zip"
(cd "$DEPLOY_DIR" && zip -qr "$ZIP_PATH" .)
rm -rf "$DEPLOY_DIR"

echo "Creating Amplify deployment..."
DEPLOYMENT=$(aws amplify create-deployment \
  --app-id "$APP_ID" \
  --branch-name "$BRANCH_NAME" \
  --region "$REGION" \
  --output json)

JOB_ID=$(echo "$DEPLOYMENT" | python3 -c "import json,sys; print(json.load(sys.stdin)['jobId'])")
UPLOAD_URL=$(echo "$DEPLOYMENT" | python3 -c "import json,sys; print(json.load(sys.stdin)['zipUploadUrl'])")

echo "Uploading site bundle..."
curl -s -T "$ZIP_PATH" "$UPLOAD_URL"
rm -rf "$ZIP_DIR"

echo "Starting deployment (job $JOB_ID)..."
aws amplify start-deployment \
  --app-id "$APP_ID" \
  --branch-name "$BRANCH_NAME" \
  --job-id "$JOB_ID" \
  --region "$REGION" > /dev/null

echo "Waiting for deployment to finish..."
for _ in $(seq 1 60); do
  STATUS=$(aws amplify get-job \
    --app-id "$APP_ID" \
    --branch-name "$BRANCH_NAME" \
    --job-id "$JOB_ID" \
    --region "$REGION" \
    --query "job.summary.status" --output text)
  echo "  status: $STATUS"
  if [[ "$STATUS" == "SUCCEED" ]]; then
    echo "Deployed: $APP_URL"
    exit 0
  fi
  if [[ "$STATUS" == "FAILED" || "$STATUS" == "CANCELLED" ]]; then
    echo "Deployment failed - check the Amplify console for logs."
    exit 1
  fi
  sleep 5
done

echo "Timed out waiting for deployment status."
exit 1
