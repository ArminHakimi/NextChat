# NextChat

NextChat is a simple Next.js chat app with live WebSocket messaging powered by Socket.IO.

## What It Includes

- A custom Next.js server in `server.ts` that hosts Socket.IO
- Private chat groups with owner-managed membership
- Live message broadcast to the members of each group
- Editable display name and lightweight room presence events

## Project Structure

```text
NextChat/
├── server.ts                     # Custom Next.js + Socket.IO server
├── src/
│   ├── app/
│   │   ├── layout.tsx            # App shell and NextChat branding
│   │   ├── layout.css            # Global shell styling
│   │   ├── page.tsx              # Chat client page
│   │   └── page.css              # Chat UI styling
├── package.json
└── README.md
```

## Run Locally

```bash
npm install
npm run dev
```

Before starting, copy `.env.example` to `.env.local` and set `APP_AUTH_SECRET` to a random secret of at least 32 characters.

Open `http://localhost:3000`.

To verify realtime behavior, open the app in two browser tabs and send messages from one tab to the other.

## Accounts and private groups

Set `APP_AUTH_SECRET` in `.env.local` before starting the app. Generate a secret with:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Users create individual accounts with a username and password. Passwords are stored as scrypt hashes, and sessions use an HTTP-only cookie that expires after 30 days. The account secret must be at least 32 characters.

SQLite stores accounts, group ownership, and membership in `data/nextchat.sqlite` by default. A group owner can add existing users by username. Only members can list, join, message, or call in that group. Set `DATABASE_PATH` to change the database location.

Message history and call state remain in memory and reset when the server restarts; only accounts and group memberships persist.

## Production Build

```bash
npm run build
npm start
```

## Deploying to Oracle Cloud Infrastructure

The following deployment uses a separate OCI VM for NextChat and an optional coturn VM for TURN relay traffic. NextChat uses an OCI public IP and Nginx for port 80/443. Coturn may use a separate public IP and hostname.

### 1. Create OCI compute instances

For NextChat, an OCI Ampere shape is recommended:

- Shape: `VM.Standard.A1.Flex`
- Image: Ubuntu 24.04 ARM64 or Oracle Linux ARM64
- Always Free allocation: up to 2 OCPUs and 12 GB memory
- Boot volume: 50 GB or larger within your Always Free storage allowance
- Network: public subnet with an Internet Gateway
- SSH access: add an SSH public key when creating the instance

Create the VM in your tenancy's home region and select an availability domain labeled **Always Free Eligible**. Coturn can be run on this VM or on a separate VM.

### 2. Configure OCI networking

For the NextChat VM, add inbound Security List or Network Security Group rules:

| Source | Protocol | Port | Purpose |
|---|---|---:|---|
| `0.0.0.0/0` | TCP | 80 | HTTP, including certificate validation |
| `0.0.0.0/0` | TCP | 443 | HTTPS |

Keep port 3000 closed to the internet. SSH port 22 should be restricted to your own IP instead of `0.0.0.0/0`.

The subnet route table must route `0.0.0.0/0` to an Internet Gateway. The NextChat VM must have a public IPv4 address.

For a separate coturn VM, allow:

| Source | Protocol | Port | Purpose |
|---|---|---:|---|
| `0.0.0.0/0` | UDP/TCP | 3478 | TURN |
| `0.0.0.0/0` | TCP | 5349 | TURN over TLS |
| `0.0.0.0/0` | UDP | configured relay range | TURN media relay |

Common coturn relay ports are UDP 49152-65535. Use the exact `min-port` and `max-port` values from `/etc/turnserver.conf` or `/etc/coturn/turnserver.conf`.

### 3. Install NextChat dependencies

Use one of the following operating systems.

#### Ubuntu

```bash
sudo apt update
sudo apt install -y curl git nginx build-essential python3
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

#### Oracle Linux

```bash
sudo dnf update -y
sudo dnf install -y curl git nginx gcc gcc-c++ make python3
curl -fsSL https://rpm.nodesource.com/setup_22.x | sudo bash -
sudo dnf install -y nodejs
```

Verify Node.js:

```bash
node --version
npm --version
```

### 4. Build NextChat on the VM

Clone the repository and install dependencies:

```bash
cd ~
git clone https://github.com/ArminHakimi/NextChat.git
cd NextChat
npm ci
npm run build
```

Create a production environment file:

```bash
cp .env.example .env.local
nano .env.local
```

Set at least:

```ini
APP_AUTH_SECRET=replace-with-a-random-secret-at-least-32-characters
DATABASE_PATH=nextchat.sqlite
```

Generate a secret with:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

If coturn is configured, also set:

```ini
STUN_URLS=stun:stun.example.com:3478
TURN_URLS=turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349?transport=tcp
TURN_USERNAME=replace-with-your-turn-username
TURN_CREDENTIAL=replace-with-your-turn-credential
```

Keep `.env.local` private. For both network and browser reachability, coturn's public hostname must resolve to the coturn VM, not the NextChat VM.

### 5. Configure the SQLite database location

The default SQLite database is stored in `data/nextchat.sqlite`. Before starting the app, make the data directory writable by the service user:

```bash
mkdir -p ~/NextChat/data
```

For an installation with a dedicated system service, choose a persistent path outside the source directory:

```ini
DATABASE_PATH=/var/lib/nextchat/nextchat.sqlite
```

Create that directory and set ownership after creating the systemd service user or use your account directory for a small personal deployment.

### 6. Run NextChat with systemd

The custom server listens on `localhost:3000`, so it should not be exposed directly.

Create `/etc/systemd/system/nextchat.service`:

```ini
[Unit]
Description=NextChat
After=network.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/home/ubuntu/NextChat
Environment=NODE_ENV=production
Environment=PORT=3000
EnvironmentFile=/home/ubuntu/NextChat/.env.local
ExecStart=/usr/bin/npm start
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

On Oracle Linux, replace `User=ubuntu` with `User=opc` and replace the Ubuntu home paths with `/home/opc/NextChat`.

Enable and start the service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now nextchat
sudo systemctl status nextchat --no-pager -l
curl -I http://localhost:3000
```

### 7. Configure Nginx

Create `/etc/nginx/conf.d/nextchat.conf`:

```nginx
server {
    listen 80;
    server_name chat.example.com;

    location / {
        proxy_pass http://[::1]:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
    }
}
```

Replace `chat.example.com` with a public DNS hostname that points to the NextChat VM. Using `proxy_pass http://[::1]:3000` requires the server to listen on IPv6 loopback; the custom server also remains accessible through IPv4 loopback if your server configuration binds both.

Test and reload Nginx:

```bash
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
curl -I -H "Host: chat.example.com" http://127.0.0.1
```

On Oracle Linux, allow network proxying and HTTP/HTTPS traffic through SELinux and firewalld when enabled:

```bash
sudo setsebool -P httpd_can_network_connect on
sudo firewall-cmd --permanent --add-service=http --add-service=https
sudo firewall-cmd --reload
```

The `setsebool` command is safe and does not disable SELinux.

### 8. Add HTTPS

The app requires HTTPS for camera and microphone access outside localhost. A free DuckDNS hostname can be used, but DuckDNS only provides DNS. Certbot can obtain and renew a free Let's Encrypt certificate.

On Ubuntu:

```bash
sudo apt install -y certbot python3-certbot-nginx
```

On Oracle Linux 9:

```bash
sudo dnf install -y oracle-epel-release-el9 dnf-plugins-core
sudo dnf config-manager --set-enabled ol9_developer_EPEL
sudo dnf install -y certbot python3-certbot-nginx
```

On Oracle Linux 8, use `oracle-epel-release-el8` and enable `ol8_developer_EPEL` instead.

Request the certificate and automatic Nginx redirect:

```bash
sudo certbot --nginx --redirect -d chat.example.com
```

Test renewal:

```bash
sudo certbot renew --dry-run
```

Open `https://chat.example.com`.

### 9. Verify the deployment

From the VM:

```bash
curl -I http://localhost:3000
curl -I -H "Host: chat.example.com" http://127.0.0.1
sudo systemctl status nextchat nginx --no-pager -l
sudo journalctl -u nextchat -n 100 --no-pager
```

From a second device, confirm:

- the HTTPS login page is reachable
- account creation and login work
- two users can join the same private group
- the group call displays both local and remote tiles
- microphone and camera permissions are granted
- calls work with the coturn relay when direct peer-to-peer media fails

The signed-in ICE endpoint is available at `/api/ice`. Do not paste its response publicly because it can contain TURN credentials.

### 10. Maintain or update the deployment

Pull and rebuild changes:

```bash
cd ~/NextChat
git pull
npm ci
npm run build
sudo systemctl restart nextchat
```

For Oracle Linux the source path may be `/home/opc/NextChat`.

## Progressive Web App

NextChat can be installed as a PWA. The web manifest is served from `src/app/manifest.ts`, icons are generated by `src/app/pwa-icons/[size]/route.tsx`, and `public/sw.js` caches static assets. It does not cache pages, which may contain authenticated content. The service worker is only registered in production builds (`npm run build && npm start`); in dev mode any existing registration is removed to avoid stale caches. Realtime chat still requires a network connection.

## Voice & Video Calls

Each group has an optional call that anyone in the group can start or join (up to 6 people).

- Media flows peer-to-peer over **WebRTC** (a full mesh); the Socket.IO server only relays signaling (offers, answers, ICE candidates).
- Controls: mute/unmute, camera on/off, leave. Without a camera you join voice-only.
- Everyone else in the group gets a ring banner with a short tone. If the tab is in the background and notifications are allowed, a system notification is shown as well. The browser asks for notification permission the first time you start or join a call.
- Switching groups or disconnecting leaves the call.

Code: `src/lib/useRoomCall.ts` (WebRTC hook), `src/components/CallPanel.tsx` (UI), `src/app/api/ice/route.ts` (ICE server config), and the `call:*` handlers in `server.ts`.

### Requirements

1. **HTTPS**: browsers only allow camera/mic on secure origins. `http://localhost` works for local testing. For other devices, use HTTPS (reverse proxy, or a tunnel such as ngrok / Cloudflare Tunnel).
2. **TURN server** (recommended): STUN alone fails on many corporate and mobile networks. Copy `.env.example` to `.env.local` and set `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`, either for a hosted provider (e.g. Metered, Twilio) or a self-hosted [coturn](https://github.com/coturn/coturn). `STUN_URLS` is optional (defaults to Google's public STUN server).
3. **Permissions**: users must allow camera/microphone (and optionally notifications).

## WebSocket Events

- `chat:history`: sends the recent room history to a newly connected client
- `chat:join`: stores the current display name and emits a system join message
- `chat:message`: broadcasts a new chat message to members of the current group
- `chat:add-member`: lets a group owner add an existing account by username
- `call:join` / `call:leave`: join or leave the current group's call; the server replies with `call:participants` and notifies peers with `call:peer-joined` / `call:peer-left`
- `call:signal`: relays WebRTC offers, answers, and ICE candidates between two participants of the same call
- `call:media-state`: broadcasts mute/camera changes as `call:peer-media`
- `call:state` / `call:ring`: tell group members how many people are in the call and ring them when a call starts

## Notes

- Message history and call state are kept in memory, so they reset when the server restarts.
- The application is focused on NextChat; the authentication, ICE, chat, and call routes provide the main runtime functionality.
