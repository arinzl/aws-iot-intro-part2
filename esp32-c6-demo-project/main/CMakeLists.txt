idf_component_register(SRCS "esp32-c6-demo-project.c" "mqtt_demo_mutual_auth.c"
                    INCLUDE_DIRS "."
                    EMBED_TXTFILES "certs/root_cert_auth.crt" "certs/client.crt" "certs/client.key")
