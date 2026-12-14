const express = require("express");
const session = require("express-session");
const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const { Pool } = require("pg");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const OWNER_EMAIL = (process.env.OWNER_EMAIL || "").toLowerCase();
const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL.includes("localhost")
        ? false
        : { rejectUnauthorized: false }
    })
  : null;

app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false }));

if (!process.env.SESSION_SECRET) {
  console.error("SESSION_SECRET is required. Add it in Render environment variables.");
}
app.use(session({
  name: "zorvex.sid",
  secret: process.env.SESSION_SECRET || "missing-secret-configure-in-render",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));
app.use(passport.initialize());
app.use(passport.session());

passport.serializeUser((user, done) => done(null, user));
passport.deserializeUser((user, done) => done(null, user));

const callbackURL = process.env.GOOGLE_CALLBACK_URL;
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && callbackURL) {
  passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL
  }, async (_accessToken, _refreshToken, profile, done) => {
    try {
      const emailEntry = (profile.emails || []).find(e => e.verified !== false);
      const email = (emailEntry?.value || "").toLowerCase();
      if (!email) return done(null, false, { message: "Google did not provide a verified email." });
      if (pool) {
        const result = await pool.query(
          `INSERT INTO users (google_id, email, display_name, avatar_url)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (google_id) DO UPDATE SET
             email = EXCLUDED.email,
             display_name = EXCLUDED.display_name,
             avatar_url = EXCLUDED.avatar_url,
             updated_at = NOW()
           RETURNING id, google_id, email, display_name, avatar_url, vendor_verified, created_at`,
          [profile.id, email, profile.displayName || "ZORVEX user", profile.photos?.[0]?.value || null]
        );
        return done(null, result.rows[0]);
      }
      return done(null, {
        google_id: profile.id, email, display_name: profile.displayName || "ZORVEX user",
        avatar_url: profile.photos?.[0]?.value || null
      });
    } catch (err) { return done(err); }
  }));
}

async function requireDb(req, res, next) {
  if (!pool) return res.status(503).json({ error: "Database is not connected yet." });
  next();
}
function isOwner(req) {
  return !!req.user && !!OWNER_EMAIL && req.user.email.toLowerCase() === OWNER_EMAIL;
}
function requireAuth(req, res, next) {
  if (!req.isAuthenticated?.()) return res.status(401).json({ error: "Please sign in with Google." });
  next();
}
function requireOwner(req, res, next) {
  if (!isOwner(req)) return res.status(403).json({ error: "Owner permission required." });
  next();
}
async function initDb() {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      google_id TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      avatar_url TEXT,
      vendor_verified BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS listings (
      id BIGSERIAL PRIMARY KEY,
      seller_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      game TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price_ngn BIGINT NOT NULL CHECK (price_ngn > 0),
      image_url TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','sold')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS orders (
      id BIGSERIAL PRIMARY KEY,
      listing_id BIGINT NOT NULL REFERENCES listings(id),
      buyer_id BIGINT NOT NULL REFERENCES users(id),
      seller_id BIGINT NOT NULL REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','accepted','payment_pending','paid_pending_review','completed','cancelled')),
      buyer_note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS listings_status_created_idx ON listings(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS orders_buyer_idx ON orders(buyer_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS orders_seller_idx ON orders(seller_id, created_at DESC);
  `);
}

app.get("/health", (_req, res) => res.json({
  ok: true, service: "zorvex-marketplace",
  database: !!pool,
  googleConfigured: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && callbackURL)
}));
app.get("/api/config", (_req, res) => res.json({
  googleSignInEnabled: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && callbackURL),
  databaseConnected: !!pool,
  currency: "NGN"
}));

app.get("/auth/google", (req, res, next) => {
  if (!process.env.GOOGLE_CLIENT_ID || !callbackURL) return res.status(503).send("Google sign-in is not configured yet.");
  passport.authenticate("google", { scope: ["profile", "email"], state: true })(req, res, next);
});
app.get("/auth/google/callback",
  passport.authenticate("google", { failureRedirect: "/?signin=failed" }),
  (req, res) => res.redirect("/")
);
app.post("/auth/logout", (req, res, next) => req.logout(err => {
  if (err) return next(err);
  req.session.destroy(() => res.json({ ok: true }));
}));
app.get("/api/me", (req, res) => {
  if (!req.isAuthenticated?.()) return res.json({ user: null });
  res.json({ user: { ...req.user, isOwner: isOwner(req) } });
});

app.get("/api/listings", async (req, res) => {
  if (!pool) return res.status(503).json({ error: "Database is not connected yet." });
  try {
    const { rows } = await pool.query(
      `SELECT l.id, l.title, l.game, l.category, l.description, l.price_ngn, l.image_url, l.created_at,
              u.display_name AS seller_name, u.vendor_verified
       FROM listings l JOIN users u ON u.id = l.seller_id
       WHERE l.status = 'active' ORDER BY l.created_at DESC LIMIT 200`
    );
    res.json({ listings: rows });
  } catch (e) { res.status(500).json({ error: "Could not load listings." }); }
});

app.post("/api/listings", requireAuth, requireDb, async (req, res) => {
  if (!isOwner(req) && !req.user.vendor_verified) {
    return res.status(403).json({ error: "Only the owner and verified vendors can publish listings." });
  }
  const { title, game, category, description = "", price_ngn, image_url = null } = req.body || {};
  const price = Number(price_ngn);
  if (!title?.trim() || !game?.trim() || !category?.trim() || !Number.isSafeInteger(price) || price <= 0) {
    return res.status(400).json({ error: "Enter a title, game, category and valid price in NGN." });
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO listings (seller_id,title,game,category,description,price_ngn,image_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.user.id, title.trim(), game.trim(), category.trim(), String(description).slice(0,4000), price, image_url]
    );
    res.status(201).json({ listing: rows[0] });
  } catch (e) { res.status(500).json({ error: "Could not create listing." }); }
});

app.patch("/api/admin/vendors/:userId", requireAuth, requireOwner, requireDb, async (req, res) => {
  const verified = req.body?.verified;
  if (typeof verified !== "boolean") return res.status(400).json({ error: "verified must be true or false." });
  try {
    const { rows } = await pool.query(
      "UPDATE users SET vendor_verified=$1, updated_at=NOW() WHERE id=$2 RETURNING id,email,display_name,vendor_verified",
      [verified, req.params.userId]
    );
    if (!rows.length) return res.status(404).json({ error: "User not found." });
    res.json({ user: rows[0] });
  } catch (e) { res.status(500).json({ error: "Could not update vendor status." }); }
});

app.post("/api/orders", requireAuth, requireDb, async (req, res) => {
  const listingId = Number(req.body?.listing_id);
  const note = String(req.body?.buyer_note || "").slice(0,1000);
  if (!Number.isSafeInteger(listingId) || listingId <= 0) return res.status(400).json({ error: "Invalid listing." });
  try {
    const { rows } = await pool.query(
      `INSERT INTO orders (listing_id,buyer_id,seller_id,buyer_note)
       SELECT id,$2,seller_id,$3 FROM listings WHERE id=$1 AND status='active' AND seller_id<>$2
       RETURNING *`,
      [listingId, req.user.id, note]
    );
    if (!rows.length) return res.status(404).json({ error: "Listing unavailable or you cannot order your own listing." });
    res.status(201).json({ order: rows[0] });
  } catch (e) { res.status(500).json({ error: "Could not create order." }); }
});

app.get("/api/orders", requireAuth, requireDb, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT o.*, l.title AS listing_title, b.display_name AS buyer_name, s.display_name AS seller_name
       FROM orders o JOIN listings l ON l.id=o.listing_id
       JOIN users b ON b.id=o.buyer_id JOIN users s ON s.id=o.seller_id
       WHERE o.buyer_id=$1 OR o.seller_id=$1 ORDER BY o.created_at DESC LIMIT 200`,
      [req.user.id]
    );
    res.json({ orders: rows });
  } catch (e) { res.status(500).json({ error: "Could not load orders." }); }
});

app.use(express.static(path.join(__dirname)));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Unexpected server error." });
});

initDb().then(() => {
  app.listen(PORT, () => console.log(`ZORVEX marketplace listening on ${PORT}`));
}).catch(err => {
  console.error("Database initialization failed:", err.message);
  process.exit(1);
});
