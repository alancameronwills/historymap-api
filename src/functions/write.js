const { app } = require("@azure/functions");
const { table, listAll, pick, statusOf, describe } = require("../../Shared/tables.js");

// Properties a place may carry. Anything else in a request body is ignored.
const PLACE_FIELDS = ["Title", "Subtitle", "Postcode", "Tags", "Latitude", "Longitude", "Zoom",
    "Pic1", "Pic2", "Text", "Year", "DeleteOK", "UpdateTrail", "Principal"];

async function readJson(request) {
    try { return await request.json(); } catch (e) { return null; }
}

function placeEntity(body, extra, fields = PLACE_FIELDS) {
    return {
        partitionKey: String(body.PartitionKey),
        rowKey: String(body.RowKey),
        ...pick(body, fields),
        ...extra
    };
}

// Save a place, replacing the stored one. Requires a signed-in user; the name comes from
// the App Service auth header, falling back to the body (not strict: a virtual client
// could spoof it).
app.http("updateplace", {
    route: "api/updateplace",
    methods: ["PUT"],
    authLevel: "function",
    handler: async (request, context) => {
        const body = await readJson(request);
        if (!body || body.PartitionKey == null || body.RowKey == null) {
            context.log("no place");
            return { status: 400 };
        }
        const user = request.headers.get("x-ms-client-principal-name") || body.User;
        if (!user || !user.trim() || user === "undefined") {
            context.log("no user");
            return { status: 401 };
        }
        try {
            await table("places01").upsertEntity(
                placeEntity(body, { User: user, Updated: new Date() }), "Replace");
            return { status: 204 };
        } catch (e) {
            context.error(describe(e));
            return { status: statusOf(e) };
        }
    }
});

// As updateplace, but for the experimental places02 table; the caller must be the local
// editor or signed in.
app.http("updateplace2", {
    route: "api/updateplace2",
    methods: ["PUT"],
    authLevel: "function",
    handler: async (request, context) => {
        const body = await readJson(request);
        const origin = request.headers.get("origin");
        const user = request.headers.get("x-ms-client-principal-name");
        if (!body || body.PartitionKey == null || body.RowKey == null) return { status: 400 };
        if (!(origin && origin.indexOf("//localhost") >= 0) && !user) return { status: 401 };
        try {
            await table("places02").upsertEntity(placeEntity(body, {}), "Replace");
            return { status: 204 };
        } catch (e) {
            context.error(describe(e));
            return { status: statusOf(e) };
        }
    }
});

// Mark a place deleted. Body: {RowKey}.
app.http("remove", {
    route: "api/remove",
    methods: ["PUT"],
    authLevel: "function",
    handler: async (request, context) => {
        const body = await readJson(request);
        if (!body || body.RowKey == null) return { status: 400 };
        try {
            await table("places01").updateEntity(
                { partitionKey: "p1", rowKey: String(body.RowKey), Deleted: "1" }, "Merge");
            return { status: 204 };
        } catch (e) {
            context.error(describe(e));
            return { status: statusOf(e) };
        }
    }
});

// RovingBand upload: merges the place, or deletes it if it has no title and no text.
app.http("bunnyup", {
    route: "api/bunnyup",
    methods: ["PUT"],
    authLevel: "function",
    handler: async (request, context) => {
        const body = await readJson(request);
        if (!body || body.PartitionKey == null || body.RowKey == null) {
            context.log("NO PLACE");
            return { status: 400 };
        }
        // Not strict about getting the user from headers - could be spoofed by a virtual client.
        const user = request.headers.get("x-ms-client-principal-name") || body.User;
        if (!user || !user.trim()) {
            context.log("NO USER");
            return { status: 401 };
        }
        const t = table("places01");
        try {
            if (!(body.Title || "").trim() && !(body.Text || "").trim()) {
                context.log("Delete place");
                await t.deleteEntity(String(body.PartitionKey), String(body.RowKey));
                return { status: 204 };
            }
            const entity = placeEntity(
                { ...body, Postcode: body.Postcode ?? "", Subtitle: body.Subtitle ?? "", Year: body.Year ?? "" },
                { User: user, Updated: new Date() },
                PLACE_FIELDS.filter(f => f !== "Tags"));
            await t.upsertEntity(entity, "Merge");
            return { status: 204 };
        } catch (e) {
            context.error(describe(e));
            return { status: statusOf(e) };
        }
    }
});

// Hands out the next place id: a counter kept in the places table.
app.http("index", {
    route: "api/index",
    methods: ["GET", "POST"],
    authLevel: "anonymous",
    handler: async (request, context) => {
        const t = table("places01");
        for (let attempt = 0; attempt < 5; attempt++) {
            const row = await t.getEntity("p1", "index");
            const next = Number(row.index) + 1;
            try {
                await t.updateEntity({ partitionKey: "p1", rowKey: "index", index: next }, "Merge",
                    { etag: row.etag });
                context.log(`index=${next}`);
                return { body: String(next), headers: { "content-type": "text/plain" } };
            } catch (e) {
                if (statusOf(e) !== 412) throw e; // someone else incremented first - go again
            }
        }
        return { status: 503, body: "Contention on index" };
    }
});

// The appshare app: optionally stores one entry, then lists them all.
app.http("apps", {
    route: "api/apps",
    methods: ["GET", "POST"],
    authLevel: "anonymous",
    handler: async (request) => {
        const body = request.method === "POST" ? await readJson(request) : null;
        if (body && body.PartitionKey != null && body.RowKey != null) {
            await table("apps").upsertEntity({
                partitionKey: String(body.PartitionKey),
                rowKey: String(body.RowKey),
                ...pick(body, ["User", "App", "Link"])
            }, "Replace");
        }
        return { jsonBody: await listAll("apps") };
    }
});
