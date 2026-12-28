"""What can be learned about a client's connection from the server's side.

`lookup` names the network behind an address. `probe` measures the path to a connected
client and looks for a second NAT behind its public address, which is what CGNAT is.

How the probe works: packets with a rising hop limit are sent from the VPN port to the
client's address and port, so they follow the client's own NAT mapping inwards. The router
where a packet runs out of hops reports it. With one home router, that router owns the
public address and nothing behind it answers. If a router *behind* the public address
answers, the address belongs to someone further out, usually the provider.

Meanwhile it looks at the headers of TCP connections the client opens, because each
operating system fills them in differently. Addresses and contents are not looked at.
"""
import ipaddress
import os
import re
import select
import socket
import struct
import threading
import time

MAX_HOPS = 30
CGNAT_RANGE = ipaddress.ip_network('100.64.0.0/10')   # reserved for providers, RFC 6598
ACCESS_LINE_MS = 3      # more delay than this between two routers: not in the same home
UDP_BASE = 40           # payload size encodes round and hop limit, NATs keep it intact
# How systems order the options of a TCP SYN: 2 size, 1 padding, 3 scaling, 4 SACK, 8 time
SYN_OPTIONS = {(2, 4, 8, 1, 3): 'linux', (2, 1, 3, 1, 1, 8, 4): 'apple', (2, 1, 3, 1, 1, 4): 'windows'}
MOBILE_NAME = re.compile(r'mobile|cellular|wireless|gprs|umts|\b[345]g\b|lte|wwan', re.I)
FIXED_NAME = re.compile(r'pppoe|ftt[hbx]|gpon|fib(er|re)|[avx]dsl|dsl|cable|broadband|docsis|home', re.I)
LOOKUP = os.getenv('IP_LOOKUP', 'true').lower() != 'false'

_cache = {}
_probe_lock = threading.Lock()


def split_endpoint(endpoint):
    host, _, port = (endpoint or '').rpartition(':')
    return host.strip('[]'), int(port) if port.isdigit() else 0


# ---- who owns the address ----

def _dns(name, kind):
    import dns.resolver
    try:
        answer = dns.resolver.resolve(name, kind, lifetime=3)
        return b''.join(answer[0].strings).decode() if kind == 'TXT' else str(answer[0]).rstrip('.')
    except Exception:
        return ''


def lookup(ip):
    """Provider and host name, over DNS. The provider query leaves out the last part of the address."""
    address = ipaddress.ip_address(ip)
    info = {'local': not address.is_global, 'hostname': '', 'provider': '', 'asn': '', 'country': '', 'line': ''}
    if info['local'] or not LOOKUP:
        return info
    if ip in _cache and time.time() - _cache[ip][0] < 86400:
        return _cache[ip][1]
    if address.version == 4:
        origin = '.'.join(['0', *reversed(ip.split('.')[:3])]) + '.origin.asn.cymru.com'
    else:
        nibbles = address.exploded.replace(':', '')[:12]
        origin = '.'.join(reversed(nibbles)) + '.origin6.asn.cymru.com'
    fields = [f.strip() for f in _dns(origin, 'TXT').split('|')]
    if len(fields) >= 3 and fields[0]:
        info['asn'], info['country'] = fields[0].split()[0], fields[2]
        name = _dns(f"AS{info['asn']}.asn.cymru.com", 'TXT').split('|')[-1].strip()
        info['provider'] = name.rsplit(',', 1)[0]
    info['hostname'] = _dns(address.reverse_pointer, 'PTR')
    names = f"{info['hostname']} {info['provider']}"
    info['line'] = 'mobile' if MOBILE_NAME.search(names) else 'fixed' if FIXED_NAME.search(info['hostname']) else ''
    if info['asn'] or info['hostname']:
        _cache[ip] = (time.time(), info)
    return info


# ---- packets ----

def checksum(data):
    if len(data) % 2:
        data += b'\0'
    total = sum(struct.unpack(f'!{len(data) // 2}H', data))
    while total >> 16:
        total = (total & 0xffff) + (total >> 16)
    return ~total & 0xffff


def echo_packet(ident, seq):
    head = struct.pack('!BBHHH', 8, 0, 0, ident, seq)
    data = b'\0' * 24
    return struct.pack('!BBHHH', 8, 0, checksum(head + data), ident, seq) + data


def udp_packet(src, dst, sport, dport, ttl, size):
    """A whole IPv4 packet with random content, which AmneziaWG ignores should it arrive."""
    data = os.urandom(size)
    length = 8 + size
    ends = socket.inet_aton(src) + socket.inet_aton(dst)
    udp = struct.pack('!HHHH', sport, dport, length, 0)
    udp = struct.pack('!HHHH', sport, dport, length, checksum(ends + struct.pack('!BBH', 0, 17, length) + udp + data) or 0xffff)
    return struct.pack('!BBHHHBBH', 0x45, 0, 20 + length, 0, 0, ttl, 17, 0) + ends + udp + data


def parse_icmp(packet):
    """-> (sender, 'reply' or 'expired', 'echo' or 'udp', id or source port, seq or payload size)"""
    start = (packet[0] & 15) * 4
    if len(packet) < start + 8:
        return None
    sender = socket.inet_ntoa(packet[12:16])
    kind = packet[start]
    if kind == 0:
        return (sender, 'reply', 'echo', *struct.unpack('!HH', packet[start + 4:start + 8]))
    if kind != 11:
        return None
    inner = packet[start + 8:]
    if len(inner) < 28:
        return None
    body = inner[(inner[0] & 15) * 4:]
    if len(body) < 8:
        return None
    if inner[9] == 1:
        return (sender, 'expired', 'echo', *struct.unpack('!HH', body[4:8]))
    if inner[9] == 17:
        sport, _, length = struct.unpack('!HHH', body[:6])
        return sender, 'expired', 'udp', sport, length - 8
    return None


def system_from_syn(packet, client_ip):
    """Which system family opened this TCP connection, or None if the packet is something else"""
    if len(packet) < 40 or packet[0] >> 4 != 4 or packet[9] != 6 or packet[12:16] != socket.inet_aton(client_ip):
        return None
    tcp = packet[(packet[0] & 15) * 4:]
    if len(tcp) < 20 or tcp[13] & 0x12 != 0x02:      # SYN without ACK
        return None
    options, kinds, i = tcp[20:(tcp[12] >> 4) * 4], [], 0
    while i < len(options) and options[i] != 0:
        kinds.append(options[i])
        i += 1 if options[i] == 1 else max(2, options[i + 1]) if i + 1 < len(options) else 1
    system = SYN_OPTIONS.get(tuple(kinds))
    return 'windows' if system and packet[8] > 64 else system


# ---- the measurement ----

def measure(ip, port, local_port, tunnel_ip, interface):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect((ip, port))
        source = s.getsockname()[0]
    icmp = socket.socket(socket.AF_INET, socket.SOCK_RAW, socket.IPPROTO_ICMP)
    out = socket.socket(socket.AF_INET, socket.SOCK_RAW, socket.IPPROTO_RAW)
    incoming = socket.socket(socket.AF_INET, socket.SOCK_RAW, socket.IPPROTO_UDP)
    tunnel = socket.socket(socket.AF_PACKET, socket.SOCK_DGRAM, socket.htons(0x0800))
    tunnel.bind((interface, 0x0800))
    systems = []
    path_id, tunnel_id = os.getpid() & 0x7fff, (os.getpid() & 0x7fff) | 0x8000
    sent, hops, pings, arrival_ttl = {}, {}, [], []
    owner = [None]     # nearest hop count at which the public address itself replied

    def handle_icmp(now):
        parsed = parse_icmp(icmp.recv(2048))
        if not parsed:
            return
        sender, what, proto, key, number = parsed
        if proto == 'echo' and key == tunnel_id and what == 'reply':
            if ('tunnel', number) in sent:
                pings.append((now - sent.pop(('tunnel', number))) * 1000)
            return
        if proto == 'echo' and key != path_id or proto == 'udp' and key != local_port:
            return
        if proto == 'udp':
            number -= UDP_BASE
        started = sent.get((proto, number))
        if started is None:
            return
        ttl, rtt = number % 32, (now - started) * 1000
        if what == 'reply':
            if sender == ip and (owner[0] is None or ttl <= owner[0]['hop']):
                rtt = min(rtt, owner[0]['ms']) if owner[0] and owner[0]['hop'] == ttl else rtt
                owner[0] = {'hop': ttl, 'ms': rtt}
            return
        hop = hops.setdefault((proto, ttl), {'hop': ttl, 'ip': sender, 'ms': rtt})
        hop['ms'] = min(hop['ms'], rtt)

    def listen(seconds):
        end = time.monotonic() + seconds
        while (left := end - time.monotonic()) > 0:
            for ready in select.select([icmp, incoming, tunnel], [], [], left)[0]:
                if ready is icmp:
                    handle_icmp(time.monotonic())
                elif ready is tunnel:
                    system = system_from_syn(tunnel.recv(120), tunnel_ip)
                    if system:
                        systems.append(system)
                else:
                    packet = incoming.recv(64)
                    if socket.inet_ntoa(packet[12:16]) == ip and struct.unpack('!H', packet[20:22])[0] == port:
                        arrival_ttl.append(packet[8])

    def send(sock, key, data, to, ttl=None):
        if ttl:
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_TTL, ttl)
        sent[key] = time.monotonic()
        try:
            sock.sendto(data, to)
        except OSError:
            sent.pop(key)

    try:
        for n in range(6):
            send(icmp, ('tunnel', n), echo_packet(tunnel_id, n), (tunnel_ip, 0), 64)
            listen(0.2)
        for attempt in range(2):
            for ttl in range(1, MAX_HOPS + 1):
                number = attempt * 32 + ttl
                send(icmp, ('echo', number), echo_packet(path_id, number), (ip, 0), ttl)
                listen(0.01)
            listen(0.8)
        # Past the public address a few hops are enough; the rest would only reach the client.
        last = min(MAX_HOPS, owner[0]['hop'] + 4) if owner[0] else MAX_HOPS
        for attempt in range(2):
            for ttl in range(1, last + 1):
                number = attempt * 32 + ttl
                send(out, ('udp', number), udp_packet(source, ip, local_port, port, ttl, UDP_BASE + number), (ip, 0))
                listen(0.01)
            listen(0.8)
    finally:
        for s in (icmp, out, incoming, tunnel):
            s.close()

    udp = {ttl: hop for (proto, ttl), hop in hops.items() if proto == 'udp'}
    echo = {ttl: hop for (proto, ttl), hop in hops.items() if proto == 'echo'}
    return {
        'path': [udp.get(ttl) or echo[ttl] for ttl in sorted({*udp, *echo})],
        'owner': owner[0],
        'pings': pings,
        'pings_sent': 6,
        'arrival_ttl': max(arrival_ttl) if arrival_ttl else None,
        'systems': systems,
    }


def judge(ip, m):
    """Turn a measurement into (verdict, reasons). Verdicts: yes, likely, possible, no, unknown."""
    owner = m['owner']
    reasons = []
    carrier = [h for h in m['path'] if ipaddress.ip_address(h['ip']) in CGNAT_RANGE and (owner is None or h['hop'] > owner['hop'])]
    if owner and carrier:
        return 'yes', [f"{carrier[0]['ip']} answered from behind the public address. That range is reserved for providers' CGNAT."]
    if owner:
        behind = [h for h in m['path'] if h['hop'] > owner['hop']]
        if behind:
            gap = behind[-1]['ms'] - owner['ms']
            count = 'Another router answers' if len(behind) == 1 else f'{len(behind)} more routers answer'
            reasons.append(f'{count} from behind the public address, {max(0, gap):.1f} ms further away.')
            if gap >= ACCESS_LINE_MS:
                return 'likely', reasons + ['That delay fits a provider line in between, so the public address sits at the provider.']
            return 'possible', reasons + ['It is very close to the first one, so this may also be two routers in the same home.']
        extra = min(m['pings']) - owner['ms'] if m['pings'] else 0
        if extra >= 15:
            return 'possible', [f'No second router answers, but the client is {extra:.0f} ms behind its public address. '
                                'That is typical for mobile networks, and also for slow Wi-Fi.']
        return 'no', ['The public address answers, and no other router shows up behind it. It most likely sits on the client\'s own router.']
    if any(h['ip'] == ip for h in m['path']):
        return 'unknown', ['A router with the public address is on the path but ignores pings, so it is unclear whether it is the client\'s own.']
    return 'unknown', ['The public address does not answer probes. Many providers and routers block them.']


def guess_system(m):
    """windows, apple, linux (includes Android), other (not Windows) or None"""
    if m['systems']:
        return max(set(m['systems']), key=m['systems'].count)
    # Without a new connection to look at, the packets themselves still tell Windows apart.
    ttl = m['arrival_ttl']
    return None if ttl is None else 'windows' if 64 < ttl <= 128 else 'other' if ttl <= 64 else None


def probe(ip, port, local_port, tunnel_ip, interface):
    address = ipaddress.ip_address(ip)
    if address.version == 6:
        return {'verdict': 'no', 'reasons': ['Connected over IPv6, where CGNAT is not used.'], 'path': []}
    if address in CGNAT_RANGE:
        return {'verdict': 'yes', 'reasons': [f'{ip} itself is in the range reserved for providers\' CGNAT.'], 'path': []}
    if address.is_private:
        return {'verdict': 'no', 'reasons': ['The client connects from a private network address, not over the internet.'], 'path': []}
    if not _probe_lock.acquire(timeout=15):
        raise RuntimeError('Another check is still running')
    try:
        m = measure(ip, port, local_port, tunnel_ip, interface)
    finally:
        _probe_lock.release()
    verdict, reasons = judge(ip, m)
    pings = m['pings']
    return {
        'verdict': verdict,
        'reasons': reasons,
        'path': [{**h, 'ms': round(h['ms'], 1)} for h in m['path']],
        'public_hop': m['owner'] and {'hop': m['owner']['hop'], 'ms': round(m['owner']['ms'], 1)},
        'latency_ms': round(sum(pings) / len(pings), 1) if pings else None,
        'loss_percent': round(100 * (1 - len(pings) / m['pings_sent'])),
        'arrival_ttl': m['arrival_ttl'],
        'system': guess_system(m),
    }
