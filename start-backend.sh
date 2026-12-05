#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
./gradlew :backend:buildFatJar
exec dotnet run --project backend/dotnet --no-launch-profile
