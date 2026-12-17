# CyclePro VPS Server Setup (`<VPS_BASE_DIR>` = `/srv/cyclepro`)

## 1. Directory Layout & Permissions
```bash
sudo mkdir -p /srv/cyclepro/{development,releases/desktop,backups}
sudo chown -R <VPS_SSH_USER>:<VPS_SSH_USER> /srv/cyclepro
chmod 700 /srv/cyclepro/backups
chmod 755 /srv/cyclepro/releases /srv/cyclepro/releases/desktop
```

## 2. Firewall (UFW)
```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

## 3. Deploy Backup API Service
```bash
rsync -avz services/cyclepro-vps-server/ <VPS_SSH_USER>@<VPS_HOST>:/srv/cyclepro/development/
ssh <VPS_SSH_USER>@<VPS_HOST> "cd /srv/cyclepro/development && npm install --omit=dev && cp -n .env.example .env"
# Edit /srv/cyclepro/development/.env and set a strong ADMIN_BOOTSTRAP_KEY
```
Start with PM2:
```bash
pm2 start /srv/cyclepro/development/ecosystem.config.cjs
pm2 save
```
Or with systemd:
```bash
sudo cp /srv/cyclepro/development/cyclepro-vps.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now cyclepro-vps
```

## 4. Nginx & Let's Encrypt HTTPS
```bash
sudo cp /srv/cyclepro/development/nginx-cyclepro.conf.example /etc/nginx/sites-available/cyclepro
# Replace <UPDATE_DOMAIN> and <BACKUP_API_DOMAIN>
sudo ln -sf /etc/nginx/sites-available/cyclepro /etc/nginx/sites-enabled/cyclepro
sudo certbot --nginx -d <UPDATE_DOMAIN> -d <BACKUP_API_DOMAIN>
sudo nginx -t && sudo systemctl reload nginx
```

## 5. Windows Code Signing Note
For production shopkeeper rollouts, sign `CyclePro-ERP-Setup-*.exe` with an Authenticode certificate (`WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD`) so `electron-updater` verifies publisher signatures (`win.verifyUpdateCodeSignature`). For unsigned internal QA builds, `verifyUpdateCodeSignature` is disabled in `electron/main.js` when no publisher signature is configured.
