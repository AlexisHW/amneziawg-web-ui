# CHANGELOG
## Version 2.0.0
First version of the [teloid/amneziawg-server](https://github.com/teloid/amneziawg-server) fork, based on 1.10.1.

### New Features
- Online status per client and server.
- Traffic totals and history are stored and survive restarts. Graphs for 1 hour, 24 hours, 7 days and 30 days, and current speeds.
- Client details with address, provider, recent addresses, and a check for CGNAT, latency and device type.
- Sign-in page that stays signed in for 90 days (`SESSION_DAYS`) instead of the browser's password prompt. Basic auth still works for scripts.
- The panel reports new amneziawg-go and amneziawg-tools versions. `update.sh` installs them and rolls back if the panel does not come up.
- New interface with light and dark theme that works on phones. It no longer loads anything from other sites.
- `docker-compose.yml` with settings in `.env`.

### Changed
- **Received and sent are now from the client's side**, in the panel and in the API.
- amneziawg-go v3.1.20261221 and amneziawg-tools v3.1.20260812. The versions are pinned, so a build is repeatable.
- Live updates over the websocket now require being signed in.

## Version 1.10.1
### New Features
- Added an optional static HTTPS stub page on TCP port 443, enabled with `ENABLE_443_STUB=true` (check [README.md](README.md)).
- The stub reuses the Let's Encrypt certificate when available and falls back to a self-signed certificate generated at startup.
- Added a neutral content static `config/stub/index.html` landing page.
- Added an optional client comment field and made client names editable from the `Edit` dialog. Renaming updates server and suspended config markers and generated client configs; comments are preserved in exports/imports.

### Fix
- Imported servers now keep the exported `auto_start` setting instead of always disabling it.

## Version 1.10.0
### Upgrade
- Base image version bumped to Alpine 3.24 with the latest nginx 1.30.8 (with protection against nginx2root CVE) and OpenSSL 3.5.9 (brings X25519MLKEM768 TLS 1.3 support). No changes in the app behavior are expected.

## Version 1.9.3
### New Features
- Added support of access to the app backend from external reverse proxy. This implies exposing of backend 5000 port, so requires limiting access by source IP.
Use can use either internal nginx or external reverse proxy.
> Two new variables introduced for external reverse proxy: `WEB_UI_HOST` and `WEB_UI_ALLOWED_SUBNETS`. Check [README.md](README.md).

When set, the real client IP is taken from X-Real-IP / X-Forwarded-For, falling back to REMOTE_ADDR for direct connections.

> Use with caution! Don't set `WEB_UI_ALLOWED_SUBNETS = 127.0.0.1/32` because VPN clients in the same container will pass through.
> If you publish port 5000 outside the container, it's advised to set `WEB_UI_HOST = 0.0.0.0` but limit port publishing to the interface/subnet(s) on te same host or inside your local network!

## Version 1.9.2
### New Features
- Added DisableCookies param support. (#95)
> If the setting is enabled on the server level, it's applied to all clients and to the server config.
> If it's applied on the client config level - it's applied only to a single client. Client can override server setting.
- New endpoint for DisableCookies management per client.

### Improvements
- Server blocks can be collapsed. You can click on the server name or an arrow on the right side.
- Small download client config separate button added.
- Some UI improvements: fields formatting in server modals.
- RandomTrailers values are now set to on/off instead of 1/0 and checkbox is unticked by default.

### Fix
- Logic of S3-S4 fields show/hide updated. (#93)
- S1-S4 values generator now suggests values only >12.
- Public IP/Endpoint now shows the custom value if set at server creation, otherwise detected Public IP

## Version 1.9.1
### New Features
- Added Export and import of the whole instance, server or a client. You can use it to backup server or to transfer configurations to another instance.
> When transferring to another instance ports and IP subnets are preserved and have match on the source and destination.
- New endpoints. Check [README.md](README.md).
### Improvements
- Removed `Download` button to save space on the main page as it duplicates functionality in the Config client modal page.
- Renamed QR code button to `Config` which makes more sense.
### Fix
- Fixed an issue when connected clients could access API without authentication (#84).

## Version 1.9.0
### New Features
- AWG 3.1 support (#76)

> You have to create a new server to use this functionality.

In AWG 3.1 these four parameters accept either a single fixed integer or a randomized numeric range specified as min-max.
They are local "client-side" parameters—meaning they do not have to match on both ends of the tunnel. Each side selects a random number from the specified range whenever it runs its timer, effectively disrupting statistical behavior tracking by Deep Packet Inspection (DPI).

The technically allowed syntax types and recommended operational values for each parameter are detailed below:

1. **ContentPaddingAddition**
This parameter inserts random null bytes directly into the open-text transport payload before encryption to obscure predictable packet sizes.
  - Allowed Data Type: `uint16`, range (accepts values from 0 to 65535).
  - Operational Maximum: It automatically clips to your configured MTU. If a random padding value would push the packet over the MTU size, AWG truncates it to prevent packet fragmentation.
  Recommended Values: 10-100 or 20-50.
  - Zero Behavior: Setting it to 0 falls back to the native WireGuard behavior, which pads all payload data exactly to multiples of 16 bytes.
2. **RekeyAfterTime** Controls how long a session key remains valid before the protocol initiates a fresh cryptographic handshake.
  - Allowed Data Type: `uint32`, range (measured in seconds).
  - Vanilla WireGuard Default: Hardcoded strictly at exactly 120 seconds.
  - Recommended Values: 100-120 (to closely mimic standard behavior while varying the timing) or a broader range like 600-1800 (10 to 30 minutes) to drastically reduce handshake visibility on heavily throttled networks.
3. **RekeyTimeout** The duration the protocol waits for a response after sending a handshake initiation packet before giving up and trying again.
  - Allowed Data Type: `uint32`, range (measured in seconds).
  - Vanilla WireGuard Default: Hardcoded strictly at exactly 5 seconds.
  - Recommended Values: 3-7 or 5-15. Giving it a range prevents DPI from flagging a rigid re-transmission cycle if your first handshake packet gets dropped or throttled.
4. **KeepaliveTimeout** The interval of network inactivity required before a peer automatically transmits an empty "keepalive" packet to hold firewalls and NAT mappings open.
  - Allowed Data Type: uint32, range (measured in seconds).
  - Vanilla WireGuard Default: Triggered by the PersistentKeepalive parameter (typically fixed at 25 seconds).
  - Recommended Values: 5-15 or 20-40.

Additionally int setting **RandomTrailers** (1 = Enable, 0 = Disable) fills remaining space up to MTU with random bytes.

####  Critical Requirements for Your Config
Once you generate the key and paste it into `HeaderProtectionKey` = ..., ensure your configuration meets these strict rules:
- Both Sides Must Match: The exact same HeaderProtectionKey string must be present in both the server's [Interface] section and the client's [Interface] section.
- Padding Rule (S1-S4): When header protection is active, you must set the packet padding values (S1, S2, S3, and S4) to at least 12. If any of these values are missing or lower than 12, the tunnel will throw an Invalid argument error or silently drop all traffic.

## Version 1.8.5
### Fix
- Fix an issue when QR code modal is not opened if there is an apostrophe in the client name (#64)
### Improvements
- Minor code cleanup
- Add client name special symbols escape

## Version 1.8.4
### Improvements
- QR code picture is saved with both client and server names in the file name (#71)
### New Features
- Dark theme added (#62)
- Container uptime is displayed in top status bar
- Version is displayed in the footer. Value comes from Dockerfile APP_VERSION
- Favicon was added (#68)

## Version 1.8.3
### Improvements
- Show suspend date near client name on the main page. If no suspend date set - nothing is displayed.
### New Features
- Allow to set and edit AllowedIPs for a client
- Allow to set server endpoint to a DNS name or custom IP at server creation

## Version 1.8.2
### New Features
- Display server RX/TX traffic from server interface (ifconfig). It can slightly differ from the traffic amount provided by awg which shows peer traffic. Auto-updated every 5 secs via Websocket.
- UI improved: nginx and server logs are now shown in UI. Last 100 lines of every log is shown. Use `Reload` button re-read the log from server.

## Version 1.8.1
### Fix
- Fix client keys generation

## Version 1.8.0
### Improvements
- Switch docker build to source packages instead of ready go-image. ***Potentially*** can be a **BREAKING CHANGE**
- Add ARM64 build support (ready ARM64 docker image is not provided in DockerHub)
### Fix
- Fix an issue when preshared key is not properly generated

## Version 1.7.2
### Fix
- Client was not properly added when server obfuscation disabled

## Version 1.7.1
### New Features
- Client creation date is displayed in Edit client and QR code views.
- Support for Scheduled clients suspension
> [!NOTE]
> When suspend date is removed (cleaned) client is NOT reactivated automatically. This is done on purpose - use manual activation.
> When client is auto-suspended by schedule it's state is not auto refreshed in the UI. Refresh the page manually.
- Support for IPv6 in client routing AllowedIPs.

## Version 1.7.0
### New Features
- Support for client suspend and reactivate

### Technical details
- Added new API endpoints `/suspend` and `/activate`
- Suspended client configs are stored in `/etc/amnezia/amneziawg/suspended/` as `{client_id}.conf`
- Main JSON config maintains client records with updated status
- Live server config is updated immediately, removing/adding the peer block

## Version 1.6.4
### Fix
- Fixed full server config is not displayed if there are cyrillic letters in the server name

## Version 1.6.3
### Improvements
- Allow use of ranges in H1-H4 input fields
- Hide possibility to edit client name in client edit mode to avoid confusions.This functionality is not supported.

## Version 1.6.2
### Improvement
- Added conditional check if LE SSL config is already included. May be useful when container is stopped and restarted without recreation.

## Version 1.6.1
### Fix
- Fixed an issue for previously used client IPs of deleted clients are not properly assigned.

## Version 1.6.0
### New Features
- AmneziaWG 2.0 support (added parameters S3 and S4)


AWG 2.0 is **not compatible** with older versions, so to enable it, you have to recreate server and regenerate clients.

Previously created servers running on the updated app image **are not affected** and continue working in the `1.0/1.5` mode.

You have to use AmneziaVPN `4.8.12.7` client or newer or AmneziaWG `1.1.4` and newer to support AWG 2.0.

#### Technical info
In WireGuard, the Init packet is exactly 148 bytes, Response is 92 bytes, Cookie is 64 bytes, and Data has variable size (payload). AmneziaWG adds pseudorandom prefixes S1, S2, S3, and S4 (0 to 32/64 bytes) accordingly:

```
len(init) = 148 + random(0..S1)
len(resp) = 92 + random(0..S2)
len(cookie) = 64 + random(0..S3)
len(data) = payload + random(0..S4)
```

In WireGuard, Cookie Reply messages are used when the server is under load and issues cookie challenges (DoS mitigation). AmneziaWG obfuscates these packets like the other message types: the 32-bit message type is replaced with the configured magic header H3 (a value selected from the configured range), and then a random-length padding prefix of 0..S3 bytes is prepended (so the packet size becomes 64 + random(0..S3)).

With all parameters set to zero, behavior defaults to standard WireGuard — facilitating a smooth migration.

## Version 1.5.2
### Improvements
- UI was updated for a compact view.
- Create Test server button removed

## Version 1.5.1
### New Features
- For each client traffic, remote endpoint and last handshake time is displayed. Data is auto-refreshed every 5 seconds without API requests.

### Fix
- Fixed websocket polling issue with custom ports

## Version 1.5.0 - AWG 1.5 support
### New Features

- Added capability to configure I1-I5 settings for existing and new clients. This is a client-only configuration. In case awg 1.5 support is enabled but I-values are not provided, then only I1 default setting is applied which is recommended by AWG developers.

## Version 1.4.1 - IP range support
### New Features

- Now it's possible to limit connections to the web server with a IP range(s). Connections from the not allowed IP address will immediately get 403 reply.

## Version 1.4.0 - SSL support
### New Features

- SSL certificate generation at start and regular renewal support. Check [README.md](README.md).
- iptables-legacy support: if nft-iptables are not detected on host, then legacy iptables-legacy is set as default for running iptables command.

## Version 1.3.2 - obfuscation adjustment
### Fix
Minor fixes for generation of obfuscations params.
Adjusted default MTU.

### Improvement
Now Jmin and Jmax can be set manually in the valid ranges.
Improved params generation validation.


## Version 1.3.1 - healthcheck
### Fix
Fixed healthcheck on custom port. Added `/status` endpoint for health check.

## Version 1.3.0 - Client traffic
### New Features
Enables monitoring of per-client traffic statistics on a given server and displays the current traffic usage in the UI. After server is stopped the data on the network adapters is reset.

- Backend: Added `get_traffic_for_server` method to parse `awg show <interface>` output and map traffic to clients by public key.
- Backend: Added `/api/servers/<server_id>/traffic` endpoint returning traffic info JSON.
- Frontend: Modified `loadServerClients` to fetch traffic and pass it to renderServerClients.
- Frontend: Updated `renderServerClients` to display received and sent traffic per client below client IP.

### API Endpoints Added

#### `/api/servers/<server_id>/traffic`
**Method**: GET<br>
**Description**: This endpoint returns traffic statistics for all clients connected to a specified server.<br>
**Response Format**:
```json
{
  "clientA": {
    "received": "2.45 MiB",
    "sent": "5.12 MiB"
  },
  "clientB": {
    "received": "0 B",
    "sent": "0 B"
  }
}
```
If the server is not found or no traffic data is available, the endpoint returns:
```json
{
  "error": "Server not found or no traffic data"
}
```
with HTTP status code 404.


## Version 1.2.0 - QR Code Feature Release

### New Features
- **QR Code Generation**: Added QR code support for client configurations
- **Clean Config Format**: Implemented clean config generation without comments for QR codes
- **Dual Config Views**: Toggle between clean (QR-ready) and full (with comments) config views
- **QR Code Download**: Export QR codes as PNG images
- **Enhanced UI**: Improved modal design with better layout and responsive design
- **Configuration Toggle**: Switch between clean and full configuration views

### API Endpoints Added

#### 1. `/api/servers/<server_id>/clients/<client_id>/config-both`
**Method**: GET<br>
**Description**: Returns both clean (without comments) and full (with comments) client configurations in a single request<br>
**Response Format**:
```json
{
  "server_id": "abc123",
  "client_id": "xyz789",
  "client_name": "Client Name",
  "clean_config": "[Interface]\nPrivateKey = ...",
  "full_config": "# AmneziaWG Client Configuration\n[Interface]\n...",
  "clean_length": 450,
  "full_length": 600
}
```
**Purpose**: Optimized endpoint for QR code generation that returns both versions to reduce API calls

#### 2. Enhanced `/api/servers/<server_id>/clients/<client_id>/config`
**Method**: GET<br>
**Description**: Now serves clean configuration (without comments) for direct download<br>
**Response**: `text/plain` WireGuard configuration file<br>
**Changes**: Updated to use the unified `generate_wireguard_client_config()` function with `include_comments=True` parameter

### Client Configuration Endpoints

| Endpoint | Method | Description | Response Format |
|----------|--------|-------------|-----------------|
| `/api/servers/<server_id>/clients/<client_id>/config` | GET | Download client config (with comments) | `text/plain` (.conf file) |
| `/api/servers/<server_id>/clients/<client_id>/config-both` | GET | Get both clean and full configs | JSON with `clean_config` and `full_config` |
| `/api/servers/<server_id>/clients/<client_id>` | DELETE | Delete client | JSON status |

### Server Configuration Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/servers/<server_id>/info` | GET | Get server info with config preview |
| `/api/servers/<server_id>/config` | GET | Get raw server config |
| `/api/servers/<server_id>/config/download` | GET | Download server config file |

### Improvements:
- socket.io connection improvements on custom ports

## Version 1.1.1
Fix:
* clients are not applied to the running server when added without restart.
* clients are not properly removed from server config when removed from the app

## Version 1.1
Add: nginx basic auth support

## Version 1.0
Initial release