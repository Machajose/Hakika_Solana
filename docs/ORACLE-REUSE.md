# Reusing your Oracle Autonomous Database and APEX app

The database, the tables, the clearance logic and the APEX pages do not change. They talk to the anchor service over HTTPS, and the Solana anchor service answers with the **same JSON shape** (`docId`, `docHash`, `txHash`, `explorerUrl`, `verifyUrl`, `pdfBase64`, and the same `/revoke`). Only the address changes.

Do these four things in order. Run each SQL as its own statement.

## 1. Check that the transaction columns are long enough (important)

An Avalanche transaction id is 66 characters. A Solana signature is about 88. A column of 80 would fail with ORA-12899.

```sql
SELECT table_name, column_name, data_length
  FROM user_tab_columns
 WHERE column_name LIKE '%TX%' OR column_name LIKE '%EXPLORER%' OR column_name LIKE '%URL%'
 ORDER BY table_name, column_name
```
For every transaction column shorter than 100, run (change the names to what the query showed):
```sql
ALTER TABLE mv_documents MODIFY (tx_hash VARCHAR2(120))
```
For every explorer/url column shorter than 400:
```sql
ALTER TABLE mv_documents MODIFY (explorer_url VARCHAR2(500))
```

## 2. Find where the service address is used

```sql
SELECT name, type, line, text FROM user_source WHERE UPPER(text) LIKE '%SSLIP.IO%'
```
Also look for it in APEX (Shared Components, REST Data Sources, and Workspace Utilities). Replace `https://92-4-148-171.sslip.io` with `https://sol.92-4-148-171.sslip.io`. Keep the Static ID `MUT_ANCHOR_KEY`: the API key is the same value, because step 2 of DEPLOY.md copied it.

## 3. Find the old explorer links and labels

```sql
SELECT page_id, region_name FROM apex_application_page_regions
 WHERE application_id = 100
   AND (UPPER(region_source) LIKE '%SNOWTRACE%' OR UPPER(region_source) LIKE '%FUJI%' OR UPPER(region_source) LIKE '%AVALANCHE%')
```
Open each page and change the wording to "Solana". The stored `explorerUrl` already points to Solana Explorer.

## 4. Keep the Avalanche demo alive (optional)

Documents already anchored on Avalanche stay genuine on the Avalanche verify site. Documents issued after the switch are on Solana. If you want both versions side by side, export APEX app 100 first (App Builder, Export/Import) and import it as app 200, then repoint only app 200.

## What you cannot reuse

Old Avalanche fingerprints are not on Solana. Re-run the legacy import (page 9) if you want old demo documents to verify on the new chain.
