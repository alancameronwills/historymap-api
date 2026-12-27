const { app } = require("@azure/functions");
const { listAll } = require("../../Shared/tables.js");

// Case-insensitive regex match of a query parameter; no parameter matches everything.
// Returns null if the pattern isn't a valid regex.
function matcher(pattern) {
    if (!pattern) return () => true;
    try {
        const re = new RegExp(pattern, "i");
        return value => re.test(value);
    } catch (e) {
        return null;
    }
}

// Searchable person records tied to places. `fields` maps query parameters to
// the table's column names.
function lookup(name, tableName, f) {
    app.http(name, {
        route: "api/" + name,
        methods: ["GET"],
        authLevel: "anonymous",
        handler: async (request) => {
            const q = k => request.query.get(k);
            const first = matcher(q("first")), last = matcher(q("last"));
            if (!first || !last) return { status: 400, body: "Bad name pattern" };
            const year = Number(q("year"));
            const rows = await listAll(tableName);
            return {
                jsonBody: rows.filter(x =>
                    first(x[f.first]) && last(x[f.last])
                    && (!q("year") || x[f.year] >= year - 1 && x[f.year] <= year + 1)
                    && (!q("place") || x[f.place] == q("place")))
            };
        }
    });
}

lookup("census", "census", { first: "GivenNames", last: "Surname", year: "YoB", place: "PlaceId" });
lookup("graves", "graves", { first: "firstNames", last: "lastName", year: "yob", place: "assigned" });
