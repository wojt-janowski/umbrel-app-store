export APP_WOJT_TESLAMATE_ENCRYPTION_KEY="$(derive_entropy "env-${app_entropy_identifier}-ENCRYPTION_KEY")"
export APP_WOJT_TESLAMATE_DB_PASSWORD="$(derive_entropy "env-${app_entropy_identifier}-DB_PASSWORD")"
# The Mosquitto app's password, as Zigbee2MQTT derives it
export APP_WOJT_TESLAMATE_MQTT_PASSWORD="$(derive_entropy "app-mosquitto-seed-APP_PASSWORD")"
