import os

from aws_cdk import (
    CfnOutput,
    Duration,
    RemovalPolicy,
    Stack,
)
from aws_cdk import aws_appsync as appsync
from aws_cdk import aws_cognito as cognito
from aws_cdk import aws_dynamodb as dynamodb
from aws_cdk import aws_iam as iam
from aws_cdk import aws_iot as iot
from aws_cdk import aws_lambda as lambda_
from constructs import Construct

from config import IOT_ENDPOINT, THING_NAME

TELEMETRY_TOPIC = f"{THING_NAME}/telemetry"
LED_TOPIC = f"{THING_NAME}/led/set"
HISTORY_RETENTION_DAYS = 7


class BackendStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        region = self.region
        account = self.account

        # --- Cognito Identity Pool: unauthenticated access only ---
        identity_pool = cognito.CfnIdentityPool(
            self,
            "IdentityPool",
            allow_unauthenticated_identities=True,
        )

        unauth_role = iam.Role(
            self,
            "UnauthRole",
            assumed_by=iam.FederatedPrincipal(
                "cognito-identity.amazonaws.com",
                conditions={
                    "StringEquals": {
                        "cognito-identity.amazonaws.com:aud": identity_pool.ref
                    },
                    "ForAnyValue:StringLike": {
                        "cognito-identity.amazonaws.com:amr": "unauthenticated"
                    },
                },
                assume_role_action="sts:AssumeRoleWithWebIdentity",
            ),
        )

        cognito.CfnIdentityPoolRoleAttachment(
            self,
            "IdentityPoolRoleAttachment",
            identity_pool_id=identity_pool.ref,
            roles={"unauthenticated": unauth_role.role_arn},
        )

        # --- Scoped IoT policy: only this device's two topics ---
        unauth_role.add_to_policy(
            iam.PolicyStatement(
                actions=["iot:Connect"],
                resources=[f"arn:aws:iot:{region}:{account}:client/website-*"],
            )
        )
        unauth_role.add_to_policy(
            iam.PolicyStatement(
                actions=["iot:Subscribe"],
                resources=[
                    f"arn:aws:iot:{region}:{account}:topicfilter/{TELEMETRY_TOPIC}"
                ],
            )
        )
        unauth_role.add_to_policy(
            iam.PolicyStatement(
                actions=["iot:Receive"],
                resources=[f"arn:aws:iot:{region}:{account}:topic/{TELEMETRY_TOPIC}"],
            )
        )
        unauth_role.add_to_policy(
            iam.PolicyStatement(
                actions=["iot:Publish"],
                resources=[f"arn:aws:iot:{region}:{account}:topic/{LED_TOPIC}"],
            )
        )

        # --- DynamoDB: telemetry history, TTL-bounded ---
        # Partition key is "thing_name" (derived from the MQTT topic, below),
        # not "device_id" - the telemetry payload's device_id is the per-chip
        # MAC address, a different identifier than the thing/topic name this
        # single-device demo is wired to.
        table = dynamodb.Table(
            self,
            "TelemetryHistory",
            partition_key=dynamodb.Attribute(
                name="thing_name", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="ts", type=dynamodb.AttributeType.NUMBER
            ),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            time_to_live_attribute="expiresAt",
            removal_policy=RemovalPolicy.DESTROY,
        )

        # --- IoT Rule: telemetry -> DynamoDB, TTL computed inline ---
        iot_rule_role = iam.Role(
            self,
            "IotRuleRole",
            assumed_by=iam.ServicePrincipal("iot.amazonaws.com"),
        )
        table.grant(iot_rule_role, "dynamodb:PutItem")

        retention_seconds = HISTORY_RETENTION_DAYS * 24 * 60 * 60
        iot.CfnTopicRule(
            self,
            "TelemetryToDynamoDbRule",
            topic_rule_payload=iot.CfnTopicRule.TopicRulePayloadProperty(
                sql=(
                    "SELECT *, topic(1) AS thing_name, "
                    "(floor(timestamp() / 1000) + "
                    f"{retention_seconds}) AS expiresAt FROM '{TELEMETRY_TOPIC}'"
                ),
                aws_iot_sql_version="2016-03-23",
                actions=[
                    iot.CfnTopicRule.ActionProperty(
                        dynamo_d_bv2=iot.CfnTopicRule.DynamoDBv2ActionProperty(
                            put_item=iot.CfnTopicRule.PutItemInputProperty(
                                table_name=table.table_name
                            ),
                            role_arn=iot_rule_role.role_arn,
                        )
                    )
                ],
            ),
        )

        # --- Lambda: queries DynamoDB for a requested time range ---
        history_fn = lambda_.Function(
            self,
            "HistoryResolverFunction",
            runtime=lambda_.Runtime.PYTHON_3_12,
            handler="history_resolver.handler",
            code=lambda_.Code.from_asset(
                os.path.join(os.path.dirname(__file__), "..", "lambda")
            ),
            timeout=Duration.seconds(10),
            environment={"TABLE_NAME": table.table_name, "THING_NAME": THING_NAME},
        )
        table.grant_read_data(history_fn)

        # --- DynamoDB: LED toggle history, TTL-bounded (same retention) ---
        led_history_table = dynamodb.Table(
            self,
            "LedCommandHistory",
            partition_key=dynamodb.Attribute(
                name="thing_name", type=dynamodb.AttributeType.STRING
            ),
            sort_key=dynamodb.Attribute(
                name="ts", type=dynamodb.AttributeType.NUMBER
            ),
            billing_mode=dynamodb.BillingMode.PAY_PER_REQUEST,
            time_to_live_attribute="expiresAt",
            removal_policy=RemovalPolicy.DESTROY,
        )

        # --- Lambda: logs/reads LED toggle history (one function, two fields) ---
        led_history_fn = lambda_.Function(
            self,
            "LedHistoryResolverFunction",
            runtime=lambda_.Runtime.PYTHON_3_12,
            handler="led_history_resolver.handler",
            code=lambda_.Code.from_asset(
                os.path.join(os.path.dirname(__file__), "..", "lambda")
            ),
            timeout=Duration.seconds(10),
            environment={
                "TABLE_NAME": led_history_table.table_name,
                "RETENTION_SECONDS": str(retention_seconds),
                "THING_NAME": THING_NAME,
            },
        )
        led_history_table.grant_read_write_data(led_history_fn)

        # --- AppSync: GraphQL API in front of the Lambda, IAM-authorized ---
        api = appsync.GraphqlApi(
            self,
            "DashboardApi",
            name="Esp32DashboardApi",
            schema=appsync.SchemaFile.from_asset(
                os.path.join(os.path.dirname(__file__), "..", "schema.graphql")
            ),
            authorization_config=appsync.AuthorizationConfig(
                default_authorization=appsync.AuthorizationMode(
                    authorization_type=appsync.AuthorizationType.IAM
                )
            ),
        )

        data_source = api.add_lambda_data_source("HistoryDataSource", history_fn)
        data_source.create_resolver(
            "GetTelemetryHistoryResolver",
            type_name="Query",
            field_name="getTelemetryHistory",
            request_mapping_template=appsync.MappingTemplate.lambda_request(),
            response_mapping_template=appsync.MappingTemplate.lambda_result(),
        )

        api.grant_query(unauth_role, "getTelemetryHistory")

        led_history_data_source = api.add_lambda_data_source(
            "LedHistoryDataSource", led_history_fn
        )
        led_history_data_source.create_resolver(
            "GetLedHistoryResolver",
            type_name="Query",
            field_name="getLedHistory",
            request_mapping_template=appsync.MappingTemplate.lambda_request(),
            response_mapping_template=appsync.MappingTemplate.lambda_result(),
        )
        led_history_data_source.create_resolver(
            "LogLedCommandResolver",
            type_name="Mutation",
            field_name="logLedCommand",
            request_mapping_template=appsync.MappingTemplate.lambda_request(),
            response_mapping_template=appsync.MappingTemplate.lambda_result(),
        )

        api.grant_query(unauth_role, "getLedHistory")
        api.grant_mutation(unauth_role, "logLedCommand")

        # --- Outputs needed to configure the frontend site ---
        CfnOutput(self, "IdentityPoolId", value=identity_pool.ref)
        CfnOutput(self, "AppSyncApiUrl", value=api.graphql_url)
        CfnOutput(self, "AwsRegion", value=region)
        CfnOutput(self, "IotEndpoint", value=IOT_ENDPOINT)
        CfnOutput(self, "ThingName", value=THING_NAME)
