#!/bin/sh
set -eu

# Remove a stale pidfile so dockerd starts after an unclean shutdown.
rm -f /data/docker.pid

# Use the same nftables backend as umbrelOS.
for command in iptables iptables-restore iptables-restore-translate iptables-save iptables-translate
do
    ln -sf /sbin/xtables-nft-multi /sbin/$command
done

bridge="${DOCKER_ENSURE_BRIDGE%%:*}"
ip_range="${DOCKER_ENSURE_BRIDGE#*:}"

if ! ip link show "${bridge}" >/dev/null 2>&1
then
    ip link add "${bridge}" type bridge
    ip addr add "${ip_range}" dev "${bridge}"
    ip link set "${bridge}" up
fi

# dockerd runs with --iptables=false so it never rewrites the host Docker
# chains Umbrel's apps rely on. These rules give orbs internet access only,
# unless ORB_LAN_ACCESS=allowed.
ensure_chain() {
    iptables -N "$1" 2>/dev/null || iptables -F "$1"
}
ensure_jump() {
    iptables -C "$@" 2>/dev/null || iptables -I "$@"
}

ensure_chain AMP-ORBS-FWD
ensure_chain AMP-ORBS-IN
iptables -A AMP-ORBS-FWD -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT
iptables -A AMP-ORBS-IN -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT
if [ "${ORB_LAN_ACCESS:-blocked}" != "allowed" ]
then
    for net in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10 169.254.0.0/16
    do
        iptables -A AMP-ORBS-FWD -d "${net}" -j REJECT
    done
    # Traffic to the Umbrel itself, such as Home Assistant on host networking.
    iptables -A AMP-ORBS-IN -j REJECT
fi
iptables -A AMP-ORBS-FWD -j ACCEPT
iptables -A AMP-ORBS-IN -j ACCEPT

ensure_jump FORWARD -i "${bridge}" -j AMP-ORBS-FWD
ensure_jump FORWARD -o "${bridge}" -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT
ensure_jump INPUT -i "${bridge}" -j AMP-ORBS-IN
iptables -t nat -C POSTROUTING -s "${ip_range}" ! -o "${bridge}" -j MASQUERADE 2>/dev/null \
    || iptables -t nat -A POSTROUTING -s "${ip_range}" ! -o "${bridge}" -j MASQUERADE

exec dockerd-entrypoint.sh "$@"
