"""Run with: python3 -m unittest discover tests"""
import os
import sys
import tempfile
import time
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'web-ui'))
import stats

SERVERS = [{'id': 's1', 'interface': 'wg-s1', 'clients': [{'id': 'c1', 'client_public_key': 'KEY1'}]}]


class TrafficStatsTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.now = time.time() // 3600 * 3600 + 1800
        self.peer = {'up': 0, 'down': 0, 'handshake': 0}
        self.epoch = 'boot1'
        clock = mock.patch.object(stats.time, 'time', lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)
        self.stats = self.open()

    def open(self):
        return stats.TrafficStats(os.path.join(self.dir.name, 't.db'), self.dump, lambda _: self.epoch)

    def dump(self, _interface):
        if self.peer is None:
            return 'interface line\n'
        p = self.peer
        return f"interface line\nKEY1\tpsk\t1.2.3.4:5\t10.0.0.2/32\t{p['handshake']}\t{p['up']}\t{p['down']}\toff\n"

    def sample(self, seconds=5, **peer):
        self.now += seconds
        if peer:
            self.peer = {**(self.peer or {'handshake': 0}), **peer}
        return self.stats.sample(SERVERS)['s1']['c1']

    def test_direction_and_rate_are_the_clients(self):
        self.sample()
        c = self.sample(seconds=5, up=1000, down=50000)
        self.assertEqual((c['received_bytes'], c['sent_bytes']), (50000, 1000))
        self.assertEqual((c['rate_down'], c['rate_up']), (80000, 1600))

    def test_totals_survive_a_restart_with_reset_counters(self):
        self.sample()
        self.sample(up=100, down=1000)
        self.stats.close(SERVERS)
        self.epoch = 'boot2'
        self.stats = self.open()
        c = self.sample(up=7, down=70)
        self.assertEqual((c['received_bytes'], c['sent_bytes']), (1070, 107))

    def test_restart_is_noticed_even_when_counters_already_passed_the_old_value(self):
        self.sample()
        self.sample(up=100, down=1000)
        self.stats.close(SERVERS)
        self.epoch = 'boot2'
        self.stats = self.open()
        self.assertEqual(self.sample(up=500, down=5000)['received_bytes'], 6000)

    def test_panel_restart_alone_does_not_double_count(self):
        self.sample()
        self.sample(up=100, down=1000)
        self.stats.close(SERVERS)
        self.stats = self.open()
        self.assertEqual(self.sample(up=150, down=1500)['received_bytes'], 1500)

    def test_suspended_client_keeps_its_total(self):
        self.sample()
        self.sample(up=100, down=1000)
        self.peer = None
        c = self.sample()
        self.assertEqual((c['received_bytes'], c['online']), (1000, False))
        self.assertEqual(self.sample(up=5, down=2000, handshake=0)['received_bytes'], 3000)

    def test_online_follows_received_data_not_handshake_age(self):
        self.sample()
        c = self.sample(up=32, handshake=int(self.now) - 1200)
        self.assertTrue(c['online'])
        self.assertTrue(self.sample(seconds=60)['online'])
        self.assertFalse(self.sample(seconds=61)['online'])
        # The server sending into the void does not make a client online.
        self.assertFalse(self.sample(down=9999)['online'])

    def test_first_sight_of_old_counters_is_a_total_but_not_history(self):
        self.sample(up=10**9, down=10**12)
        c = self.sample(up=10**9 + 1, down=10**12 + 2)
        self.assertEqual(c['received_bytes'], 10**12 + 2)
        history = self.stats.history('24h')
        self.assertEqual(sum(p[1] or 0 for p in history['points']), 2)

    def test_every_range_adds_up_and_filters(self):
        self.sample()
        self.sample(up=3, down=4)
        for name, (span, _, step) in stats.RANGES.items():
            history = self.stats.history(name)
            self.assertEqual(sum(p[1] or 0 for p in history['points']), 4, name)
            self.assertEqual(history['clients'], {'c1': [4, 3]}, name)
            self.assertEqual(len(history['points']), span // step, name)
            self.assertIsNone(history['points'][0][1], name)
        self.assertEqual(self.stats.history('1h', client_id='other')['clients'], {})

    def test_deleted_client_leaves_totals_but_stays_in_history(self):
        self.sample()
        self.sample(up=3, down=4)
        self.stats.sample([{**SERVERS[0], 'clients': []}])
        self.stats.close([])
        self.stats = self.open()
        self.assertNotIn('c1', self.stats._totals)


    def test_addresses_are_remembered_and_forgotten_with_the_client(self):
        self.sample(up=0, down=0)
        self.sample(up=10, down=10)
        self.stats._flush(self.now)
        self.stats = self.open()
        self.sample(up=20, down=20)
        [(endpoint, first, last)] = self.stats.endpoints('c1')
        self.assertEqual((endpoint, last - first), ('1.2.3.4:5', 5))
        self.stats.sample([{**SERVERS[0], 'clients': []}])
        self.assertEqual(self.stats.endpoints('c1'), [])


if __name__ == '__main__':
    unittest.main()
