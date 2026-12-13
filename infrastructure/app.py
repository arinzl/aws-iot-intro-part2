#!/usr/bin/env python3
import os

import aws_cdk as cdk

from backend.stacks.backend_stack import BackendStack
from backend.stacks.frontend_stack import FrontendStack
from config import AWS_REGION

app = cdk.App()

env = cdk.Environment(
    account=os.environ.get("CDK_DEFAULT_ACCOUNT"),
    region=os.environ.get("CDK_DEFAULT_REGION", AWS_REGION),
)

BackendStack(app, "Esp32DashboardBackend", env=env)
FrontendStack(app, "Esp32DashboardFrontend", env=env)

app.synth()
