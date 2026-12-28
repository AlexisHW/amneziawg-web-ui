"""Sign-in for the panel: a login page and a long-lived signed cookie.

Replaces nginx Basic Auth, which browsers forget on every restart. Scripts can keep
using `curl -u user:password`: the Authorization header is still accepted.
"""
import hashlib
import hmac
import os
import time
from datetime import timedelta

from flask import jsonify, redirect, render_template, request, session, url_for
from flask.sessions import SecureCookieSessionInterface

SESSION_DAYS = int(os.getenv('SESSION_DAYS', '90'))
USERNAME = os.getenv('NGINX_USER') or 'admin'
PASSWORD = os.getenv('NGINX_PASSWORD') or 'changeme'

# /status is the container health check; nginx only serves it to localhost.
PUBLIC_ENDPOINTS = {'login', 'static', 'static_files', 'get_container_uptime'}

MAX_FAILURES = 10
FAILURE_WINDOW = 300
_failures = {}


class _SessionInterface(SecureCookieSessionInterface):
    """Marks the cookie Secure only over HTTPS, so plain-HTTP LAN access keeps working."""

    def get_cookie_secure(self, app):
        return request.is_secure or request.headers.get('X-Forwarded-Proto') == 'https'


def _load_secret(path):
    """The signing key lives in the data volume so sign-ins survive container restarts."""
    try:
        with open(path, 'rb') as f:
            key = f.read()
        if len(key) >= 32:
            return key
    except FileNotFoundError:
        pass
    key = os.urandom(32)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'wb') as f:
        f.write(key)
    return key


def _credential_mark(secret):
    """Ties a cookie to the current credentials: changing the password signs everyone out."""
    return hmac.new(secret, f'{USERNAME}\0{PASSWORD}'.encode(), hashlib.sha256).hexdigest()


def _valid(username, password):
    user_ok = hmac.compare_digest((username or '').encode(), USERNAME.encode())
    pass_ok = hmac.compare_digest((password or '').encode(), PASSWORD.encode())
    return user_ok and pass_ok


def _client_ip():
    return request.headers.get('X-Real-IP') or request.remote_addr or 'unknown'


def _throttled(ip):
    recent = [t for t in _failures.get(ip, []) if time.time() - t < FAILURE_WINDOW]
    if recent:
        _failures[ip] = recent
    else:
        _failures.pop(ip, None)
    return len(recent) >= MAX_FAILURES


def _record_failure(ip):
    if len(_failures) > 1000:
        _failures.clear()
    _failures.setdefault(ip, []).append(time.time())
    print(f"Failed sign-in from {ip}")


def is_authenticated(mark):
    if hmac.compare_digest(str(session.get('auth', '')), mark):
        return True
    basic = request.authorization
    if basic and basic.type == 'basic':
        ip = _client_ip()
        if _throttled(ip):
            return False
        if _valid(basic.username, basic.password):
            return True
        _record_failure(ip)
    return False


def _safe_next(target):
    """Only same-site paths, so the login page cannot be used as an open redirect."""
    if target and target.startswith('/') and not target.startswith(('//', '/\\')):
        return target
    return '/'


def init_app(app, config_dir):
    """Protect every route; returns a check for the Socket.IO connect handler."""
    app.secret_key = _load_secret(os.path.join(config_dir, '.session_key'))
    app.session_interface = _SessionInterface()
    app.config.update(
        SESSION_COOKIE_NAME='awg_session',
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE='Lax',
        PERMANENT_SESSION_LIFETIME=timedelta(days=SESSION_DAYS),
    )
    mark = _credential_mark(app.secret_key)

    @app.before_request
    def require_login():
        if request.endpoint in PUBLIC_ENDPOINTS or is_authenticated(mark):
            return None
        if request.path.startswith('/api/'):
            return jsonify({'error': 'Sign in required'}), 401
        return redirect(url_for('login', next=request.path))

    @app.route('/login', methods=['GET', 'POST'])
    def login():
        target = _safe_next(request.values.get('next'))
        if request.method == 'GET':
            if is_authenticated(mark):
                return redirect(target)
            return render_template('login.html', next=target, error=None)

        ip = _client_ip()
        if _throttled(ip):
            error, code = 'Too many attempts. Wait 5 minutes and try again.', 429
        elif _valid(request.form.get('username'), request.form.get('password')):
            session.clear()
            session.permanent = True
            session['auth'] = mark
            _failures.pop(ip, None)
            return redirect(target)
        else:
            _record_failure(ip)
            error, code = 'Wrong username or password.', 401
        return render_template('login.html', next=target, error=error), code

    @app.route('/logout', methods=['POST'])
    def logout():
        session.clear()
        return redirect(url_for('login'))

    return lambda: is_authenticated(mark)
