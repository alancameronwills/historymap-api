const { app } = require("@azure/functions");
const ZoneFilter = require("../../Shared/ZoneFilter.js");
const { listAll, odata } = require("../../Shared/tables.js");

// Places in the selected geo zones, plus principals anywhere.
// z is a selection of geo zones: moylgrove, cardigan, stdogmaels, ....
// A principal is a pin representing a whole town.
app.http("places", {
    route: "api/places",
    authLevel: "anonymous",
    handler: async (request, context) => {
        const all = await listAll("places01");
        const z = request.query.get("z");
        let out;
        if (z) {
            const f = new ZoneFilter(z);
            out = all.filter(place => {
                const inZone = !!f.ok(place);
                // Flag a principal that is within a selected zone.
                if (inZone && place.Principal) place.Principal = -1;
                return inZone || place.Principal;
            });
        } else {
            out = all.filter(place => {
                if (place.Principal) place.Principal = -1;
                return !(place.Deleted == "1");
            });
        }
        // `fields` is used by the place editor to get just the index.
        if (request.query.get("fields")) {
            out = out.map(x => ({ RowKey: x.RowKey, Title: x.Title }));
        }
        context.log(out.length);
        return { jsonBody: out };
    }
});

// A single place, given its id. Also reports the zone it lies in.
app.http("place", {
    route: "api/place",
    methods: ["GET"],
    authLevel: "anonymous",
    handler: async (request) => {
        const id = request.query.get("id");
        const out = id ? await listAll("places01", `RowKey eq ${odata(id)}`) : [];
        if (out.length > 0) {
            out[0].HomeZone = new ZoneFilter(null).ok(out[0]);
        }
        return { status: out.length > 0 ? 200 : 400, jsonBody: out };
    }
});

// Experimental second table. Only for the local editor or a signed-in user.
app.http("places02", {
    route: "api/places02",
    authLevel: "anonymous",
    handler: async (request) => {
        const origin = request.headers.get("origin");
        if ((origin && origin.indexOf("//localhost") > 0) ||
            request.headers.get("x-ms-client-principal-id")) {
            return { jsonBody: await listAll("places02") };
        }
        return { status: 401 };
    }
});

// Places for the RovingBand app, optionally only those updated after a given time.
app.http("bunnies", {
    route: "api/bunnies",
    methods: ["GET"],
    authLevel: "anonymous",
    handler: async (request) => {
        const all = await listAll("places01");
        const after = request.query.get("after");
        if (after) {
            return {
                jsonBody: all.filter(p =>
                    p.Updated ? new Date(p.Updated).toISOString().localeCompare(after) > 0 : false)
            };
        }
        return { jsonBody: all.map(p => { if (!p.Updated) p.Updated = p.Timestamp; return p; }) };
    }
});
