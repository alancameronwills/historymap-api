const { app } = require("@azure/functions");
const sgMail = require("@sendgrid/mail");

const esc = s => String(s ?? "").replace(/[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// PayPal webhook for tickets bought via moylgrove.wales: emails the buyer their ticket.
app.http("ticketorder", {
    route: "api/ticketorder",
    methods: ["GET", "POST"],
    authLevel: "function",
    handler: async (request, context) => {
        const m = new URLSearchParams(await request.text());
        try {
            const [title, date] = ((m.get("item_name") || "") + "|").split("|"); // Just in case
            const rows = [
                ["Event:", title], ["Date:", date], ["Where:", "Moylgrove Old School Hall, SA43 3BW"],
                ["Tickets:", m.get("quantity")], ["", m.get("option_selection1")], ["", m.get("option_selection2")],
                ["Paid:", "£ " + m.get("mc_gross")], ["Purchased:", m.get("payment_date")],
                ["Paid by:", `${m.get("address_name") || ""} ${m.get("address_zip") || ""}`]
            ];
            const html = "<p>Thanks for ordering tickets from Moylgrove.</p>\n<table>\n"
                + rows.map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join("\n")
                + "\n</table>\n"
                + "<p>This email is your ticket. It would be helpful if you could bring it with you.</p>\n"
                + "<p>Directions: From the middle of Moylgrove, go up the hill SW towards Newport."
                + " The Old School Hall is about 200m on the left. "
                + "<a href='https://goo.gl/maps/DnGV5rveER6mRXkM6'>Streetview</a></p>";
            sgMail.setApiKey(process.env.SENDGRIDKEY2);
            const [res] = await sgMail.send({
                from: "info@moylgrove.wales", to: m.get("payer_email"), subject: "Tickets for Moylgrove", html
            });
            context.log("sent: " + m.get("payer_email") + " " + res.statusCode);
        } catch (e) {
            context.error(e.message);
        }
        return { status: 200, body: "OK" };
    }
});
