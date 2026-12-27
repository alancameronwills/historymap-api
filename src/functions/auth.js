const { app } = require("@azure/functions");
const {
    StorageSharedKeyCredential, AccountSASPermissions, AccountSASServices,
    AccountSASResourceTypes, SASProtocol, generateAccountSASQueryParameters
} = require("@azure/storage-blob");

// Account SAS, valid for 24 hours, for blob and table storage.
// SASCONNECTIONSTRING must be an account-key connection string.
function accountSasToken() {
    const parts = Object.fromEntries(
        process.env.SASCONNECTIONSTRING.split(";").filter(Boolean).map(p => {
            const i = p.indexOf("=");
            return [p.slice(0, i), p.slice(i + 1)];
        }));
    const credential = new StorageSharedKeyCredential(parts.AccountName, parts.AccountKey);
    const permissions = new AccountSASPermissions();
    Object.assign(permissions, { read: true, write: true, list: true, add: true, update: true, delete: true });
    const services = new AccountSASServices();
    services.blob = true;
    services.table = true;
    const resourceTypes = new AccountSASResourceTypes();
    resourceTypes.object = true;
    return generateAccountSASQueryParameters({
        permissions,
        services: services.toString(),
        resourceTypes: resourceTypes.toString(),
        expiresOn: new Date(Date.now() + 24 * 60 * 60 * 1000),
        protocol: SASProtocol.HttpsAndHttp
    }, credential).toString();
}

// Exchanges a Google OAuth token (Authorization header) for a storage SAS.
// The client pulls <sas>...</sas> and <user>...</user> out of the HTML that comes back.
app.http("auth", {
    route: "api/auth",
    methods: ["GET", "POST"],
    authLevel: "function",
    handler: async (request, context) => {
        const s = ["<qq>"];
        try {
            const auth = request.headers.get("authorization");
            const referer = request.headers.get("referer") || "";
            if (!auth || !auth.trim()) {
                s.push("<h3>No authorization passed from signed-in page</h3>");
            } else if (!referer.includes("google")) {
                s.push("<h3>No referer - can't identify sign-in authority</h3>");
            } else {
                const g = await fetch("https://www.googleapis.com/oauth2/v2/userinfo",
                    { headers: { authorization: auth } });
                const gresponse = await g.text();
                if (/"id": *"[0-9]{5}/.test(gresponse)) {
                    s.push("<sas>" + accountSasToken() + "</sas>");
                } else {
                    s.push("<h3>No id in user info from Google</h3>");
                }
                s.push("<h2>Google User</h2>", "<pre><user>", gresponse, "</user></pre>");
            }
        } catch (e) {
            context.error(e);
            s.push("<h3>Exception in id function</h3><pre>" + String(e.message).replace(/</g, "&lt;") + "</pre>");
        }
        s.push("</qq>");
        return { status: 200, body: s.join("\n"), headers: { "content-type": "text/html; charset=utf-8" } };
    }
});
