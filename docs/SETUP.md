# Setup (you have never used Rust: start here)

You need Rust **only for the on-chain program** (`programs/hakika-registry/src/lib.rs`, about 100 lines, heavily commented). Everything else is JavaScript you already know.

Pick ONE path for the program.

## Path A: Solana Playground (no installs, fastest, recommended for the hackathon clock)

1. Open <https://beta.solpg.io> and create a new project: choose **Anchor (Rust)**.
2. Open `src/lib.rs`, delete everything, paste the whole of `programs/hakika-registry/src/lib.rs` from this repo.
3. Left sidebar, wallet icon: create a Playground wallet, then **Airdrop** (devnet SOL). If the faucet is empty, use <https://faucet.solana.com>.
4. Hammer icon: **Build**. Then **Deploy**.
5. Copy the **Program ID** shown. This is your `PROGRAM_ID`.

If Playground complains about a version, use Path B.

## Path B: on your own machine (Windows needs WSL)

Solana tools do not run natively on Windows, so use WSL (Ubuntu inside Windows).

1. PowerShell as Administrator: `wsl --install -d Ubuntu`, restart, open **Ubuntu**, make a username and password.
2. In Ubuntu, follow the official installer at <https://solana.com/docs/intro/installation>. It installs Rust, the Solana CLI, Anchor and Node. The versions this repo was written against:
   - Rust 1.89 or newer (`rustc --version`)
   - Anchor **1.2.2** (`anchor --version`). If yours differs, edit `anchor-lang = "..."` in `programs/hakika-registry/Cargo.toml` to match.
3. Put the repo inside the Linux home folder (`~/hakika-solana`), NOT under `/mnt/c/...`. Builds under `/mnt/c` are very slow.
4. Wallet and devnet SOL:
   ```bash
   solana config set --url devnet
   solana-keygen new          # press Enter for no passphrase; remember: this wallet pays for the deploy
   solana airdrop 2           # if rate limited, use https://faucet.solana.com
   solana balance
   ```
5. Build and deploy:
   ```bash
   cd ~/hakika-solana
   anchor build               # first build downloads a lot; 5 to 15 minutes
   anchor keys sync           # writes the real program address into lib.rs and Anchor.toml
   anchor build               # build again so the address is compiled in
   anchor deploy              # prints "Program Id: ..."  <- your PROGRAM_ID
   ```

## Check that it worked

```bash
solana program show <PROGRAM_ID>
```
It should print the program with an owner of `BPFLoaderUpgradeab1e...`. Next: [DEPLOY.md](DEPLOY.md).
