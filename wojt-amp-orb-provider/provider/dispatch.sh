#!/usr/bin/env bash
# Amp orb dispatch program: https://ampcode.com/docs/orbs/self-hosted#dispatch-contract
set -euo pipefail

export DOCKER_HOST="${DOCKER_HOST:-unix:///dind/docker.sock}"

for _ in $(seq 60)
do
	docker info >/dev/null 2>&1 && break
	sleep 1
done

exists() { docker container inspect "$ORB_ID" >/dev/null 2>&1; }

case "$ORB_OPERATION" in
	spawn)
		if exists
		then
			docker start "$ORB_ID" >/dev/null
		else
			image="$ORB_IMAGE"
			if [ -n "${ORB_SNAPSHOT_ID-}" ] && docker image inspect "$ORB_SNAPSHOT_ID" >/dev/null 2>&1
			then
				image="$ORB_SNAPSHOT_ID"
			fi
			docker image inspect "$image" >/dev/null 2>&1 || docker pull --quiet "$image"
			# --memory-swap equal to --memory keeps orbs out of swap.
			docker run --init --detach --name "$ORB_ID" \
				--cpus "${ORB_CPUS:-2}" --memory "${ORB_MEMORY:-3g}" --memory-swap "${ORB_MEMORY:-3g}" \
				--pids-limit 4096 --shm-size 1g \
				"$image" sleep infinity >/dev/null
		fi
		docker exec --detach --env ORB_TOKEN --env AMP_URL "$ORB_ID" amp orb bootstrap
		;;
	pause)
		if exists
		then
			docker stop "$ORB_ID" >/dev/null
			if [ -n "${ORB_SNAPSHOT_ID-}" ]
			then
				docker commit "$ORB_ID" "$ORB_SNAPSHOT_ID" >/dev/null
			fi
		fi
		;;
	delete)
		if exists
		then
			docker rm --force "$ORB_ID" >/dev/null
		fi
		;;
	*)
		echo "unknown ORB_OPERATION: $ORB_OPERATION" >&2
		exit 1
		;;
esac
