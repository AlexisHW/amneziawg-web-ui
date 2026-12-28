#!/bin/sh

mkdir -p /var/log/amnezia /var/log/nginx /var/log/supervisor
chmod 755 /var/log/amnezia /var/log/nginx /var/log/supervisor
chmod -R 755 /app/web-ui/
chown :www-data /var/www/le
chmod -R 755 /var/www/le

lsmod | grep -E "^nf_tables|^nft_" > /dev/null
nft_true=$?

if [ "$nft_true" -ne 0 ]; then
    ln -sf /sbin/iptables-legacy /sbin/iptables
    echo "iptables-legacy set as default"
fi

NGINX_CONFIG_FILE="/etc/nginx/http.d/default.conf"
LE_CONFIG_FILE="/etc/letsencrypt/cli.ini"

if [ -n "$NGINX_PORT" ] && [ "$NGINX_PORT" != "80" ]; then
    echo "Configuring nginx to listen on port $NGINX_PORT"
    sed -i "1,/listen 80;/ s/listen 80;/listen $NGINX_PORT;/" $NGINX_CONFIG_FILE
fi

if [ -n "$IP_LIST" ]; then
    ALLOW_RULES=$(echo "$IP_LIST" | tr -d '[:space:]' | tr ',' '\n' | awk 'NF {printf "        allow %s;\\n", $0}')
    ALLOW_RULES="${ALLOW_RULES}        deny all;"

    sed -i "/# ALLOW_RULES_START/,/# ALLOW_RULES_END/c\        # ALLOW_RULES_START\\n${ALLOW_RULES}\\n        # ALLOW_RULES_END" $NGINX_CONFIG_FILE
    echo "Nginx allow rules set: ${ALLOW_RULES}"
fi

: "${NGINX_USER:=admin}"
: "${NGINX_PASSWORD:=changeme}"
export NGINX_USER NGINX_PASSWORD
if [ "$NGINX_PASSWORD" = "changeme" ]; then
    echo "WARNING: using the default password, set NGINX_PASSWORD"
fi

STUB_CONFIG_FILE="/etc/nginx/http.d/stub.conf"
STUB_TEMPLATE_FILE="/etc/nginx/http.d/stub.conf.template"
STUB_CERT_FILE="/etc/nginx/ssl/stub.crt"
STUB_KEY_FILE="/etc/nginx/ssl/stub.key"
STUB_REQUESTED=false

render_stub_config() {
    sed -e "s|__STUB_SSL_CERT__|$1|g" \
        -e "s|__STUB_SSL_KEY__|$2|g" \
        "$STUB_TEMPLATE_FILE" > "$STUB_CONFIG_FILE"
}

STUB_ENABLED=$(echo "${ENABLE_443_STUB:-false}" | tr '[:upper:]' '[:lower:]')
if [ "$STUB_ENABLED" = "true" ] || [ "$STUB_ENABLED" = "1" ] || [ "$STUB_ENABLED" = "yes" ]; then
    STUB_REQUESTED=true
    if [ "$NGINX_PORT" = "443" ]; then
        echo "ENABLE_443_STUB ignored: NGINX_PORT is already 443"
        rm -f "$STUB_CONFIG_FILE"
    elif [ -n "$SSL_DOMAIN" ] && \
         [ -f "/etc/letsencrypt/live/$SSL_DOMAIN/fullchain.pem" ] && \
         [ -f "/etc/letsencrypt/live/$SSL_DOMAIN/privkey.pem" ]; then
        render_stub_config \
            "/etc/letsencrypt/live/$SSL_DOMAIN/fullchain.pem" \
            "/etc/letsencrypt/live/$SSL_DOMAIN/privkey.pem"
        echo "Stub HTML server enabled on port 443 (Let's Encrypt certificate)"
    elif command -v openssl >/dev/null 2>&1; then
        mkdir -p /etc/nginx/ssl
        if [ ! -s "$STUB_CERT_FILE" ] || [ ! -s "$STUB_KEY_FILE" ]; then
            stub_cert_cn="${SSL_DOMAIN:-localhost}"
            openssl req -x509 -nodes -newkey rsa:2048 -days 3650 \
                -keyout "$STUB_KEY_FILE" -out "$STUB_CERT_FILE" \
                -subj "/CN=$stub_cert_cn" \
                -addext "subjectAltName=DNS:$stub_cert_cn" 2>/dev/null
            chmod 600 "$STUB_KEY_FILE"
        fi
        if [ -s "$STUB_CERT_FILE" ] && [ -s "$STUB_KEY_FILE" ]; then
            render_stub_config "$STUB_CERT_FILE" "$STUB_KEY_FILE"
            echo "Stub HTML server enabled on port 443 (self-signed certificate)"
        else
            echo "ERROR: Unable to generate a self-signed certificate for the stub server; skipping port 443"
            rm -f "$STUB_CONFIG_FILE"
        fi
    else
        echo "ERROR: ENABLE_443_STUB requires openssl or an existing Let's Encrypt certificate; skipping port 443"
        rm -f "$STUB_CONFIG_FILE"
    fi
else
    rm -f "$STUB_CONFIG_FILE"
fi

nginx -t

if [ -n "$SSL_EMAIL" ] && [ "$SSL_DOMAIN" ]; then
    mv /etc/nginx/http.d/ssl.conf.template /etc/nginx/http.d/ssl.conf
    nginx
    echo "Configuring certbot to use $SSL_EMAIL and $SSL_DOMAIN"
    sed -i "s/email_placeholder/$SSL_EMAIL/" $LE_CONFIG_FILE
    sed -i "s/domain_placeholder/$SSL_DOMAIN/" $LE_CONFIG_FILE

    certbot certonly -c $LE_CONFIG_FILE --non-interactive
    certbot certificates | grep VALID
    cert_valid=$?

    if [ "$cert_valid" -eq 0 ]; then
        sed -i \
            -e "1,/listen $NGINX_PORT;/ s/listen $NGINX_PORT;/listen $NGINX_PORT ssl;/" \
            -e "1,/server_name _;/ s/server_name _;/server_name $SSL_DOMAIN;/" \
            -e "/server_name $SSL_DOMAIN;/a\\
    # SSL certificate configuration\\
    ssl_certificate /etc/letsencrypt/live/$SSL_DOMAIN/fullchain.pem;\\
    ssl_certificate_key /etc/letsencrypt/live/$SSL_DOMAIN/privkey.pem;"\
            $NGINX_CONFIG_FILE

        certbot install --cert-name $SSL_DOMAIN

        if grep -q "include /etc/letsencrypt/" $NGINX_CONFIG_FILE; then
            echo "LE SSL nginx config is already in place"
        else
            sed -i "/ssl_certificate_key \/etc\/letsencrypt\/live\/$SSL_DOMAIN\/privkey.pem;/a\\
    include /etc/letsencrypt/options-ssl-nginx.conf;\\
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;" \
                $NGINX_CONFIG_FILE
        fi

        croncmd="/usr/bin/certbot renew --quiet --deploy-hook \"nginx -s reload\""
        cronjob="30 3 * * 2 $croncmd"
        ( crontab -l | grep -v -F "$croncmd" ; echo "$cronjob" ) | crontab -
        if [ $? -eq 0 ]; then
            echo "Cert renewal Cronjob successfully created"
            crontab -l | grep "$croncmd"
        fi

        if [ "$STUB_REQUESTED" = "true" ] && [ "$NGINX_PORT" != "443" ]; then
            render_stub_config \
                "/etc/letsencrypt/live/$SSL_DOMAIN/fullchain.pem" \
                "/etc/letsencrypt/live/$SSL_DOMAIN/privkey.pem"
            echo "Stub HTML server switched to Let's Encrypt certificate"
        fi
    fi
    nginx -s quit
fi

# Start supervisord
exec /usr/bin/supervisord -c /etc/supervisor/conf.d/supervisord.conf