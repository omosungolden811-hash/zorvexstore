const express = require("express");
const path = require("path");
const app = express();
const PORT = process.env.PORT || 3000;
// Lightweight in-memory visit counter (resets when this process restarts).
let siteVisits = 0;
app.disable("x-powered-by");
app.use(express.static(__dirname, { extensions: ["html"] }));
app.get("/api/visits", (_req, res) => res.set("Cache-Control", "no-store").json({ visits: siteVisits }));
app.post("/api/visits", (_req, res) => {
  siteVisits += 1;
  res.set("Cache-Control", "no-store").json({ visits: siteVisits });
});
app.get("/health", (_req, res) => res.json({ ok: true, service: "zorvex-static-marketplace", database: false }));
app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.listen(PORT, () => console.log(`ZORVEX static marketplace listening on ${PORT}`));
