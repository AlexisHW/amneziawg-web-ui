"""Traffic totals, online status and history, kept across restarts.

The AWG daemon counts bytes from zero each time its interface comes up. This module
samples those counters, adds up the differences and stores them in SQLite in the data
volume. Everything here is from the client's side: `down` is what the client downloaded.
"""
import os
import sqlite3
import threading
import time

ONLINE_WINDOW = 120        # clients send a keepalive every 25 s, so this is ~5 missed
FLUSH_INTERVAL = 60        # at most this much history is lost on a power cut
RETENTION = {60: 3 * 3600, 300: 2 * 86400, 3600: 400 * 86400}   # bucket size -> kept for
ENDPOINTS_KEPT = 90 * 86400
RANGES = {                 # range -> (span, bucket size read, step returned)
    '1h': (3600, 60, 60),
    '24h': (86400, 300, 900),
    '7d': (7 * 86400, 3600, 3600),
    '30d': (30 * 86400, 3600, 6 * 3600),
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS totals (
    client_id TEXT PRIMARY KEY,
    server_id TEXT NOT NULL,
    down INTEGER NOT NULL,
    up INTEGER NOT NULL,
    raw_down INTEGER NOT NULL,
    raw_up INTEGER NOT NULL,
    epoch TEXT NOT NULL,
    last_seen REAL
);
CREATE TABLE IF NOT EXISTS buckets (
    size INTEGER NOT NULL,
    t INTEGER NOT NULL,
    client_id TEXT NOT NULL,
    server_id TEXT NOT NULL,
    down INTEGER NOT NULL,
    up INTEGER NOT NULL,
    PRIMARY KEY (size, t, client_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS endpoints (
    client_id TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    first_seen REAL NOT NULL,
    last_seen REAL NOT NULL,
    PRIMARY KEY (client_id, endpoint)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""


def human_bytes(n):
    for unit in ('B', 'KB', 'MB', 'GB'):
        if n < 1000:
            return f'{n:.0f} {unit}' if unit == 'B' else f'{n:.2f} {unit}'
        n /= 1000
    return f'{n:.2f} TB'


def human_age(epoch, now=None):
    if not epoch:
        return 'Never'
    age = max(0, int((now or time.time()) - epoch))
    for size, name in ((86400, 'day'), (3600, 'hour'), (60, 'minute')):
        if age >= size:
            n = age // size
            return f"{n} {name}{'s' if n != 1 else ''} ago"
    return f'{age} seconds ago'


def interface_epoch(interface):
    """Changes whenever the interface was recreated, i.e. its counters restarted at zero."""
    try:
        with open('/proc/sys/kernel/random/boot_id') as f:
            boot = f.read().strip()
        with open('/proc/1/stat') as f:
            container_start = f.read().rsplit(')', 1)[1].split()[19]
        with open(f'/sys/class/net/{interface}/ifindex') as f:
            index = f.read().strip()
        return f'{boot}:{container_start}:{index}'
    except OSError:
        return ''


def parse_dump(text):
    """Parse the peers of `awg show <interface> dump` (the first line is the interface)."""
    peers = {}
    for line in text.splitlines()[1:]:
        fields = line.split('\t')
        if len(fields) < 8:
            continue
        peers[fields[0]] = {
            'endpoint': '' if fields[2] == '(none)' else fields[2],
            'handshake': int(fields[4]),
            'up': int(fields[5]),      # received by the server
            'down': int(fields[6]),    # sent by the server
        }
    return peers


class TrafficStats:
    def __init__(self, db_path, dump, epoch=interface_epoch):
        self._dump = dump
        self._epoch = epoch
        self._lock = threading.Lock()
        self._db = sqlite3.connect(db_path, check_same_thread=False)
        self._db.executescript(SCHEMA)
        os.chmod(db_path, 0o600)
        self._db.execute("INSERT OR IGNORE INTO meta VALUES ('since', ?)", (str(int(time.time())),))
        self._db.commit()
        self.since = int(self._db.execute("SELECT value FROM meta WHERE key='since'").fetchone()[0])
        self._totals = {
            row[0]: dict(zip(('server_id', 'down', 'up', 'raw_down', 'raw_up', 'epoch', 'last_seen'), row[1:]))
            for row in self._db.execute('SELECT * FROM totals')
        }
        self._pending = {}
        self._endpoints = {}      # (client, address) -> [first seen, last seen], not yet stored
        self._last_flush = time.time()
        self._last_sample = {}
        self.snapshot = {}

    # ---- sampling ----

    def sample(self, servers):
        """Read every interface once and refresh the snapshot the page is fed from."""
        with self._lock:
            now = time.time()
            snapshot = {}
            known = set()
            for server in list(servers):
                known.update(c['id'] for c in server['clients'])
                snapshot[server['id']] = self._sample_server(server, now)
            for client_id in set(self._totals) - known:
                del self._totals[client_id]
                self._db.execute('DELETE FROM totals WHERE client_id = ?', (client_id,))
                self._db.execute('DELETE FROM endpoints WHERE client_id = ?', (client_id,))
            self.snapshot = snapshot
            if now - self._last_flush >= FLUSH_INTERVAL:
                self._flush(now)
            return snapshot

    def _sample_server(self, server, now):
        text = self._dump(server['interface'])
        peers = parse_dump(text) if text else {}
        epoch = self._epoch(server['interface']) if text else ''
        elapsed = now - self._last_sample.get(server['id'], now)
        if text:
            self._last_sample[server['id']] = now
        else:
            self._last_sample.pop(server['id'], None)

        result = {}
        for client in list(server['clients']):
            peer = peers.get(client['client_public_key'])
            total = self._totals.get(client['id'])
            down = up = 0
            if total is None:
                # First sight: take over what the daemon counted so far as the starting
                # total, without a spike in the history.
                total = self._totals[client['id']] = {
                    'server_id': server['id'],
                    'down': peer['down'] if peer else 0, 'up': peer['up'] if peer else 0,
                    'raw_down': peer['down'] if peer else 0, 'raw_up': peer['up'] if peer else 0,
                    'epoch': epoch, 'last_seen': (peer['handshake'] or None) if peer else None,
                }
            elif peer:
                restarted = total['epoch'] != epoch or peer['down'] < total['raw_down'] or peer['up'] < total['raw_up']
                down = peer['down'] - (0 if restarted else total['raw_down'])
                up = peer['up'] - (0 if restarted else total['raw_up'])
                total.update(raw_down=peer['down'], raw_up=peer['up'], epoch=epoch)
                total['down'] += down
                total['up'] += up
                if up > 0:
                    total['last_seen'] = now
                if down or up:
                    self._add_to_buckets(client['id'], server['id'], now, down, up)
            elif text:
                # Suspended: the daemon forgot the peer and will count from zero again.
                total.update(raw_down=0, raw_up=0, epoch=epoch)

            handshake = peer['handshake'] if peer else 0
            if peer and peer['endpoint'] and (up > 0 or handshake):
                seen_at = now if up > 0 else handshake
                entry = self._endpoints.setdefault((client['id'], peer['endpoint']), [seen_at, seen_at])
                entry[1] = max(entry[1], seen_at)
            seen = max(total['last_seen'] or 0, handshake)
            result[client['id']] = {
                'online': bool(peer) and now - seen < ONLINE_WINDOW,
                'last_seen': seen or None,
                'last_handshake': human_age(handshake, now),
                'last_handshake_at': handshake or None,
                'endpoint': peer['endpoint'] if peer else '',
                'received_bytes': total['down'],
                'sent_bytes': total['up'],
                'received': human_bytes(total['down']),
                'sent': human_bytes(total['up']),
                'rate_down': round(down * 8 / elapsed) if elapsed > 0 else 0,
                'rate_up': round(up * 8 / elapsed) if elapsed > 0 else 0,
            }
        return result

    def _add_to_buckets(self, client_id, server_id, now, down, up):
        for size in RETENTION:
            key = (size, int(now // size * size), client_id, server_id)
            entry = self._pending.setdefault(key, [0, 0])
            entry[0] += down
            entry[1] += up

    # ---- storage ----

    def _flush(self, now):
        with self._db:
            self._db.executemany(
                'INSERT OR REPLACE INTO totals VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                [(cid, t['server_id'], t['down'], t['up'], t['raw_down'], t['raw_up'], t['epoch'], t['last_seen'])
                 for cid, t in self._totals.items()])
            self._db.executemany(
                'INSERT INTO buckets VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (size, t, client_id) '
                'DO UPDATE SET down = down + excluded.down, up = up + excluded.up',
                [(size, t, cid, sid, down, up) for (size, t, cid, sid), (down, up) in self._pending.items()])
            self._db.executemany(
                'INSERT INTO endpoints VALUES (?, ?, ?, ?) ON CONFLICT (client_id, endpoint) '
                'DO UPDATE SET last_seen = max(last_seen, excluded.last_seen)',
                [(cid, endpoint, first, last) for (cid, endpoint), (first, last) in self._endpoints.items()])
            self._db.execute('DELETE FROM endpoints WHERE last_seen < ?', (now - ENDPOINTS_KEPT,))
            for size, keep in RETENTION.items():
                self._db.execute('DELETE FROM buckets WHERE size = ? AND t < ?', (size, now - keep))
        self._pending.clear()
        self._endpoints.clear()
        self._last_flush = now

    def close(self, servers):
        """Last sample and save on shutdown. Skipped if a sample is already running."""
        if not self._lock.acquire(timeout=2):
            return
        try:
            now = time.time()
            for server in servers:
                self._sample_server(server, now)
            self._flush(now)
            self._db.close()
        finally:
            self._lock.release()

    # ---- history ----

    def endpoints(self, client_id):
        """Addresses a client connected from in the last 90 days, newest first."""
        with self._lock:
            self._flush(time.time())
            return self._db.execute('SELECT endpoint, first_seen, last_seen FROM endpoints WHERE client_id = ? '
                                    'ORDER BY last_seen DESC', (client_id,)).fetchall()

    def history(self, range_name, server_id=None, client_id=None):
        """Bytes per step, oldest first. Steps before counting began are None."""
        span, size, step = RANGES[range_name]
        now = time.time()
        end = int(now // step * step)
        start = end - span + step
        where, args = 'size = ? AND t >= ?', [size, start]
        for column, value in (('server_id', server_id), ('client_id', client_id)):
            if value:
                where += f' AND {column} = ?'
                args.append(value)

        with self._lock:
            self._flush(now)
            rows = self._db.execute(f'SELECT t, client_id, down, up FROM buckets WHERE {where}', args).fetchall()

        points = {t: [0, 0] for t in range(start, end + step, step)}
        clients = {}
        for t, cid, down, up in rows:
            for entry in (points[t // step * step], clients.setdefault(cid, [0, 0])):
                entry[0] += down
                entry[1] += up
        return {
            'range': range_name,
            'step': step,
            'now': int(now),
            'since': self.since,
            'points': [[t, None, None] if t + step <= self.since else [t, *points[t]] for t in sorted(points)],
            'clients': clients,
        }
