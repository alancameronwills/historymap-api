// Replaces proxies.json (Azure Functions proxies are retired in the v4 runtime).
//
// Client code, images and audio-visual files live in public-read blob containers.
// These functions relay them from the site's own URLs, so pages keep working with
// same-origin paths and App Service sign-in. Range and conditional headers are
// forwarded, so audio/video seeking and browser caching behave as before.
const { app } = require("@azure/functions");

// Stream response bodies rather than buffering them - the audio/video files can be large.
app.setup({ enableHttpStream: true });

const BLOB_BASE = (process.env.BLOB_BASE_URL || "https://moylgrovehistory.blob.core.windows.net")
    .replace(/\/+$/, "");

const FORWARD_REQUEST = ["range", "if-none-match", "if-modified-since", "if-match", "if-unmodified-since"];
const PASS_RESPONSE = ["content-type", "content-length", "content-range", "accept-ranges",
    "etag", "last-modified", "cache-control", "content-disposition", "content-language"];

// Relay one blob. `path` is container-relative, e.g. "history/index.htm".
async function relay(request, container, path) {
    const segments = path.split("/");
    // Never let a request climb out of its container.
    if (segments.some(s => s === "" || s === "." || s === ".." || s.includes("\\"))) {
        return { status: 404 };
    }
    const url = `${BLOB_BASE}/${container}/${segments.map(encodeURIComponent).join("/")}`;
    const headers = { "accept-encoding": "identity" };
    for (const h of FORWARD_REQUEST) {
        const v = request.headers.get(h);
        if (v) headers[h] = v;
    }
    const upstream = await fetch(url, { method: request.method === "HEAD" ? "HEAD" : "GET", headers });
    const out = {};
    for (const h of PASS_RESPONSE) {
        const v = upstream.headers.get(h);
        if (v) out[h] = v;
    }
    return { status: upstream.status, headers: out, body: upstream.body };
}

// Site root and /h/ go to the main page, keeping the query string (e.g. ?place=...).
function toHome(request) {
    return { status: 307, headers: { location: "/h/index.htm" + new URL(request.url).search } };
}

const GET_HEAD = ["GET", "HEAD"];

app.http("redirect", {
    route: "api/redirect",
    methods: ["GET", "POST"],
    authLevel: "anonymous",
    handler: async (request) => toHome(request)
});

// The site root. Routes must not overlap: the Functions host doesn't prefer literal routes
// over catch-alls, so a catch-all here would shadow GET /api/*.
app.http("home", {
    route: "/",
    methods: GET_HEAD,
    authLevel: "anonymous",
    handler: async (request) => toHome(request)
});

// Fixed files served from the code container's history/ folder.
const FIXED = {
    favicon: ["favicon.ico", "favicon.ico"],
    googleverify: ["google0de639b3e4ad4ba7.html", "google0de639b3e4ad4ba7.html"]
};
for (const [name, [route, file]] of Object.entries(FIXED)) {
    app.http(name, {
        route,
        methods: GET_HEAD,
        authLevel: "anonymous",
        handler: async (request) => relay(request, "code", "history/" + file)
    });
}

// Client code: /h/... -> code/history/...
app.http("codeFromBlob", {
    route: "h/{*file}",
    methods: GET_HEAD,
    authLevel: "anonymous",
    handler: async (request) => {
        const file = request.params.file;
        return file ? relay(request, "code", "history/" + file) : toHome(request);
    }
});

// /images/... -> history-img/...,  /av/... -> audiovis/...,  /bunnypic/... -> bunny-img/...
for (const [name, route, container] of [
    ["images", "images", "history-img"],
    ["av", "av", "audiovis"],
    ["bunnypic", "bunnypic", "bunny-img"]]) {
    app.http(name, {
        route: route + "/{*file}",
        methods: GET_HEAD,
        authLevel: "anonymous",
        handler: async (request) => request.params.file
            ? relay(request, container, request.params.file)
            : { status: 404 }
    });
}
