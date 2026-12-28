FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim AS relay
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY prompts prompts
RUN mkdir /data && chown node:node /data
ENV MORPH_HOME=/data
USER node
CMD ["node","--use-system-ca","dist/relay.mjs"]

FROM python:3.13-slim-bookworm AS voice
WORKDIR /app/.local-gigaam
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir --target v4-runtime --only-binary=:all: onnx-asr==0.13.0 onnxruntime==1.32.0
COPY model.sha256 /tmp/model.sha256
RUN mkdir v4 && cd v4 && python -c "import urllib.request as u; [u.urlretrieve('https://huggingface.co/istupakov/gigaam-v4-onnx/resolve/main/'+f,f) for f in (l.split()[1] for l in open('/tmp/model.sha256'))]" && sha256sum -c /tmp/model.sha256
RUN PYTHONPATH=v4-runtime python -c "import onnx_asr,onnxruntime"

FROM python:3.13-slim-bookworm AS diary
WORKDIR /app
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY prompts prompts
COPY scripts/voice.py scripts/
COPY --from=voice /app/.local-gigaam .local-gigaam
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 libatomic1 && rm -rf /var/lib/apt/lists/*
RUN useradd -m diary && mkdir /data && chown diary:diary /data
ENV MORPH_HOME=/data MORPH_PYTHON=/usr/local/bin/python MORPH_CONTAINER=1
USER diary
RUN node --version
RUN python -c "import sys; sys.stdout.buffer.write(b'\x00\x10'*16000)" | python -I scripts/voice.py
CMD ["node","--use-system-ca","dist/server.mjs"]
