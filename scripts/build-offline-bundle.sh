#!/usr/bin/env sh
# Build a single deployable artefact for an air-gapped site (NFR-18):
# all Docker images (postgres, redis, api/worker/beat, frontend) + compose files + docs in one tarball.
#   On a machine WITH internet:   ./scripts/build-offline-bundle.sh
#   On the air-gapped host:       tar xzf icat-offline-bundle.tgz && cd icat-bundle && ./load-and-start.sh
set -e
cd "$(dirname "$0")/.."
[ -f backend/.env ] || { echo "Create backend/.env first (cp backend/.env.example backend/.env)"; exit 1; }
docker-compose build
OUT=icat-bundle
rm -rf "$OUT" && mkdir -p "$OUT/images"
IMAGES=$(docker-compose config | awk '/image:/ {print $2}' | sort -u)
BUILT=$(docker-compose images -q | sort -u)
docker save $IMAGES $BUILT -o "$OUT/images/icat-images.tar"
cp -r docker-compose.yml docker-compose.tls.yml backend/.env.example frontend/nginx.tls.conf docs README.md scripts "$OUT"/
cat > "$OUT/load-and-start.sh" <<'EOS'
#!/usr/bin/env sh
set -e
docker load -i images/icat-images.tar
echo "Images loaded. Copy .env.example to backend/.env, set secrets, then: docker-compose up -d"
EOS
chmod +x "$OUT/load-and-start.sh"
tar czf icat-offline-bundle.tgz "$OUT"
echo "Created icat-offline-bundle.tgz (single deployable artefact)"
