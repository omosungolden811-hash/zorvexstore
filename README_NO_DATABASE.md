# ZORVEX — no-database marketplace

This version uses a static product catalogue and a small Express server. It does not use PostgreSQL, Supabase, user accounts, or a database.

## Who can publish listings?
Only the GitHub repository owner (or a collaborator explicitly granted write access) can change the live catalogue. Customers cannot publish products from the website.

## Add or update products from your phone
1. Open [products.json](https://github.com/omosungolden811-hash/zorvexstore/edit/main/products.json).
2. Tap the pencil / Edit button.
3. Add product objects inside the array, separated by commas.
4. Commit the change to the main branch. Render redeploys if auto-deploy is enabled.

Example:
```json
[
  {
    "id": "perm-dragon-001",
    "name": "Permanent Dragon",
    "category": "Blox Fruits",
    "desc": "Permanent Dragon game pass.",
    "price": 25000,
    "stock": 2,
    "image": "https://example.com/dragon.jpg"
  }
]
```

Use a publicly accessible HTTPS image URL or an image path committed to this repository. Price is in NGN. Set stock to 0 to show the item as out of stock.

## Orders
The order form opens the customer's email app and prepares an email to the store owner. No order records are stored online. This means no online order dashboard, shared order history, payment verification, or automatic delivery.

## Render
Keep the existing Render web service connected to this repository. Build command: npm install. Start command: npm start. No database URL or Google OAuth environment variables are needed.
