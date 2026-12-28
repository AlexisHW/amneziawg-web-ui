FROM golang:alpine AS builder
# Tags to build. update.sh passes the newest ones; the panel shows when they are outdated.
ARG AWG_GO_REF=v3.1.20261221
ARG AWG_TOOLS_REF=v3.1.20260812
RUN apk add --no-cache git make gcc musl-dev linux-headers
RUN git clone --depth 1 --branch "$AWG_GO_REF" https://github.com/amnezia-vpn/amneziawg-go.git && cd amneziawg-go && make && make install
RUN git clone --depth 1 --branch "$AWG_TOOLS_REF" https://github.com/amnezia-vpn/amneziawg-tools.git && cd amneziawg-tools/src && make && make WITH_WGQUICK=yes install

FROM alpine:3.24

COPY --from=builder /usr/bin/amneziawg-go /usr/bin/amneziawg-go
COPY --from=builder /usr/bin/awg /usr/bin/awg
COPY --from=builder /usr/bin/awg-quick /usr/bin/awg-quick

RUN apk update && apk add \
    python3 \
    py3-pip \
    nginx \
    supervisor \
    curl \
    certbot \
    certbot-nginx \
    iptables \
    iptables-legacy \
    bash \
    iproute2 \
    openresolv \
    openssl \
    && rm -rf /var/cache/apk/*

RUN pip3 install flask flask_socketio flask-wtf requests python-socketio eventlet --break-system-packages

RUN mkdir -p /app/web-ui /var/log/supervisor /var/log/webui /var/log/amnezia /var/log/nginx /etc/amnezia/amneziawg /etc/letsencrypt /var/www/le /var/www/stub

COPY web-ui /app/web-ui/

RUN mkdir -p /run/nginx
COPY config/nginx/ /etc/nginx/http.d/
COPY config/stub/ /var/www/stub/
RUN chmod -R 755 /var/www/stub
COPY config/supervisord.conf /etc/supervisor/conf.d/supervisord.conf
COPY config/cli.ini /etc/letsencrypt/cli.ini

COPY scripts/ /app/scripts/
RUN chmod +x /app/scripts/*.sh

# Expose default ports
EXPOSE 80
EXPOSE 443
EXPOSE 51820/udp

ENV NGINX_PORT=80
ENV ENABLE_443_STUB=false
ENV APP_VERSION=2.0.0

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:$NGINX_PORT/status || exit 1

ENTRYPOINT ["/app/scripts/start.sh"]