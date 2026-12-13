#include <stdio.h>
#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include "esp_system.h"
#include "nvs_flash.h"
#include "esp_event.h"
#include "esp_netif.h"
#include "protocol_examples_common.h"
#include "esp_log.h"
#include "esp_netif_sntp.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"

int aws_iot_demo_main( int argc, char ** argv );

static const char *TAG = "ESP32_C6_DEMO";

void app_main( void )
{
    ESP_LOGI(TAG, "[APP] Startup..");
    ESP_LOGI(TAG, "[APP] Free memory: %"PRIu32" bytes", esp_get_free_heap_size());
    ESP_LOGI(TAG, "[APP] IDF version: %s", esp_get_idf_version());

    esp_log_level_set("*", ESP_LOG_INFO);

    /* Initialize NVS partition */
    esp_err_t ret = nvs_flash_init();
    if (ret == ESP_ERR_NVS_NO_FREE_PAGES || ret == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        /* NVS partition was truncated and needs to be erased */
        ESP_ERROR_CHECK(nvs_flash_erase());

        /* Retry nvs_flash_init */
        ESP_ERROR_CHECK(nvs_flash_init());
    }

    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());

    /* This helper function configures Wi-Fi (SSID/password set via
     * CONFIG_EXAMPLE_WIFI_SSID / CONFIG_EXAMPLE_WIFI_PASSWORD in
     * sdkconfig.defaults) and blocks until an IP address is obtained. */
    ESP_ERROR_CHECK(example_connect());

    /* Disable WiFi modem-sleep power save (the ESP-IDF default). This board
     * is USB-powered, not battery, so there's no benefit to the power
     * savings - and with modem sleep on, the radio only listens once per
     * DTIM beacon interval instead of continuously, which compounds the
     * reconnection flakiness already seen under weak signal conditions. */
    ESP_ERROR_CHECK(esp_wifi_set_ps(WIFI_PS_NONE));

    /* Sync wall-clock time over SNTP so telemetry's "ts" field is a real
     * epoch timestamp, not a value relative to an arbitrary boot-time zero.
     * Non-fatal if it times out - telemetry would just carry a near-zero
     * timestamp instead of blocking startup indefinitely. */
    ESP_LOGI(TAG, "Syncing time via SNTP...");
    esp_sntp_config_t sntp_config = ESP_NETIF_SNTP_DEFAULT_CONFIG("pool.ntp.org");
    ESP_ERROR_CHECK(esp_netif_sntp_init(&sntp_config));
    if (esp_netif_sntp_sync_wait(pdMS_TO_TICKS(10000)) != ESP_OK) {
        ESP_LOGW(TAG, "SNTP sync timed out; telemetry timestamps will be inaccurate.");
    }

    aws_iot_demo_main(0, NULL);
}
