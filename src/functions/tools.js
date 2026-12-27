const { app } = require("@azure/functions");
const { container } = require("../../Shared/blobs.js");

// The client's sign-in check. App Service authentication adds x-ms-client-principal-*
// headers to requests from signed-in users; the client reads them out of this response.
app.http("test", {
    route: "api/test",
    authLevel: "anonymous",
    handler: async (request) => {
        const headers = {};
        for (const [k, v] of request.headers) {
            if (k.startsWith("x-ms-client-principal")) headers[k] = v;
        }
        return { jsonBody: { headers } };
    }
});

// Is the signed-in user in the Roles app setting's "residents" list?
app.http("private", {
    route: "api/private",
    authLevel: "anonymous",
    handler: async (request) => {
        const roles = JSON.parse(process.env.Roles || "[]");
        const names = roles.filter(r => r.r.indexOf("residents") >= 0).map(r => r.n);
        const name = request.headers.get("x-ms-client-principal-name") || "";
        return { status: names.indexOf(name) >= 0 ? 200 : 401, body: name };
    }
});

// Keys for the client, from app settings named Client_*.
app.http("Keys", {
    route: "api/Keys",
    methods: ["GET", "POST"],
    authLevel: "function",
    handler: async () => {
        const keys = {};
        for (const k of Object.keys(process.env)) {
            if (k.startsWith("Client_")) keys[k] = process.env[k];
        }
        return { jsonBody: keys };
    }
});

// Relays the <article> of an external blog page (such as Glen Johnson's), which the
// client can't fetch directly because of CORS.
app.http("fetch", {
    route: "api/fetch",
    methods: ["GET"],
    authLevel: "function",
    handler: async (request) => {
        const src = request.query.get("src");
        try {
            const result = await fetch("http://" + src, { redirect: "follow" });
            let article = await result.text();
            const ix1 = article.indexOf("<article ");
            const ix2 = article.indexOf("</article>");
            if (ix1 >= 0 && ix2 >= ix1) {
                article = "<!DOCTYPE HTML><html><body>" + article.substring(ix1, ix2) + "</body></html>";
            }
            article = article.replace(/<a /gi, "<a target='blog' ");
            return { status: 200, body: article, headers: { "content-type": "text/html; charset=UTF-8" } };
        } catch (e) {
            return { status: 400, body: String(e.message || e) };
        }
    }
});

// --- GitHub webhook: copy changed client files from GitHub into the code container ---

const MIME = {
    ".htm": "text/html", ".html": "text/html", ".css": "text/css", ".js": "application/javascript",
    ".json": "application/json", ".md": "text/markdown", ".txt": "text/plain", ".xml": "application/xml",
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
    ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webp": "image/webp",
    ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".woff": "font/woff", ".woff2": "font/woff2"
};

function mime(filename) {
    const m = /\.[^./]+$/.exec(filename);
    return (m && MIME[m[0].toLowerCase()]) || "application/octet-stream";
}

app.http("codeFromGit", {
    route: "api/codeFromGit",
    methods: ["GET", "POST"],
    authLevel: "anonymous",
    handler: async (request, context) => {
        // GitHub posts either application/json or a form with a `payload` field.
        const data = await request.text();
        let payload = null;
        try {
            payload = data.startsWith("payload=")
                ? JSON.parse(new URLSearchParams(data).get("payload"))
                : data ? JSON.parse(data) : null;
        } catch (e) {
            context.warn("Unreadable webhook payload");
        }
        const files = new Set();
        for (const c of (payload && payload.commits) || []) {
            for (const f of [...(c.added || []), ...(c.modified || [])]) files.add(f);
        }

        let response = "Files: ";
        let ok = true;
        const code = container("code");
        for (const filename of files) {
            try {
                // Never write outside history/
                if (filename.split("/").some(s => s === ".." || s === ".")) throw new Error("bad path");
                const raw = await fetch("https://raw.githubusercontent.com/alancameronwills/historymap/master/"
                    + filename.split("/").map(encodeURIComponent).join("/"));
                if (!raw.ok) throw new Error(`${raw.status} ${raw.statusText}`);
                const bytes = Buffer.from(await raw.arrayBuffer());
                await code.getBlockBlobClient("history/" + filename)
                    .uploadData(bytes, { blobHTTPHeaders: { blobContentType: mime(filename) } });
                context.log("Got " + filename);
                response += filename + ", ";
            } catch (e) {
                response += "/*" + filename + ": " + e.message + "*/";
                context.error(filename + " " + e.message);
                ok = false;
            }
        }
        return { status: ok ? 200 : 404, body: response };
    }
});
