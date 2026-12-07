FROM node:20-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    GPU_MODE=hardware \
    PORT=8788 \
    HOST=0.0.0.0 \
    MAX_SESSIONS=6 \
    CHROME_PATH=/usr/bin/chromium

RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    libgl1 \
    libegl1 \
    libgles2 \
    libvulkan1 \
    mesa-vulkan-drivers \
    libgbm1 \
    libnss3 \
    libatk-bridge2.0-0 \
    libgtk-3-0 \
    libasound2 \
    fonts-noto-core \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /srv/loci
COPY . /srv/loci/

WORKDIR /srv/loci/cloud_gpu_server
RUN npm install --omit=dev --no-audit --no-fund

EXPOSE 8788
CMD ["node", "server.js"]
