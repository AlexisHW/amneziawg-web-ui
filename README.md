# AmneziaWG Web UI

[![Build Status](https://img.shields.io/github/actions/workflow/status/AlexisHW/amneziawg-web-ui/docker.yaml?branch=master&label=build)](https://github.com/AlexisHW/amneziawg-web-ui/actions/workflows/docker.yaml)
[![GitHub Stars](https://img.shields.io/github/stars/AlexisHW/amneziawg-web-ui?style=social)](https://github.com/AlexisHW/amneziawg-web-ui)

A comprehensive web-based management interface for AmneziaWG VPN servers. This service provides an easy-to-use web UI to create, manage, and monitor WireGuard VPN servers with AmneziaWG's advanced obfuscation features.
All server configuration is done via web interface or via API endpoints. Providing env variables at docker startup is supported but doesn't make much sense: all settings can be overridden via web interface except for NGINX_PORT.

<img src="screenshot2.png" alt="Web UI screenshot" width="50%"/>
<img src="screenshot.png" alt="Web UI screenshot" width="50%"/>

> [!TIP]
> For project description in **Russian** please refer to [author blog page](https://itprospb.ru/2025/11/web-ui-dlya-upravleniya-serverom-amneziawg/).

## 🚀 Features

*   **Web-based Management**: Intuitive UI for managing VPN servers and clients
*   **AmneziaWG Integration**: Full support for AmneziaWG's obfuscation features
*   **Client Management**: Generate and download client configurations. Suspend and reactivate clients on live server.
*   **Real-time Monitoring**: Live server status and connection monitoring
*   **Auto-start**: Automatic server startup on container restart
*   **IPTables Automation**: Automatic firewall configuration
*   **Custom values**: MTU and other connection settings can be customized
*   **QR code**: Client can be viewed, copied and downloaded via text, file or QR code
*   **Config view**: Both servers' and clients' configs can be viewed directly from UI
*   **Auto SSL support**: Automatic SSL cert deployment with certbot
*   **AWG 1.5, 2.0, 3.1 support**: I1-I5 and S3-S4 values can be customized
*   **Client data**: Clients' traffic, last handshake and IP are displayed and auto-refreshed

## 🏗️ Architecture

### Components

**Flask Backend** (`app.py`)

*   RESTful API for server management
*   WebSocket support for real-time updates
*   AmneziaWG configuration generation
*   Client config management

**Vue.js Frontend** (`static/js/app.js`)

*   Responsive web interface
*   Real-time status updates
*   Form validation and error handling

**Nginx** (`config/nginx/default.conf`)

*   Reverse proxy for Flask application
*   Static file serving
*   WebSocket proxy support

**Supervisor** (`config/supervisord.conf`)

*   Process management
*   Automatic service restart
*   Log management

### Directory Structure

```
/app/web-ui/
├── app.py # Flask application
├── templates/
│ └── index.html # Main web interface
└── static/
├── js/
│ └── app.js # Frontend JavaScript
└── css/
└── style.css # Custom styles
```

## 🔧 API Endpoints

### Server Management

#### Create Server

```yaml
POST /api/servers
Content-Type: application/json

{
  "name": "My VPN Server",
  "port": 51820,
  "subnet": "10.0.0.0/24",
  "mtu": 1280,
  "obfuscation": true,
  "auto_start": true,
  "obfuscation_params": {
    "Jc": 8,
    "Jmin": 8,
    "Jmax": 80,
    "S1": 50,
    "S2": 60,
    "H1": 1000,
    "H2": 2000,
    "H3": 3000,
    "H4": 4000,
    "MTU": 1280
  }
}
```

#### List Servers

`GET /api/servers`

#### Start Server

`POST /api/servers/{server_id}/start`

#### Stop Server

`POST /api/servers/{server_id}/stop`

#### Delete Server

`DELETE /api/servers/{server_id}`

#### Get Server Configuration

`GET /api/servers/{server_id}/config`

#### Download Server Config

`GET /api/servers/{server_id}/config/download`

#### Get Server Info

`GET /api/servers/{server_id}/info`

### Client Management

#### Add Client

```yaml
POST /api/servers/{server_id}/clients
Content-Type: application/json
{
"name": "Alice's Phone"
}
```

#### List Server Clients

`GET /api/servers/{server_id}/clients`

#### Delete Client

`DELETE /api/servers/{server_id}/clients/{client_id}`

#### Download Client Config in `text/plain` (.conf file)

`GET /api/servers/{server_id}/clients/{client_id}/config`

#### Download Client Config in JSON format

`GET /api/servers/{server_id}/clients/{client_id}/config-both`

#### List All Clients

`GET /api/clients`

### System Management

#### System Status

`GET /api/system/status`

#### Refresh Public IP

`GET /api/system/refresh-ip`

#### IPTables Test

`GET /api/system/iptables-test?server_id=wg_abc123`

#### Full backup
`GET	/api/export/all`

#### Export for a single server with all it's clients
`GET	/api/servers/<server_id>/export`

#### Export of a single cleint
`GET	/api/servers/<server_id>/clients/<client_id>/export`

#### Import of the full configuration
`POST	/api/import`

#### Import of a client to a server
`POST	/api/import/client/<server_id>`

## 🐳 Docker Deployment

Official docker image repository: https://hub.docker.com/r/alexishw/amneziawg-web-ui
> [!IMPORTANT]
> You have to delete `amneziawg-linux-kernel-module` from host before installation of this panel.

| Image | Version | Size | Pulls |
| :--- | :--- | :--- | :--- |
| **amneziawg-web-ui** | ![Version](https://img.shields.io/docker/v/alexishw/amneziawg-web-ui?label=version) | ![Size](https://img.shields.io/docker/image-size/alexishw/amneziawg-web-ui?label=size) | ![Pulls](https://img.shields.io/docker/pulls/alexishw/amneziawg-web-ui?label=pulls) |

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `NGINX_PORT` | `80` | External port for web interface |
| `NGINX_USER` | `admin` | Username for basic auth in the app |
| `NGINX_PASSWORD` | `changeme` | Password for basic auth in the app |
| `AUTO_START_SERVERS` | `true` | Auto-start servers on container startup |
| `WEB_UI_HOST` | `127.0.0.1` | Bind address of the internal web UI (port 5000). ONLY change it when running `app.py` without the bundled nginx; a non-loopback address is reachable by VPN clients, so set `WEB_UI_ALLOWED_SUBNETS` too. Make sure if you use 0.0.0.0, still don't publish port 5000 at 0.0.0.0: use a narrow range limited to the interface/subnet(s) on te same host or inside your local network! |
| `WEB_UI_ALLOWED_SUBNETS` | `-` | Comma-separated subnets (e.g. `10.88.0.0/16`) allowed to reach the internal web UI; others get 403. Don't use 127.0.0.1/32 because VPN clients in the same container will pass through. Unset allows any source. |
| `DEFAULT_MTU` | `1280` | Default MTU value for new servers. Effective only for api requests. For UI management set via UI. |
| `DEFAULT_SUBNET` | `10.0.0.0/24` | Default subnet for new servers. Effective only for api requests. For UI management set via UI. |
| `DEFAULT_PORT` | `51820` | Default port for new servers. Effective only for api requests. For UI management set via UI. |
| `DEFAULT_DNS` | `8.8.8.8,1.1.1.1` | Default DNS servers for clients. Effective only for api requests. For UI management set via UI. |
| `SSL_EMAIL` | `-` | Email used to register Let's encrypt account
| `SSL_DOMAIN` | `-` | Domain used for SSL cert generation by certbot
| `IP_LIST` | `-` | A list of IP addresses or IP ranges to allow connections from.
| `ENABLE_443_STUB` | `false` | Serve a static HTTPS stub page on TCP port 443. Public and not covered by basic auth or `IP_LIST`; see [Static HTTPS stub on port 443](#static-https-stub-on-port-443).

### Docker Compose Example (without SSL support)

```yaml
services:
  amnezia-web-ui:
    image: alexishw/amneziawg-web-ui:master
    container_name: amnezia-web-ui
    ports:
      - "8080:8080/tcp"
      - "51820:51820/udp"
    environment:
      - NGINX_PORT=8080
      - AUTO_START_SERVERS=true
      - DEFAULT_MTU=1280
    volumes:
      - amnezia-data:/etc/amnezia
    cap_add:
      - NET_ADMIN
      - SYS_MODULE
    devices:
      - /dev/net/tun
    sysctls:
      - net.ipv4.ip_forward=1
      - net.ipv4.conf.all.src_valid_mark=1
      - net.ipv6.conf.all.disable_ipv6=0
      - net.ipv6.conf.all.forwarding=1
      - net.ipv6.conf.default.forwarding=1
    restart: unless-stopped
volumes:
 amnezia-data:
```

### Docker Run Example (with SSL support)

```bash
docker run -d \
  --name amnezia-web-ui \
  --cap-add=NET_ADMIN \
  --cap-add SYS_MODULE \
  --sysctl net.ipv4.ip_forward=1 \
  --sysctl net.ipv4.conf.all.src_valid_mark=1 \
  --device /dev/net/tun \
  --restart unless-stopped \
  -p 80:80 \
  -p 9090:9090 \
  -p 51821:51821/udp \
  -e NGINX_PORT=9090 \
  -e NGINX_PASSWORD=1234
  -e AUTO_START_SERVERS=false \
  -e DEFAULT_MTU=1420 \
  -e DEFAULT_SUBNET=10.8.0.0/24 \
  -e DEFAULT_PORT=51821 \
  -e DEFAULT_DNS="8.8.8.8,8.8.4.4" \
  -e SSL_EMAIL="your@email.com" \
  -e SSL_DOMAIN="your.domain.com" \
  -v amnezia-data:/etc/amnezia \
  -v ssl:/etc/letsencrypt \
  alexishw/amneziawg-web-ui:master
```

## Web UI behind reverse proxy
If you are using Amnezia Web UI behind nginx reverse proxy you need to use a similar nginx config supporting WebSocket and doing URI rewrite:
```
location ^~ /ui/ {
    rewrite ^/ui/(.*)$ /$1 break;
    proxy_pass http://localhost:9090;
    proxy_set_header Host localhost;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Real-Port $remote_port;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header REMOTE-HOST $remote_addr;

    proxy_connect_timeout 60s;
    proxy_send_timeout 600s;
    proxy_read_timeout 600s;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}

# Redirect /ui -> /ui/ so the location above is matched
location = /ui {
    return 301 /ui/;
}
```

## SSL certificates issue

When `SSL_EMAIL` and `SSL_DOMAIN` are specified, certbot requests certificate for the domain provided at docker container run.
For this purpose you additionally need to expose `port 80`. It provides access only to the `/.well-known` endpoint, so there is no additional security risk introduced.
You can't use a single port 80 both for the application and for the SSL deployment: if you wish to use ssl, set the custom port for the app.

You can check if the certificate was issued by checking docker logs at the start or by viewing `/var/log/letsencrypt/letsencrypt.log` inside the container.

Cronjob to renew a certificate is also automatically created that runs every Tuesday.

If you wish to keep the issued certificate during container recreation, you need to mount container folder to a host:
`/etc/letsencrypt` or` /etc/letsencrypt/live`.

> [!NOTE]
> If you enable SSL support and want to have healthcheck continue working properly, you need to provide a https healthcheck URL at docker container start:
> `--health-cmd='curl -f https://localhost:$NGINX_PORT/status || exit 1'`

## Static HTTPS stub on port 443

You can additionally serve a static landing page on TCP port 443. It is disabled by default; enable it with `ENABLE_443_STUB=true` and publish port 443, for example:

```bash
docker run -d \
  ... \
  -p 443:443/tcp \
  -e ENABLE_443_STUB=true \
  ...
```

The page is served from `/var/www/stub`. The default `index.html` is a neutral static landing page with no VPN-related content; mount a directory over `/var/www/stub` to use your own page.

- If `SSL_DOMAIN` is set and its Let's Encrypt certificate already exists, the stub reuses that certificate.
- Otherwise a self-signed certificate is generated at startup in `/etc/nginx/ssl/stub.crt` and `/etc/nginx/ssl/stub.key`.
- The stub listener is public and is not protected by `NGINX_USER`/`NGINX_PASSWORD` or `IP_LIST`.
- If `NGINX_PORT=443`, the main web UI already occupies port 443 and `ENABLE_443_STUB` is ignored.
- The stub listens on TCP 443 and can coexist with an AmneziaWG server listening on UDP 443.

## Protection by IP address

You can protect your webserver by limiting connections to the it through the list of IP address(es) and IP range(s). To enable it you need to provide env variable `IP_LIST` at docker container run, e.g.
`-e IP_LIST="100.200.101.201, 50.100.10.0/24"`

> [!NOTE]
> Take a note that in case you enable SSL for your server, you have to allow Let's Encrypt IP ranges. Here is a known CIDR used by Let's Encrypt, though is may vary country by country:
`23.178.112.0/24`

## 📊 Obfuscation Parameters

AmneziaWG supports advanced traffic obfuscation to bypass censorship and DPI (Deep Packet Inspection).

## Parameter Reference

| Parameter | Range | Default | Recommended | Description |
| --- | --- | --- | --- | --- |
| `Jc` | 1-128 | 8 | 4-12 | Controls connection pattern frequency |
| `Jmin` | 1-1279 | 8 | 8 | Minimum padding size for packets |
| `Jmax` | Jmin+1 to 1280 | 80 | 80 | Maximum padding size for packets |
| `S1` | 1-1132 | 50 | 15-150 | Obfuscation pattern parameter 1 |
| `S2` | 1-1188 | 60 | 15-150 | Obfuscation pattern parameter 2 |
| `H1` | 5-2147483647 | 1000 | Unique | Header obfuscation parameter 1 |
| `H2` | 5-2147483647 | 2000 | Unique | Header obfuscation parameter 2 |
| `H3` | 5-2147483647 | 3000 | Unique | Header obfuscation parameter 3 |
| `H4` | 5-2147483647 | 4000 | Unique | Header obfuscation parameter 4 |
| `MTU` | 1280-1440 | 1280 | 1280-1420 | Maximum Transmission Unit |

## Detailed Parameter Explanation

### Jc (Connection Parameter)

*   **Purpose**: Controls how frequently connection patterns are applied
*   **Lower values**: More frequent pattern application (more obfuscation, lower performance)
*   **Higher values**: Less frequent pattern application (less obfuscation, better performance)
*   **Recommended**: 4-12 for optimal balance

### Jmin and Jmax (Padding Parameters)

*   **Jmin**: Minimum random padding added to each packet
*   **Jmax**: Maximum random padding added to each packet
*   **Relationship**: Jmax must be greater than Jmin
*   **Note**: Values are constrained by MTU (typically 1280 for basic internet)

### S1 and S2 (Pattern Parameters)

*   **Purpose**: Define obfuscation patterns for traffic shaping
*   **Constraints**:
    *   S1 ≤ 1132 (1280 - 148 = 1132)
    *   S2 ≤ 1188 (1280 - 92 = 1188)
    *   S1 + 56 ≠ S2 (must be different with margin)
*   **Recommended**: 15-150 for effective obfuscation

### H1-H4 (Header Parameters)

*   **Purpose**: Unique identifiers for header obfuscation
*   **Requirement**: All four values must be unique
*   **Recommended**: Use random values in range 1000-1000000

### MTU (Maximum Transmission Unit)

*   **Purpose**: Defines maximum packet size
*   **Standard Internet**: 1280 (safe for all connections)
*   **Better Performance**: 1420-1440 (may have compatibility issues)
*   **Trade-off**: Higher MTU = better performance but potential fragmentation

## 📝 Logs and Monitoring

### Application logs

`docker exec amnezia-web-ui tail -f /var/log/webui/access.log`

`docker exec amnezia-web-ui tail -f /var/log/webui/error.log`

### Nginx logs

`docker exec amnezia-web-ui tail -f /var/log/nginx/access.log`

`docker exec amnezia-web-ui tail -f /var/log/nginx/error.log`

### Supervisor logs

`docker exec amnezia-web-ui tail -f /var/log/supervisor/supervisord.log`

## 🔄 Backup and Restore

### Export configuration via API

`curl -sS -o "awg-backup-$(date +%Y%m%d-%H%M%S).json" http://localhost/api/export/all`

```SERVER_ID="a1b2c3"
curl -sS -o "awg-server-${SERVER_ID}.json" "http://localhost/api/servers/${SERVER_ID}/export"
```

```SERVER_ID="a1b2c3"
CLIENT_ID="d4e5f6"
curl -sS -o "awg-client-${CLIENT_ID}.json" "http://localhost/api/servers/${SERVER_ID}/clients/${CLIENT_ID}/export"
```

### Restore from backup
`curl -sS -X POST http://localhost/api/import -F "file=@awg-backup-20260927-120000.json"`

`curl -sS -X POST http://localhost/api/import -F "file=@awg-server-a1b2c3.json"`

```TARGET_SERVER_ID="a1b2c3"
curl -sS -X POST "http://localhost/api/import/client/${TARGET_SERVER_ID}" -F "file=@awg-client-d4e5f6.json"
```

### Backup configuration directory

`docker cp amnezia-web-ui:/etc/amnezia ./amnezia-backup/`

## Debug Commands

### Check serv status

`curl http://localhost/api/system/status`

### Test iptables configuration

`curl "http://localhost/api/system/iptables-test?server_id=wg_abc123"`

# Version upgrade
To upgrade docker container to a newer version you need to stop and remove the existing container.
```
docker stop awg; docker rm awg
docker run <all option you need> alexishw/amneziawg-ui:<latest tag>
```
> Take a note that all your app config is preserved if you mount the same host folder from the old container into a new one.

If you use master tag, then you need to pull latest sha of this tag first.
```
docker pull alexishw/amneziawg-ui:master
docker stop awg; docker rm awg
docker run <all option you need> alexishw/amneziawg-ui:master
```

# Security
The app is exposed directly on 80 or custom port with basic authentication.

> [!IMPORTANT]
> I strongly recommend protecting endpoints with firewall and/or nginx authentication.
> Basic auth alone is not strong enough and can be bruteforced.

By default, docker image is built with user `admin` and password `changeme`. To change the default behavior you need to provide with docker envs `NGINX_USER` and `NGINX_PASSWORD`.

I recommend enabling IP limitation together with other protection methods (see section `Protection by IP address` above).

# Support
The NO support provided as well as no regular updates are planned. Found issues can be fixed if free time permits.

From Russia with L❤️VE