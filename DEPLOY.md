# Deploying StatGen on Oracle Cloud Always Free

One Arm (Ampere A1) VM runs everything:

```
browser ──https──▶ Caddy :443 ──▶ Next.js :3000 ──/api/*──▶ Express API :4000 ──▶ PostgreSQL :5432
                  (free TLS cert)   (statgen-web)             (statgen-api)
```

Only ports 22, 80 and 443 are open to the internet. Caddy gets and renews the HTTPS
certificate by itself. **You need HTTPS, not plain http.** With `NODE_ENV=production` the
session cookie is `Secure`, so login will not work over `http://`.

---

## 1. Create the Oracle account

1. Sign up at <https://www.oracle.com/cloud/free/>. A card is used for verification only.
2. **The home region is permanent.** Pick the one closest to your users, for example
   *India South (Hyderabad)* or *India West (Mumbai)*.
3. Recommended: **Billing → Upgrade to Pay As You Go.** Always Free resources stay free. You get
   far fewer "Out of capacity" errors, and Oracle stops reclaiming idle Always Free VMs. Also
   set a budget alert (Billing → Budgets) for 1 unit of your currency, so you hear about any
   charge right away.

## 2. Get a domain name (free)

1. Go to <https://www.duckdns.org>, sign in, and create a subdomain such as `mystatgen`.
   You get `mystatgen.duckdns.org`. You will set its IP in step 4.
   If you own a domain, use an `A` record instead.

## 3. Create the VM

On your Mac, make an SSH key if you do not have one yet:

```bash
ls ~/.ssh/id_ed25519.pub || ssh-keygen -t ed25519
```

In the Oracle console, go to **☰ → Compute → Instances → Create instance**:

| Setting | Value |
| --- | --- |
| Name | `statgen` |
| Image | **Change image → Ubuntu → Canonical Ubuntu 24.04** (not "Minimal") |
| Shape | **Change shape → Ampere → VM.Standard.A1.Flex**, OCPUs **2**, memory **12 GB** (the Always Free maximum) |
| Networking | *Create new virtual cloud network* + *public subnet*, **Assign a public IPv4 address: Yes** |
| SSH keys | **Upload public key file** → `~/.ssh/id_ed25519.pub` |
| Boot volume | Default (about 47 GB) is fine |

Click **Create**. If you see **"Out of capacity for shape VM.Standard.A1.Flex"**, pick a
different *Availability domain* on the same page, try again later, or do the Pay As You Go
upgrade from step 1.

When the VM shows **Running**, copy its **Public IP address**.

## 4. Point the domain at the VM

On DuckDNS, paste the VM's public IP into your subdomain's `current ip` field and click
**update ip**. Then check it from your Mac:

```bash
ping -c1 mystatgen.duckdns.org
```

## 5. Open ports 80 and 443 (two places)

You need both. Missing either one is the most common reason the site "doesn't load".

**a) Oracle network.** Open the instance page, then **Subnet** link → **Security Lists** →
*Default Security List* → **Add Ingress Rules**. Add two rules:

| Source CIDR | IP protocol | Destination port |
| --- | --- | --- |
| `0.0.0.0/0` | TCP | `80` |
| `0.0.0.0/0` | TCP | `443` |

**b) Firewall inside the VM.** Oracle's Ubuntu image blocks everything except SSH. SSH in:

```bash
ssh ubuntu@YOUR_PUBLIC_IP
```

Then run these on the VM:

```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

## 6. Install the software (on the VM)

```bash
sudo apt update && sudo apt -y upgrade
sudo timedatectl set-timezone Asia/Kolkata        # PAYMENT_BACKUP_TIME uses server local time
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs postgresql caddy git tzdata-legacy   # tzdata-legacy: browsers send old zone names like Asia/Calcutta
node -v                                           # should print v24.x
```

## 7. Get the code onto the VM

First, on your Mac, commit and push the branch you want to deploy.

**Public repo:**

```bash
git clone https://github.com/cmreddyg85/statgen.git ~/statgen
```

**Private repo (recommended).** Create a read-only deploy key on the VM:

```bash
ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519 && cat ~/.ssh/id_ed25519.pub
```

Add the printed key in GitHub under **repo → Settings → Deploy keys → Add deploy key**, then:

```bash
git clone git@github.com:cmreddyg85/statgen.git ~/statgen
```

Deploying a branch other than `main`? Run `cd ~/statgen && git checkout <branch>`.

## 8. Database + API

Run this **in one go, in the same SSH session**. It creates the database with a random
password and writes `backend/.env`. Before running it, replace the three Gmail values. Use a
**new** Gmail app password and type its 16 letters without spaces.

```bash
DB_PASS=$(openssl rand -hex 24)
sudo -u postgres psql -c "CREATE USER portal WITH PASSWORD '$DB_PASS';"
sudo -u postgres createdb -O portal secure_portal

cd ~/statgen/backend
cat > .env <<EOF
NODE_ENV=production
PORT=4000
DATABASE_URL=postgres://portal:$DB_PASS@localhost:5432/secure_portal
SESSION_SECRET_OR_PEPPER=$(openssl rand -hex 48)
ALLOWED_ORIGINS=
GMAIL_USER=you@gmail.com
GMAIL_APP_PASSWORD=abcdabcdabcdabcd
MAIL_TO=you@gmail.com
EOF
chmod 600 .env
```

> `SESSION_SECRET_OR_PEPPER` is permanent. If you change it later, every password and session
> stops working. Keep a copy of `.env` somewhere safe, such as a password manager.

Install, build, and set up the tables:

```bash
npm ci                                  # also downloads Playwright Chromium (used for PDFs)
sudo npx playwright install-deps chromium
npm run build
npm run migrate
npm run seed                            # creates admin / admin
```

## 9. Web app

```bash
cd ~/statgen/frontend
cp .env.example .env.local              # defaults are right: API_ORIGIN=http://localhost:4000
npm ci
npm run build
```

## 10. Run both as services (auto-start on boot, restart on crash)

```bash
sudo tee /etc/systemd/system/statgen-api.service >/dev/null <<'EOF'
[Unit]
Description=StatGen API
After=network.target postgresql.service

[Service]
User=ubuntu
WorkingDirectory=/home/ubuntu/statgen/backend
ExecStart=/usr/bin/npm start
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo tee /etc/systemd/system/statgen-web.service >/dev/null <<'EOF'
[Unit]
Description=StatGen web
After=network.target statgen-api.service

[Service]
User=ubuntu
WorkingDirectory=/home/ubuntu/statgen/frontend
Environment=NODE_ENV=production
ExecStart=/usr/bin/npm start
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now statgen-api statgen-web
```

Check that both are up:

```bash
curl -s localhost:4000/health/ready     # should report the database is OK
curl -sI localhost:3000 | head -1       # should be HTTP 200 or a redirect
```

## 11. HTTPS with Caddy

Replace the domain, then:

```bash
echo 'mystatgen.duckdns.org {
    reverse_proxy localhost:3000
}' | sudo tee /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Open **https://mystatgen.duckdns.org**. The first load can take about 20 seconds while Caddy
gets the certificate.

## 12. First login — do this immediately

Sign in as **`admin` / `admin`**, then go to the **profile menu → Change password**. The site
is on the public internet now, so do not leave the default password in place.

## 13. Android app

Rebuild the APK against the new address:

```bash
cd android && ./gradlew assembleDebug -PstatgenUrl=https://mystatgen.duckdns.org
```

You can also set `statgenUrl` in `android/gradle.properties`.

---

## Deploying updates

Push from your Mac, then on the VM:

```bash
cd ~/statgen && git pull \
 && cd backend && npm ci && npm run build && npm run migrate \
 && cd ../frontend && npm ci && npm run build \
 && sudo systemctl restart statgen-api statgen-web
```

## Backups

This takes a nightly database dump at 02:00 and keeps 7 days, one file per weekday:

```bash
(sudo crontab -l 2>/dev/null; echo '0 2 * * * su postgres -c "pg_dump secure_portal" | gzip > /root/db-$(date +\%a).sql.gz') | sudo crontab -
```

These dumps live on the same VM. Copy one off the VM now and then:

```bash
scp ubuntu@YOUR_PUBLIC_IP:/root/db-Mon.sql.gz .
```

The `/root` folder needs sudo, so `sudo cp` the file to `~` on the VM first. You can also make
free boot-volume backups in the console under **Storage → Boot Volumes → Backups**, within the
Always Free limits.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Browser can't reach the site at all | Step 5: **both** the Security List and iptables. Is the DuckDNS IP correct? |
| Certificate error | `sudo journalctl -u caddy -n 50`. Ports 80/443 must be open and DNS must point at the VM. |
| Login does nothing or bounces back to login | You are on `http://`. Use the `https://` URL. |
| API won't start | `sudo journalctl -u statgen-api -n 50`. It prints which `.env` value is invalid. |
| PDF generation fails | Re-run `sudo npx playwright install-deps chromium` in `backend/`, then restart `statgen-api`. |
| Live logs | `sudo journalctl -u statgen-api -u statgen-web -f` |
