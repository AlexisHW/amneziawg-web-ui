"""Tells the panel when AmneziaWG itself has a newer version than this image was built with.

The projects publish tags, not GitHub releases, so tags are what is compared.
"""
import os
import re
import subprocess
import threading
import time

import requests

ENABLED = os.getenv('UPDATE_CHECK', 'true').lower() == 'true'
CHECK_INTERVAL = 24 * 3600
RETRY_INTERVAL = 3600
COMPONENTS = {
    'amneziawg-go': ['amneziawg-go', '--version'],
    'amneziawg-tools': ['awg', '--version'],
}
VERSION = re.compile(r'v(\d+)\.(\d+)\.(\d+)')


def parse_version(text):
    match = VERSION.search(text or '')
    return tuple(int(n) for n in match.groups()) if match else None


def _github(path):
    response = requests.get(f'https://api.github.com/repos/amnezia-vpn/{path}', timeout=15,
                            headers={'Accept': 'application/vnd.github+json'})
    response.raise_for_status()
    return response.json()


def installed_version(name):
    try:
        out = subprocess.run(COMPONENTS[name], capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        return None
    match = VERSION.search(out.stdout + out.stderr)
    return match.group(0) if match else None


def check_component(name):
    current = installed_version(name)
    tags = [t['name'] for t in _github(f'{name}/tags?per_page=30') if VERSION.fullmatch(t['name'])]
    latest = max(tags, key=parse_version, default=None)
    available = bool(current and latest and parse_version(latest) > parse_version(current))
    changes = []
    if available:
        commits = _github(f'{name}/compare/{current}...{latest}').get('commits', [])
        changes = [c['commit']['message'].split('\n')[0] for c in reversed(commits)
                   if not c['commit']['message'].startswith('Merge ')]
    return {
        'name': name,
        'current': current,
        'latest': latest,
        'update_available': available,
        'changes': changes[:30],
        'url': f'https://github.com/amnezia-vpn/{name}/compare/{current}...{latest}' if available
               else f'https://github.com/amnezia-vpn/{name}/tags',
    }


class UpdateChecker:
    def __init__(self):
        self._lock = threading.Lock()
        self.state = {'enabled': ENABLED, 'checked_at': None, 'error': None, 'components': [
            {'name': n, 'current': installed_version(n), 'latest': None, 'update_available': False,
             'changes': [], 'url': f'https://github.com/amnezia-vpn/{n}/tags'} for n in COMPONENTS]}

    def check(self):
        with self._lock:
            try:
                components = [check_component(name) for name in COMPONENTS]
                self.state = {**self.state, 'components': components, 'checked_at': time.time(), 'error': None}
            except (requests.RequestException, KeyError, ValueError) as e:
                print(f'Update check failed: {e}')
                self.state = {**self.state, 'error': 'Could not reach GitHub'}
            return self.state

    def start(self):
        if not ENABLED:
            return

        def loop():
            while True:
                state = self.check()
                time.sleep(RETRY_INTERVAL if state['error'] else CHECK_INTERVAL)

        threading.Thread(target=loop, daemon=True).start()
