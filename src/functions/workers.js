const { app } = require("@azure/functions");
const sharp = require("sharp");
const { listAll } = require("../../Shared/tables.js");
const { container } = require("../../Shared/blobs.js");

const BACKUP_CONTAINER = "placesbackup";

// Nightly: dump the places table to a blob named by timestamp, e.g. 2026-12-27T05-00-00Z.
// No restore routine yet - the blobs are the whole table as JSON.
app.timer("Backup", {
    schedule: "0 0 5 * * *",
    handler: async (timer, context) => {
        const places = await listAll("places01");
        const c = container(BACKUP_CONTAINER);
        await c.createIfNotExists();
        const name = new Date().toISOString().replace(/\.\d+Z$/, "Z").replace(/:/g, "-");
        const body = JSON.stringify(places);
        await c.getBlockBlobClient(name).upload(body, Buffer.byteLength(body),
            { blobHTTPHeaders: { blobContentType: "application/json" } });
        context.log(`Backed up ${places.length} places to ${name}`);
    }
});

// Monthly: thin out old backups. Of the backups more than 30 days old, keep only the first
// of each month.
app.timer("BackupCleanup", {
    schedule: "0 33 3 1 * *",
    handler: async (timer, context) => {
        const c = container(BACKUP_CONTAINER);
        const monthAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
        const toClean = [];
        let prvsMonth = -1;
        // Listing is in name order, which is date order.
        for await (const blob of c.listBlobsFlat()) {
            if (!blob.name.startsWith("20")) continue;
            const filedate = new Date(blob.name.substring(0, 10));
            if (isNaN(filedate)) continue;
            const month = filedate.getUTCFullYear() * 12 + filedate.getUTCMonth();
            if (filedate.getTime() < monthAgo && month === prvsMonth) {
                toClean.push(blob.name);
            } else {
                prvsMonth = month;
            }
        }
        for (const name of toClean) {
            context.log("delete " + name);
            await c.deleteBlob(name);
        }
        context.log("cleaned: " + toClean.length);
    }
});

// Shrinks big pictures uploaded to history-img. Replacing the blob fires the trigger again,
// but the result is under the size threshold so it stops there.
// Flex Consumption only supports Event Grid blob triggers: the storage account needs an
// Event Grid subscription (BlobCreated, subject prefix /blobServices/default/containers/history-img/)
// that delivers to this function's blobs extension endpoint. Locally, Azurite has no Event Grid,
// so this function won't fire; call the handler directly to test it.
app.storageBlob("PicFix", {
    path: "history-img/{name}",
    connection: "AzureWebJobsStorage",
    source: "EventGrid",
    handler: async (blob, context) => {
        const name = context.triggerMetadata.name;
        context.log(`Processing pic ${name}, ${blob.length} bytes`);
        if (blob.length <= 1e6) return;
        const out = await sharp(blob)
            .rotate() // apply EXIF orientation, which is dropped from the output
            .resize(1200, 1200, { fit: "inside", withoutEnlargement: true })
            .jpeg({ quality: 50 })
            .toBuffer();
        context.log(` - resized to ${out.length}`);
        await container("history-img").getBlockBlobClient(name)
            .uploadData(out, { blobHTTPHeaders: { blobContentType: "image/jpeg" } });
    }
});
