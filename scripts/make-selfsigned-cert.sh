#!/usr/bin/env sh
# Self-signed certificate for on-prem / air-gapped installs (replace with your CA-issued cert in production).
set -e
mkdir -p certs
CN="${1:-icat.local}"
openssl req -x509 -nodes -newkey rsa:4096 -days 825 -keyout certs/server.key -out certs/server.crt \
  -subj "/CN=${CN}" -addext "subjectAltName=DNS:${CN},DNS:localhost,IP:127.0.0.1"
chmod 600 certs/server.key
echo "Created certs/server.crt and certs/server.key for ${CN}"
