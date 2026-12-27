// Azure Table Storage helpers shared by the functions.
//
// The old (v1) table bindings handed back entities as plain objects with PartitionKey and
// RowKey properties (and no Timestamp), and the browser client depends on that shape.
// @azure/data-tables uses partitionKey / rowKey / timestamp instead, so everything that
// leaves the server goes through toLegacy(). It also adds Timestamp, which the old output
// lacked; the client ignores it, and `bunnies` uses it as the default for Updated.
const { TableClient } = require("@azure/data-tables");

const clients = {};

function table(name) {
    if (!clients[name]) {
        clients[name] = TableClient.fromConnectionString(
            process.env.AzureWebJobsStorage, name, { allowInsecureConnection: true });
    }
    return clients[name];
}

// Entity from the SDK -> the shape the client expects.
function toLegacy(e) {
    const { partitionKey, rowKey, timestamp, etag, ...rest } = e;
    return { PartitionKey: partitionKey, RowKey: rowKey, Timestamp: timestamp, ...rest };
}

// All entities in a table (or matching an OData filter), in the legacy shape.
// Unlike the old bindings' `take`, this is not capped.
async function listAll(name, filter) {
    const out = [];
    const options = filter ? { queryOptions: { filter } } : undefined;
    for await (const e of table(name).listEntities(options)) out.push(toLegacy(e));
    return out;
}

// Quote a string for use in an OData filter.
function odata(s) {
    return "'" + String(s).replace(/'/g, "''") + "'";
}

// Copy the named properties from a request body, as strings. Null and undefined are
// skipped, so an Upsert in Replace mode drops them - as the old typed C# entities did.
function pick(body, fields) {
    const out = {};
    for (const f of fields) {
        if (body[f] !== undefined && body[f] !== null) out[f] = String(body[f]);
    }
    return out;
}

// Status code the SDK error carries, or 500.
function statusOf(err) {
    return err && (err.statusCode || err.status) || 500;
}

// One-line description of an SDK error for the logs (the error object itself is huge).
function describe(err) {
    return `${statusOf(err)} ${err && (err.code || err.name) || ""} ${String(err && err.message || err).split("\n")[0].slice(0, 200)}`;
}

module.exports = { table, toLegacy, listAll, odata, pick, statusOf, describe };
