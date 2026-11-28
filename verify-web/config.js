// Edit these 4 values after you deploy (see docs/DEPLOY.md). Nothing here is secret.
window.MUTV_CONFIG = {
  INSTITUTION: "Murang'a University of Technology",
  NETWORK_LABEL: "Solana devnet",
  CLUSTER: "devnet",                                   // devnet | mainnet-beta
  RPC_URLS: ["https://api.devnet.solana.com"],         // add a second RPC here as a backup if you get one
  PROGRAM_ID: "PASTE_PROGRAM_ID_HERE",                 // from `anchor deploy`
  ISSUER_PUBKEY: "PASTE_ISSUER_ADDRESS_HERE",          // from `npm run wallet`
  API_BASE: "https://sol.92-4-148-171.sslip.io"        // your anchor service (the /lookup and /reveal endpoints)
};
