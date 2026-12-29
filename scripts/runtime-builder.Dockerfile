FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    binutils \
    ca-certificates \
    ffmpeg \
    fonts-dejavu-core \
    melt \
    nodejs \
    npm \
    patchelf \
  && rm -rf /var/lib/apt/lists/*
