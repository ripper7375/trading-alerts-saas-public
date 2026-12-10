# railway-gateway image: MT5 ingest, the Bull queue consumer and the Python sensor runner in one
# service. Built by Railway from this folder (railway.toml: builder = "DOCKERFILE").
#
# The Node and Python patch versions are the tags and digests below, and nothing else sets them. At
# each security release, raise tag and digest together, and the same line in
# security/security-inventory.yaml. The Python floor there is python_runtime_floors.v311_min_patch;
# the Debian package of this release is older than that, which is why Python comes from its own image.

# The sensor kit's Python environment. --copies and /opt/venv as before; --only-binary: a missing
# wheel fails the build instead of compiling from source (no compiler on purpose).
FROM python:3.11.18-slim-bookworm@sha256:ef56ae98435cc40d8a27020b0b32a9941515acd5840f0fba34858bb34dd362d1 AS python
WORKDIR /app
COPY python-requirements.txt ./
RUN python -m venv --copies /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --only-binary=:all: -r python-requirements.txt

FROM node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS base
WORKDIR /app
# openssl: Prisma looks for it. The other libraries are what the copied Python standard library
# links against.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        openssl libbz2-1.0 libffi8 liblzma5 libsqlite3-0 libuuid1 zlib1g \
    && rm -rf /var/lib/apt/lists/*

FROM base AS build
# .npmrc carries ignore-scripts=true, so no install script runs; `npm run build` generates the
# Prisma client itself.
COPY package.json package-lock.json .npmrc ./
RUN npm ci --include=dev
COPY . .
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production \
    PATH=/opt/venv/bin:$PATH
# The interpreter the venv was made from (binary, shared library, standard library), then the venv.
COPY --from=python /usr/local/bin/python3.11 /usr/local/bin/python3.11
COPY --from=python /usr/local/lib/libpython3.11.so.1.0 /usr/local/lib/libpython3.11.so.1.0
COPY --from=python /usr/local/lib/python3.11 /usr/local/lib/python3.11
COPY --from=python /opt/venv /opt/venv
# The whole built folder, development dependencies included: the operator scripts (scripts/*.js) run
# inside the image through ts-node on the sources, and the sensor worker reads sensors/.
COPY --from=build /app ./
# The service user cannot write here, so compile the Python bytecode now rather than on every cycle.
RUN ldconfig \
    && python -m compileall -q /usr/local/lib/python3.11 /app/sensors
USER node
EXPOSE 3000
# A start command set on the Railway service replaces this one.
CMD ["node", "dist/main"]
