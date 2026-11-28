# Deploy: from a deployed program to a working demo

Order matters. You already have `PROGRAM_ID` from [SETUP.md](SETUP.md).

## 1. Issuer wallet for the service (on the VM, or locally first)

```bash
cd anchor-service
npm install
npm run wallet            # prints ONLY the public address (ISSUER_PUBKEY). Secret stays in keys/issuer.json
```
Fund that address with devnet SOL at <https://faucet.solana.com> (paste the address). 1 SOL is plenty.

## 2. Configure

```bash
cp .env.example .env      # then edit .env: PROGRAM_ID, VERIFY_BASE_URL, VERIFY_ORIGIN
```
On the VM, reuse the API key your APEX app already sends, without printing it:
```bash
grep '^API_KEY=' ~/anchor-service/.env >> .env      # then delete the placeholder API_KEY line above it
```

## 3. Test it for real (one command)

```bash
npm test                  # 4 offline checks
npm run smoke             # issue -> verify -> revoke -> verify on devnet. Prints 3 explorer links
```
Open one link: you should see your transaction on Solana Explorer (devnet).

## 4. Run it on the Oracle VM next to the old service

Copy the `anchor-service` folder to the VM (for example `~/hakika-solana/anchor-service`), then:
```bash
cd ~/hakika-solana/anchor-service && npm install --omit=dev
```
Make a second systemd unit by copying the existing one, so you do not guess the format:
```bash
sudo cp /etc/systemd/system/mut-anchor.service /etc/systemd/system/hakika-sol.service
sudo nano /etc/systemd/system/hakika-sol.service
```
Change only: `WorkingDirectory=` and `ExecStart=` paths to the new folder, and add `Environment=PORT=8081` (or set `PORT=8081` in the new `.env`). Then:
```bash
sudo systemctl daemon-reload && sudo systemctl enable --now hakika-sol
curl -s localhost:8081/health
```
Add a second site to Caddy. `sslip.io` resolves any name that ends with your IP, so no domain is needed:
```bash
sudo nano /etc/caddy/Caddyfile
```
Append:
```
sol.92-4-148-171.sslip.io {
    reverse_proxy localhost:8081
}
```
```bash
sudo systemctl reload caddy
curl -s https://sol.92-4-148-171.sslip.io/health
```
Expected: `{"ok":true,"chain":"solana","cluster":"devnet",...,"balanceSol":...}`.

## 5. Verify page on Netlify

Edit `verify-web/config.js`: `PROGRAM_ID`, `ISSUER_PUBKEY`, `API_BASE`. Then drag the `verify-web` folder onto a new Netlify site (Sites, Add new site, Deploy manually). Put the resulting address in `VERIFY_BASE_URL` (with `/index.html`) and `VERIFY_ORIGIN` in the service `.env`, then `sudo systemctl restart hakika-sol`.

## 6. Point Oracle APEX at it

See [ORACLE-REUSE.md](ORACLE-REUSE.md). No new database and no new tables.

## 7. The 60-second test

Issue a certificate in APEX, scan the QR, type the name, see **GENUINE**. Revoke it in APEX, scan again, see **REVOKED**. Done.
