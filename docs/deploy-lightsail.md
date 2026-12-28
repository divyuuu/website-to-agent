# Deploy on AWS Lightsail

Author: divyuuu

This puts the dashboard, the MCP server and the demo school site on one small server, with automatic HTTPS on your own domain. Plan about 30 minutes, most of it waiting for DNS and the first build.

> CI starts and tests the same Compose stack on Ubuntu for every change ([smoke test](../infra/smoke-test.sh)). The Lightsail steps themselves have not been followed on a real instance yet. If something differs, please open an issue.

**You need:** an AWS account, a domain name where you can add a DNS record, and an SSH key.

## 1. Create the server

In the [Lightsail console](https://lightsail.aws.amazon.com):

1. **Create instance** → Linux/Unix → **OS Only** → **Ubuntu 24.04 LTS**.
2. Choose the plan with **2 GB memory** ([12 US dollars a month](https://aws.amazon.com/lightsail/pricing/) in December 2026). Smaller plans have too little memory to build the image and run a browser.
3. When it has started, open its **Networking** tab and choose **Attach static IP**. Without one, the address changes when the instance is stopped and started.
4. In the same tab, set the **IPv4 firewall** to these rules. IPv6 has its own list: use the same rules there, or turn IPv6 off.

   | Application | Port | Allow from |
   |---|---|---|
   | SSH | TCP 22 | your own IP address if it is fixed, otherwise any |
   | HTTP | TCP 80 | any (needed for the certificate) |
   | HTTPS | TCP 443 | any |

   Do not open 3000, 3001 or 4100. The first two answer only on the server itself, and the demo site is not published at all.

## 2. Point your domain to it

Add an **A record** for a name such as `demo.example.com` with the static IP. Continue when this prints your static IP:

```sh
dig +short demo.example.com
```

## 3. Install Docker

Connect with SSH as `ubuntu`. Follow [Docker's instructions for Ubuntu](https://docs.docker.com/engine/install/ubuntu/), section "Install using the apt repository". Then:

```sh
sudo usermod -aG docker ubuntu     # lets this user run docker, which is as powerful as root
```

Add 2 GB of swap, so the build does not run out of memory:

```sh
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Log out and in again, so that the new group applies. `docker compose version` should now print a version of at least 2.24.

## 4. Configure

Get the latest release and create the settings file:

```sh
git clone https://github.com/divyuuu/website-to-agent.git
cd website-to-agent
git checkout "$(git describe --tags --abbrev=0)"

cp .env.example .env
chmod 600 .env
sed -i "s|^# ENCRYPTION_KEY=.*|ENCRYPTION_KEY=$(openssl rand -base64 32)|" .env
```

Then open `.env` (for example with `nano .env`) and add these lines at the end, with your own domain:

```ini
COMPOSE_PROFILES=https
SITE_DOMAIN=demo.example.com
APP_BASE_URL=https://demo.example.com
MCP_PUBLIC_URL=https://demo.example.com/mcp
```

Copy the `ENCRYPTION_KEY` line into your password manager. Without it, saved website sign-ins cannot be opened again.

Optional: `MODEL_API_KEY` turns on AI drafting. Read [AI drafting](runbook.md#ai-drafting) first: it costs money and sends names from the inspected pages to the provider.

## 5. Start

```sh
docker compose up -d --build --wait
docker compose exec api pnpm seed:demo
```

`seed:demo` prints three keys, once. Open `https://demo.example.com/app/` and sign in with the **owner** key. Connect Claude Code with the command it printed.

**Public visitors:** share only the **visitor** key. It can look at the workflow, the runs and the audit log, but cannot run or change anything. Every visitor sees everything in that tenant, so keep your own websites in another one:

```sh
docker compose exec api pnpm keys:create-owner --tenant my-team
```

## 6. Check it from your own computer

```sh
curl https://demo.example.com/ready          # {"ok":true}
curl -I http://demo.example.com/             # redirects to https
curl -m 5 http://demo.example.com:3000/      # must fail
```

## Backups

The `backup` service writes a checked copy of the database when it starts and then every 24 hours. It keeps 14 days (`BACKUP_KEEP_DAYS`). These copies are on the same disk as the database, so keep some elsewhere too:

- turn on **automatic snapshots** in the instance's **Snapshots** tab, or
- copy them out of Docker on the server, and then download the folder with `scp`:

```sh
docker compose cp backup:/backups ./backups
```

**Restore** a copy:

```sh
docker compose exec backup ls /backups
docker compose stop api mcp backup
docker compose run --rm --no-deps backup pnpm restore /backups/app-2026-12-29.db
docker compose up -d --wait
```

The replaced database is kept next to the new one, in the `data` volume.

## Update and roll back

```sh
docker compose exec backup pnpm backup       # a fresh copy first
git fetch --tags
git checkout <version>                       # for example v0.11.0
docker compose up -d --build --wait
```

To roll back, check out the previous version and run the last command again. Migrations only add to the database, so an earlier version can still read it. If a version needs more than that, its file in [phases/](../phases/00-overview.md) says so.

## If something is wrong

| What you see | What to do |
|---|---|
| The browser warns about the certificate | `docker compose logs caddy`. Usually the DNS record does not point here yet, or port 80 is closed. Caddy tries again by itself |
| "address already in use" for port 80 or 443 | Another web server runs on this machine. `sudo ss -ltnp 'sport = :443'` shows which one. Stop it, then start again |
| Error 502 | `docker compose ps`, then `docker compose logs api mcp` |
| The build stops with "Killed" | Not enough memory: check with `free -h` that the swap is on |
| Saving sign-in details answers 503 | `ENCRYPTION_KEY` is missing in `.env`. Add it, then run `docker compose up -d` |
| All agents have to stop now | `docker compose stop mcp`, or disable single workflows in the dashboard |

## Remove it

This deletes the database **and the backups** on this server:

```sh
docker compose down --volumes
```

Then delete the instance, its snapshots and the static IP in Lightsail, and the DNS record.
