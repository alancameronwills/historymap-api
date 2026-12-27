# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Server side of [historymap](https://github.com/alancameronwills/historymap) (the client is a sibling repo, usually at `../historymap`). It is an Azure Functions **v4 runtime** app in the **Node.js v4 programming model**. Functions are registered in code in `src/functions/*.js`, with no per-folder `function.json`. There are no proxies (retired by Azure) and no C# script. The entry glob is `main` in `package.json`.

There is no build, lint or test step. To run locally you need Node 22, Azure Functions Core Tools v4 and Azurite. Run `npm install`, copy `local.settings.sample.json` to `local.settings.json` (git-ignored), start Azurite, then `func start`. Core Tools 4.2.x rejects Node 24; point it at a Node 22 binary with `languageWorkers__node__defaultExecutablePath`.

## Architecture

- **Routes are explicit.** `host.json` sets `routePrefix` to `""`. Each HTTP function declares its full route, for example `route: "api/places"`, so REST URLs stay `/api/<name>`, and `src/functions/static.js` can own the site root. A new REST function therefore needs the `api/` prefix in its route.
- **`static.js` replaces `proxies.json`.** It relays `/h/*`, `/images/*`, `/av/*`, `/bunnypic/*`, `/favicon.ico` and the Google verification file to public-read blob containers (the `BLOB_BASE_URL` app setting overrides the account). It forwards Range and conditional headers, streams bodies (`app.setup({ enableHttpStream: true })`), and rejects `.`/`..` path segments. `/` redirects to `/h/index.htm`. The relay works because the containers are anonymous-read. **Routes must not overlap**: the Functions host does not prefer a literal route over a catch-all, so a root `{*x}` catch-all shadowed every GET `/api/*` route in production. Give each catch-all a literal prefix.
- **`Shared/ZoneFilter.js`** assigns a place to a geo zone (cardigan, moylgrove, stdogmaels, dinas, shropshire) using hard-wired lat/lon boundaries. Adding or changing a zone means editing both the constructor flags and the ordered checks in `ok()`. Order matters, because earlier zones win. Recent commits are mostly zone-boundary tweaks.
- **Table access** goes through `Shared/tables.js` using `@azure/data-tables`, not bindings. The client was written against the old bindings, which returned `PartitionKey` and `RowKey` (plus the stored properties). Every entity that leaves the server must go through `toLegacy()` or `listAll()`. Writes whitelist their fields with `pick()` and store strings, as the old typed C# entities did. Places live in `places01` with `PartitionKey` `p1`. The row `p1/index` is the id counter used by `index`, and it also appears in unfiltered `places` output, as it always did.
- **Auth.** Sign-in is App Service authentication (Easy Auth) in front of the app. Functions read the `x-ms-client-principal-name` header. The `test` function returns the `x-ms-client-principal-*` headers because the client's `checkSignin()` parses them. Do not remove it or change its `{headers: {...}}` shape. `authLevel: "function"` endpoints are called by the client with `?code=` keys, which it fetches from the `Keys` function (app settings starting `Client_`).
- **Workers** (`workers.js`; the deployed app currently has all three disabled by `AzureWebJobs.<name>.Disabled=true` while the old app is live): `Backup` runs nightly and writes `placesbackup/<ISO timestamp>`. `BackupCleanup` depends on those names starting with the date. `PicFix` is blob-triggered, uses `sharp`, and overwrites the same blob. It stops re-triggering itself only because the result is under 1 MB. On Flex Consumption it must use `source: "EventGrid"`, which needs an Event Grid subscription on the storage account.
- **Client contract.** The client in `../historymap` hard-codes function names, response shapes and the `<sas>`/`<user>` markup from `auth`. Check it before changing a response.

## Hosting and deployment

Runs on an Azure **Flex Consumption** app, `historymap-api` (resource group `Village`, UK West), sharing the `moylgrovehistory` storage account (tables and public blob containers) with the older `moylgrove-history` app. Pushing to `master` deploys via `.github/workflows/deploy.yml`, which logs in to Azure by OIDC (repo secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`; no password) and runs `npm ci --omit=dev` on Linux so `sharp` gets Linux binaries. Flex does not allow `FUNCTIONS_WORKER_RUNTIME` or `WEBSITE_NODE_DEFAULT_VERSION` app settings; the runtime is set on the app (`functionAppConfig`). Function keys were copied from the old app so existing `?code=` values keep working.

## Config and secrets

`local.settings.json` is git-ignored. An earlier version was committed with real keys, which remain in git history and should be treated as compromised. App settings required in Azure are listed in the README under Deployment.
