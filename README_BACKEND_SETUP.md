# ZORVEX marketplace backend

## Render environment variables
Set these privately in the Render service dashboard:

- `NODE_ENV=production`
- `OWNER_EMAIL=omosungolden811@gmail.com`
- `SESSION_SECRET`: generate a long random value (at least 32 characters)
- `DATABASE_URL`: the **Internal Database URL** from the Render PostgreSQL database
- `GOOGLE_CLIENT_ID`: from Google Auth Platform
- `GOOGLE_CLIENT_SECRET`: from Google Auth Platform
- `GOOGLE_CALLBACK_URL=https://YOUR-RENDER-SERVICE.onrender.com/auth/google/callback`

Never commit OAuth secrets or database credentials to GitHub.

## Google OAuth
In Google Auth Platform > Clients > your Web application, add the exact service callback URL above under Authorized redirect URIs. Add the deployed site origin under Authorized JavaScript origins if the Google console asks for it.

## Current API
- `GET /health`
- `GET /api/config`
- `GET /api/me`
- `GET /api/listings`
- `POST /api/listings` (owner or verified vendor)
- `PATCH /api/admin/vendors/:userId` (owner only)
- `POST /api/orders`
- `GET /api/orders`

The server creates its PostgreSQL tables at startup. Checkout currently creates an order request only; no payment processor is connected and no payment is collected.
