# Wojt's Umbrel app store

A personal [Umbrel community app store](https://github.com/getumbrel/umbrel-community-app-store).

To add it, open the Umbrel App Store, click ⋯ → Community App Stores, and paste
`https://github.com/wojt-janowski/umbrel-app-store`.

## Apps

- **Amp Orb Provider** (`wojt-amp-orb-provider`): runs [Amp self-hosted orbs](https://ampcode.com/docs/orbs/self-hosted)
  in the app's own Docker-in-Docker daemon. All orbs together are capped at 3 CPUs and 5 GB, and by default they
  can reach only the internet, not your home network or the Umbrel. Developed on the `amp-orb-provider` branch of
  [wojt-janowski/umbrel-apps](https://github.com/wojt-janowski/umbrel-apps/tree/amp-orb-provider).
- **TeslaMate** (`wojt-teslamate`): logs a Tesla's drives and charging into its own Postgres database, with
  Grafana dashboards on port 3036. It needs the Mosquitto app and publishes to it, with Home Assistant MQTT
  discovery turned on.
