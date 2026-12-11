FROM node:20-slim

# ffmpeg for merging / audio conversion; yt-dlp from the official standalone build
# (it bundles its own Python and curl_cffi, so no pip version drift and no Python 3.10 ceiling)
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg ca-certificates curl \
    && case "$(dpkg --print-architecture)" in \
         arm64) YTDLP_ASSET=yt-dlp_linux_aarch64 ;; \
         amd64) YTDLP_ASSET=yt-dlp_linux ;; \
         *) echo "unsupported arch $(dpkg --print-architecture)" >&2; exit 1 ;; \
       esac \
    && curl -fsSL -o /usr/local/bin/yt-dlp "https://github.com/yt-dlp/yt-dlp/releases/latest/download/$YTDLP_ASSET" \
    && chmod +x /usr/local/bin/yt-dlp \
    && yt-dlp --version \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY server.js package.json ./
COPY public ./public
RUN mkdir -p data jobs && chmod 777 data jobs
ENV HOST=0.0.0.0 NODE_ENV=production
EXPOSE 10000
CMD ["node", "server.js"]
