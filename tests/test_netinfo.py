"""Run with: python3 -m unittest discover tests"""
import os
import socket
import struct
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'web-ui'))
import netinfo

IP = '5.6.7.8'


def ip_header(src, dst, proto):
    return struct.pack('!BBHHHBBH', 0x45, 0, 0, 0, 0, 64, proto, 0) + socket.inet_aton(src) + socket.inet_aton(dst)


def measured(owner=None, path=(), pings=()):
    return {'owner': owner and {'hop': owner[0], 'ms': owner[1]}, 'pings': list(pings),
            'path': [{'hop': h, 'ip': ip, 'ms': ms} for h, ip, ms in path]}


class NetinfoTest(unittest.TestCase):
    def verdict(self, **m):
        return netinfo.judge(IP, measured(**m))[0]

    def test_endpoints(self):
        self.assertEqual(netinfo.split_endpoint('203.0.113.71:60861'), ('203.0.113.71', 60861))
        self.assertEqual(netinfo.split_endpoint('[2001:db8::1]:51820'), ('2001:db8::1', 51820))
        self.assertEqual(netinfo.split_endpoint(''), ('', 0))

    def test_checksum_of_a_valid_packet_is_zero(self):
        self.assertEqual(netinfo.checksum(netinfo.echo_packet(7, 9)), 0)

    def test_parses_echo_reply(self):
        packet = ip_header(IP, '10.0.0.1', 1) + struct.pack('!BBHHH', 0, 0, 0, 77, 5)
        self.assertEqual(netinfo.parse_icmp(packet), (IP, 'reply', 'echo', 77, 5))

    def test_parses_expired_udp(self):
        probe = netinfo.udp_packet('10.0.0.1', IP, 51826, 60861, 9, 49)
        packet = ip_header('100.64.0.1', '10.0.0.1', 1) + struct.pack('!BBHHH', 11, 0, 0, 0, 0) + probe[:28]
        self.assertEqual(netinfo.parse_icmp(packet), ('100.64.0.1', 'expired', 'udp', 51826, 49))

    def test_ignores_short_and_unrelated_packets(self):
        self.assertIsNone(netinfo.parse_icmp(ip_header(IP, IP, 1)))
        self.assertIsNone(netinfo.parse_icmp(ip_header(IP, IP, 1) + struct.pack('!BBHHH', 3, 3, 0, 0, 0)))
        self.assertIsNone(netinfo.parse_icmp(ip_header(IP, IP, 1) + struct.pack('!BBHHH', 11, 0, 0, 0, 0) + b'E' * 10))

    def syn(self, options, ttl=64, flags=2, src='10.0.0.2'):
        options += b'\0' * (-len(options) % 4)
        header = bytearray(ip_header(src, IP, 6))
        header[8] = ttl
        return bytes(header) + struct.pack('!HHIIBBHHH', 5000, 443, 1, 0, (5 + len(options) // 4) << 4, flags, 65535, 0, 0) + options

    def test_recognises_systems_by_their_syn(self):
        mss, scale, sack, stamp = b'\2\4\5\0', b'\3\3\6', b'\4\2', b'\x08\x0a' + b'\0' * 8
        linux, apple = mss + sack + stamp + b'\1' + scale, mss + b'\1' + scale + b'\1\1' + stamp + sack
        windows = mss + b'\1' + scale + b'\1\1' + sack
        see = lambda *a, **k: netinfo.system_from_syn(self.syn(*a, **k), '10.0.0.2')
        self.assertEqual((see(linux), see(apple), see(windows, 128)), ('linux', 'apple', 'windows'))
        self.assertIsNone(see(linux, flags=0x12))
        self.assertIsNone(see(linux, src='10.0.0.3'))
        self.assertIsNone(see(b'\2'))

    def test_falls_back_to_the_hop_counter(self):
        guess = lambda ttl, systems=(): netinfo.guess_system({'arrival_ttl': ttl, 'systems': list(systems)})
        self.assertEqual((guess(51), guess(113), guess(None)), ('other', 'windows', None))
        self.assertEqual(guess(51, ['linux', 'apple', 'apple']), 'apple')

    def test_verdicts(self):
        home = (10, IP, 40)
        self.assertEqual(self.verdict(owner=(10, 40), path=[home], pings=[43]), 'no')
        self.assertEqual(self.verdict(owner=(10, 40), path=[home, (11, '100.70.1.1', 41)]), 'yes')
        self.assertEqual(self.verdict(owner=(10, 40), path=[home, (11, IP, 49)]), 'likely')
        self.assertEqual(self.verdict(owner=(10, 40), path=[home, (11, IP, 40.6)]), 'possible')
        self.assertEqual(self.verdict(owner=(10, 40), path=[home], pings=[75, 90]), 'possible')
        self.assertEqual(self.verdict(path=[home], pings=[43]), 'unknown')
        self.assertEqual(self.verdict(), 'unknown')

    def test_provider_range_before_the_public_address_proves_nothing(self):
        self.assertEqual(self.verdict(owner=(10, 40), path=[(9, '100.70.1.1', 39), (10, IP, 40)], pings=[42]), 'no')

    def test_addresses_that_need_no_measurement(self):
        self.assertEqual(netinfo.probe('192.168.1.5', 1, 1, '10.0.0.2', 'wg')['verdict'], 'no')
        self.assertEqual(netinfo.probe('2a00::1', 1, 1, '10.0.0.2', 'wg')['verdict'], 'no')
        self.assertEqual(netinfo.probe('100.64.3.4', 1, 1, '10.0.0.2', 'wg')['verdict'], 'yes')


if __name__ == '__main__':
    unittest.main()
