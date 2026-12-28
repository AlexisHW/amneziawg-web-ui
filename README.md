# AmneziaWG Server

A web panel for running AmneziaWG VPN servers in one Docker container: create servers, hand out configs as QR codes, and see who is online and how much they use.

This is a fork of [AlexisHW/amneziawg-web-ui](https://github.com/AlexisHW/amneziawg-web-ui), which it owes its whole foundation to. It opens the data of that panel as it is.

<img src="docs/desktop.jpg" alt="The panel on a desktop: summary, traffic graph and servers" width="70%"/>

<img src="docs/phone.jpg" alt="The client list on a phone, dark theme" width="24%"/> <img src="docs/connection.jpg" alt="Details of one client with its connection check" width="60%"/>

The screenshots show demo data.

## What this fork adds

*   **Online status**: a client counts as online when it sent something in the last 2 minutes. Clients send a keepalive every 25 seconds, so this is more reliable than the handshake time.
*   **Traffic from the client's side**: download is what the client downloaded.
*   **Traffic that survives restarts**: totals and history are kept in `traffic.db` in the data folder, with graphs for an hour, a day, a week and a month, per server and per client.
*   **Connection details**: address, provider, recent addresses, latency, device guess and a [CGNAT check](#connection-check).
*   **Sign-in page** that remembers you for 90 days instead of the browser's password prompt.
*   **Works on phones**, light and dark theme, nothing loaded from other sites.
*   **AmneziaWG updates**: the panel tells you when a new amneziawg-go or amneziawg-tools version is out and what changed. `./update.sh` installs it, and goes back to the previous version if the new one does not start.

From the original panel: AWG 1.5, 2.0, 3.1 and plain WireGuard, all obfuscation parameters, suspending clients (also on a date), import and export, Let's Encrypt certificates, access limited by IP address, automatic iptables rules.

## Install

> [!IMPORTANT]
> Remove `amneziawg-linux-kernel-module` from the host first. This panel brings its own AmneziaWG.

```bash
git clone https://github.com/teloid/amneziawg-server.git
cd amneziawg-server
cp .env.example .env      # set NGINX_PASSWORD and the ports
./update.sh
```

This builds the image and starts it with Docker Compose, which takes a few minutes the first time. The panel is then at `http://<server>:8080`. Forward the VPN's UDP port on your router.

**Coming from amneziawg-web-ui:** stop and remove the old container, set `DATA_DIR` in `.env` to the folder it had mounted at `/etc/amnezia`, use the same ports, and run `./update.sh`. Servers, keys and client configs stay as they are. The old panel kept no traffic history, so counting starts from zero.

## Update

```bash
./update.sh --check       # only show what is new
./update.sh
```

It gets the newest panel code and the newest AmneziaWG 3.x, builds, restarts, and waits until the panel is healthy. Clients reconnect by themselves within about a minute. A new major version of AmneziaWG is only mentioned, not installed, because it may change the protocol.

## Connection check

"Check connection" in a client's details takes about 6 seconds and needs the client to be online.

**CGNAT.** The server cannot see this directly, so it is measured. Small packets with a rising hop limit follow the client's own connection inwards. If another router answers from *behind* the public address, that address does not belong to the client's router. The delay between the two tells whether the first one is at the provider (CGNAT) or in the same home (two routers in a row). Some networks answer no probes, then the result is "Can't tell". The evidence is shown with every result.

**Device.** Windows, Apple and Android/Linux open TCP connections with differently arranged headers. An iPhone and a Mac look the same, and so do Android and Linux, so this is a best guess. Only these headers are looked at, only during the check.

**Provider and host name** come from DNS, through Team Cymru's public service and the address's own reverse name. The provider query leaves out the last part of the address. `IP_LOOKUP=false` turns both off.

## 🔧 API Endpoints

Scripts can keep using basic auth, for example `curl -u admin:password http://server:8080/api/servers`.

### Traffic, connections and updates

`GET /api/servers/{server_id}/traffic`: per client `online`, `last_seen`, `endpoint`, `received_bytes`, `sent_bytes`, `rate_down`, `rate_up`. All from the client's side, **the opposite of the original panel**.

`GET /api/traffic/history?range=1h|24h|7d|30d`: bytes per time step, optionally with `server_id` or `client_id`

`GET /api/servers/{server_id}/clients/{client_id}/connection`: address, provider, recent addresses

`POST /api/servers/{server_id}/clients/{client_id}/connection/check`: CGNAT, latency and device

`GET /api/updates`, `POST /api/updates/check`: AmneziaWG versions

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

`docker-compose.yml` reads the settings from `.env`. For anything beyond them, such as HTTPS, more ports or the variables below, add a `docker-compose.override.yml`; git ignores it.

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `NGINX_PORT` | `80` | External port for web interface |
| `NGINX_USER` | `admin` | User name for signing in |
| `NGINX_PASSWORD` | `changeme` | Password for signing in. Changing it signs everyone out. |
| `SESSION_DAYS` | `90` | Days until the panel asks for the password again |
| `UPDATE_CHECK` | `true` | Look for new AmneziaWG versions on GitHub once a day |
| `IP_LOOKUP` | `true` | Look up provider and host name of client addresses over DNS |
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
| `ENABLE_443_STUB` | `false` | Serve a static HTTPS stub page on TCP port 443. Public and not covered by the sign-in or `IP_LIST`; see [Static HTTPS stub on port 443](#static-https-stub-on-port-443).

### Docker Run Example (with SSL support)

Build the image first with `docker build -t amneziawg-server .`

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
  -e NGINX_PASSWORD=1234 \
  -e AUTO_START_SERVERS=false \
  -e DEFAULT_MTU=1420 \
  -e DEFAULT_SUBNET=10.8.0.0/24 \
  -e DEFAULT_PORT=51821 \
  -e DEFAULT_DNS="8.8.8.8,8.8.4.4" \
  -e SSL_EMAIL="your@email.com" \
  -e SSL_DOMAIN="your.domain.com" \
  -v amnezia-data:/etc/amnezia \
  -v ssl:/etc/letsencrypt \
  amneziawg-server:latest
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

`curl -sS -u admin:password -o "awg-backup-$(date +%Y%m%d-%H%M%S).json" http://localhost/api/export/all`

```SERVER_ID="a1b2c3"
curl -sS -u admin:password -o "awg-server-${SERVER_ID}.json" "http://localhost/api/servers/${SERVER_ID}/export"
```

```SERVER_ID="a1b2c3"
CLIENT_ID="d4e5f6"
curl -sS -u admin:password -o "awg-client-${CLIENT_ID}.json" "http://localhost/api/servers/${SERVER_ID}/clients/${CLIENT_ID}/export"
```

### Restore from backup
`curl -sS -u admin:password -X POST http://localhost/api/import -F "file=@awg-backup-20260927-120000.json"`

`curl -sS -u admin:password -X POST http://localhost/api/import -F "file=@awg-server-a1b2c3.json"`

```TARGET_SERVER_ID="a1b2c3"
curl -sS -u admin:password -X POST "http://localhost/api/import/client/${TARGET_SERVER_ID}" -F "file=@awg-client-d4e5f6.json"
```

### Backup configuration directory

`docker cp amnezia-web-ui:/etc/amnezia ./amnezia-backup/`

## Debug Commands

### Check serv status

`curl -u admin:password http://localhost/api/system/status`

### Test iptables configuration

`curl -u admin:password "http://localhost/api/system/iptables-test?server_id=wg_abc123"`

# Security

*   Sign-in uses a signed cookie that scripts on the page cannot read, and after 10 wrong passwords an address has to wait 5 minutes.
*   The password travels unencrypted over plain HTTP. If the panel is reachable from the internet, enable HTTPS (`SSL_EMAIL`, `SSL_DOMAIN`) or put it behind a proxy that has it, and consider `IP_LIST`.
*   The default password is `changeme`. Change it.
*   The data folder holds all private keys. Keep its backups safe.

# Development

```bash
python3 -m unittest discover tests
```

The fork's features are in `web-ui/stats.py` (traffic), `netinfo.py` (connections), `auth.py` (sign-in) and `updates.py`, with small hooks in `app.py`, so changes from the original stay easy to merge.
