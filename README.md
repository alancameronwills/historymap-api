# historymap-api
Server side for [historymap](https://github.com/alancameronwills/historymap), deployed to Azure functions.


## Set up for editing

Edit here (or with git/VSCode). Code is deployed to Azure Functions - see [Deployment](#deployment).

* Installations - see [setup for client](https://github.com/alancameronwills/historymap/blob/master/README.md#to-edit-and-test).
* Node 22 or later, [Azure Functions Core Tools v4](https://learn.microsoft.com/azure/azure-functions/functions-run-local), and [Azurite](https://learn.microsoft.com/azure/storage/common/storage-use-azurite) (local storage emulator).
* `npm install`, then copy `local.settings.sample.json` to `local.settings.json` (git-ignored; keep real keys out of the repo), start Azurite, and `func start`.

## Structure

The app runs on the Azure Functions **v4 runtime** using the **Node.js v4 programming model**: functions are registered in code (`app.http(...)`, `app.timer(...)`, `app.storageBlob(...)`) in `src/functions/*.js`, not by a folder and `function.json` each. There are no proxies, and no C# script.

* `src/functions/` - the functions, grouped by purpose:
   * `places.js` - `places`, `place`, `places02`, `bunnies` (read the places tables)
   * `lookups.js` - `census`, `graves`
   * `write.js` - `updateplace`, `updateplace2`, `remove`, `bunnyup`, `index`, `apps`
   * `static.js` - what `proxies.json` used to do (see below)
   * `tools.js` - `test`, `private`, `Keys`, `fetch`, `codeFromGit`
   * `auth.js`, `ticketorder.js` - Google sign-in to storage SAS; PayPal ticket emails
   * `workers.js` - `Backup`, `BackupCleanup`, `PicFix`
* `Shared/` - `ZoneFilter.js` (geo zones) and the table/blob helpers. Table helpers translate SDK entities into the `PartitionKey`/`RowKey`/`Timestamp` shape the client expects.
* `host.json` sets the HTTP route prefix to empty, so every function declares its full route: REST functions are at `/api/<name>` as before, and `static.js` owns the root.

### What replaced the proxies

`static.js` relays requests to public-read blob containers (default account `moylgrovehistory`; override with the `BLOB_BASE_URL` app setting), forwarding Range and conditional headers:

| URL | Source |
| --- | --- |
| `/h/*` | `code/history/*` (`/h/` redirects to `/h/index.htm`) |
| `/images/*` | `history-img/*` |
| `/av/*` | `audiovis/*` |
| `/bunnypic/*` | `bunny-img/*` |
| `/favicon.ico`, `/google0de639b3e4ad4ba7.html` | `code/history/` |
| `/` | redirect to `/h/index.htm`, keeping the query string |

REST functions, in order of interest:

* places - returns a list of places, given a zone (i.e. geo area) and other filters. Used by the main index.htm page. Currently each place includes the complete description text, so the returned output can be quite long. The `fields` parameter projects just the titles and ids, and is used by the place editor client to resolve links to other places.
* place - returns the details of one place. Used by editor client page edit.htm. It isn't filtered by geo zone etc. It appends a property giving the zone in which the place lies; used by the main page to discover the zone of a place when following a link.
* census, graves - return those table entries related to a given place.
* updateplace - Used by the editor client page.
* fetch - used to get and relay an external blog page, such as Glen Johnson's. The feature for mashing his articles directly into some pages cannot access his page directly because of CORS restrictions.
* test - returns the `x-ms-client-principal-*` headers; the client uses it to find out who is signed in.

Worker functions:

* codeFromGit - webhook called when the client code is updated in GitHub
* Backup - nightly backup of the places table. We'll write a restore routine when/if we need it.
* BackupCleanup - monthly: keeps one backup per month once they are over 30 days old.
* PicFix - looks for large pictures and reduces them. Triggered by blob upload. Re-uploading the result triggers it again, but the result is under the size threshold, so it stops.

Other apps:
* apps - serves the appshare app
* bunnies - serves the RovingBand app
* bunnyup - upload for the RovingBand app

## Deployment

Needs these app settings: `FUNCTIONS_EXTENSION_VERSION=~4`, `FUNCTIONS_WORKER_RUNTIME=node`, `WEBSITE_NODE_DEFAULT_VERSION=~22` (Windows; or the Node version on Linux), `AzureWebJobsStorage`. Remove `AzureWebJobsDashboard`, which is obsolete. Dependencies must be installed on deployment (`npm install`): `sharp` has native binaries, so install them on the same OS as the app rather than copying a local `node_modules`.
