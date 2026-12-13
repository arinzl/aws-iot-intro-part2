from aws_cdk import CfnOutput, Stack
from aws_cdk import aws_amplify as amplify
from constructs import Construct


class FrontendStack(Stack):
    """Creates the Amplify Hosting App + a manually-deployed branch.

    No git repository is connected - site content is uploaded after `cdk
    deploy` via the AWS CLI (see infrastructure/deploy_frontend.sh), using
    the Amplify "manual deployment" flow (create-deployment / upload /
    start-deployment).
    """

    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        app = amplify.CfnApp(
            self,
            "DashboardApp",
            name="esp32-c6-dashboard",
        )

        branch = amplify.CfnBranch(
            self,
            "ProductionBranch",
            app_id=app.attr_app_id,
            branch_name="production",
            stage="PRODUCTION",
            enable_auto_build=False,
        )

        CfnOutput(self, "AmplifyAppId", value=app.attr_app_id)
        CfnOutput(self, "AmplifyBranchName", value=branch.branch_name)
        CfnOutput(
            self,
            "AmplifyAppUrl",
            value=f"https://{branch.branch_name}.{app.attr_default_domain}",
        )
