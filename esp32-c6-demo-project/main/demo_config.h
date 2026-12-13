#ifndef DEMO_CONFIG_H_
#define DEMO_CONFIG_H_

#include "logging_levels.h"
#ifndef LIBRARY_LOG_NAME
    #define LIBRARY_LOG_NAME     "MQTT_DEMO"
#endif
#ifndef LIBRARY_LOG_LEVEL
    #define LIBRARY_LOG_LEVEL    LOG_INFO
#endif
#include "logging_stack.h"

#ifndef AWS_IOT_ENDPOINT
    #define AWS_IOT_ENDPOINT    CONFIG_AWS_IOT_ENDPOINT
#endif
#ifndef AWS_MQTT_PORT
    #define AWS_MQTT_PORT    ( CONFIG_AWS_IOT_MQTT_PORT )
#endif
#ifndef CLIENT_IDENTIFIER
    #define CLIENT_IDENTIFIER    CONFIG_AWS_IOT_MQTT_CLIENT_IDENTIFIER
#endif
#define NETWORK_BUFFER_SIZE       ( CONFIG_AWS_IOT_MQTT_NETWORK_BUFFER_SIZE )
#define OS_NAME                   "FreeRTOS"
#define OS_VERSION                tskKERNEL_VERSION_NUMBER
#define HARDWARE_PLATFORM_NAME    "ESP32C6"

#include "core_mqtt.h"
#define MQTT_LIB    "core-mqtt@" MQTT_LIBRARY_VERSION

#endif /* ifndef DEMO_CONFIG_H_ */
