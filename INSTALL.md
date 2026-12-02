# Installation guide

This guide walks through installing **StockFlow POS** from a clean machine. It covers local MongoDB and MongoDB Atlas, environment configuration, first-admin setup, verification and troubleshooting.

---

## 1. Requirements

| Requirement | Version | Notes |
| --- | --- | --- |
| Node.js | **18 or newer** (tested on 25) | Includes `npm` |
| MongoDB | **6 or newer** | Local server, Docker, or MongoDB Atlas |
| Browser | Current Chrome, Edge, Firefox or Safari | JavaScript and cookies enabled |

No frontend build tools, bundlers or frameworks are required.

Check your versions:

```bash
node --version
npm --version
```

---

## 2. Get the project

Place the project folder anywhere, then open a terminal in it:

```bash
cd "Inventory and point of sale"
```

---

## 3. Install dependencies

```bash
npm install
```

This installs Express, Mongoose, dotenv, cors and morgan.

---

## 4. Create the environment file

Copy the example file.

PowerShell:

```powershell
Copy-Item .env.example .env
```

macOS / Linux:

```bash
cp .env.example .env
```

Open `.env` and configure it.

### Local MongoDB configuration

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/stockflow_pos
NODE_ENV=development

TRUST_PROXY=
APP_URL=http://localhost:5000

ADMIN_EMAIL=your-admin@gmail.com
ADMIN_PASSWORD=ChangeMe123!

STORE_FREE_SHIPPING_THRESHOLD=50
STORE_SHIPPING_FEE=5
```

### MongoDB Atlas configuration

```env
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>/stockflow_pos?retryWrites=true&w=majority
```

Remember to add your current IP address to the Atlas network access list.

### Environment variable reference

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | No | Express port (default `5000`) |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `NODE_ENV` | No | `development` or `production` |
| `TRUST_PROXY` | No | `true` or a hop count when behind a reverse proxy |
| `APP_URL` | No | Public base URL used in password reset links |
| `ADMIN_EMAIL` | For admin sign-up | Admin email; also bootstraps the first admin when no users exist |
| `ADMIN_PASSWORD` | For admin sign-up | Admin password; also bootstraps the first admin when no users exist |
| `STORE_FREE_SHIPPING_THRESHOLD` | No | Subtotal that unlocks free delivery (default `50`) |
| `STORE_SHIPPING_FEE` | No | Delivery fee below the threshold (default `5`) |

> **Keep `.env` private.** It contains database and administrator credentials.

---

## 5. Start MongoDB

### Option A — local service

If MongoDB is installed as a Windows service or a system service, make sure it is running.

### Option B — run `mongod` manually

```bash
mongod --dbpath C:\data\db
```

Create the folder first if it does not exist:

```powershell
New-Item -ItemType Directory -Force C:\data\db
```

### Option C — Docker

```bash
docker run -d --name stockflow-mongo -p 27017:27017 -v stockflow-data:/data/db mongo:7
```

### Option D — Atlas

No local database is needed. Use the Atlas connection string from step 4 and continue.

---

## 6. Optional: seed demo data

```bash
npm run seed
```

This inserts demo products and sales so the dashboard and reports are populated immediately.

> **Warning:** the seed script clears the `products`, `sales`, `stockmovements` and `counters` collections first. Do not run it against a database you care about.

If you skip seeding, the app starts empty and you can add products from **Products & Stock**.

---

## 7. Start the app

```bash
npm start
```

For development with automatic restart:

```bash
npm run dev
```

Expected output:

```text
[database] connected to .../stockflow_pos
[server] StockFlow POS running at http://localhost:5000
```

Open:

- Staff dashboard — **http://localhost:5000/**
- Customer storefront — **http://localhost:5000/store.html**

> If you changed `PORT`, use that port instead of `5000`.

---

## 8. Create the first administrator

There are two ways to create the first admin. Both use `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`.

### Option A — bootstrap credentials

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` **before the first start**. When the `users` collection is empty, the app creates that administrator automatically.

### Option B — Admin sign up

Open the staff page and choose **Admin sign up**. Enter the same `ADMIN_EMAIL` as the email and the `ADMIN_PASSWORD` value in the **Admin password from .env** field. No other email or passcode can create an administrator.

Sign in with the admin account, then use the **Admin panel** to create manager and cashier accounts.

### Customer accounts

Customers use the separate **Sign in / Create account** controls on `/store.html`. Customer accounts cannot open the staff dashboard, admin panel or audit logs, and a customer must be signed in before placing an order.

### Roles

| Role | Can do |
| --- | --- |
| `customer` | Sign in to the storefront, place orders and view their own order history |
| `admin` | Everything: team accounts, roles, audit logs, products, stock, sales, voids, online orders |
| `manager` | Products, stock, sales, voids and online orders |
| `cashier` | POS sales, sales history, reports and receipts; view-only catalogue |

Role checks run on the server, not just in the browser.

---

## 9. Verify the installation

1. Sign in at `http://localhost:5000/`.
2. The dashboard shows stat cards and any seeded sales.
3. Open **Products & Stock** and create a product with stock.
4. Open **Point of Sale**, add the product to the cart and complete a sale.
5. Open **Sales History** and confirm the sale appears.
6. Open **Daily Report** and confirm today's totals.
7. Open `http://localhost:5000/store.html` in a new tab.
8. Add a product to the cart, click **Checkout** and confirm the customer sign-in prompt appears.
9. Create a customer account, complete a checkout with **Cash on delivery**, and confirm the order succeeds.
10. In the dashboard, open **Orders** and confirm the online order appears.
11. Open **Audit logs** and confirm sign-in, sale and order entries were recorded.
12. Sign out and use **Forgot password?** to exercise the reset flow.

---

## 10. Password reset and email

No SMTP provider is configured out of the box.

- In **development**, the reset screen shows a one-time reset link immediately.
- In **production** (`NODE_ENV=production`), the link is not returned in the API response. Connect an email provider in `src/controllers/authController.js` (`forgotPassword`) before relying on self-service resets.

Reset links:

- are valid for **30 minutes**
- can be used **once**
- sign out all existing sessions for that account when completed

Set `APP_URL` so the generated link points at the correct host, for example:

```env
APP_URL=https://pos.example.com
```

---

## 11. Payments

Card checkout is a **demo gateway**:

- the server validates the number with the Luhn algorithm, plus expiry and CVV
- a payment reference such as `MOCK-...` is generated
- card details are **never stored**

Use any Luhn-valid test number in development, for example `4242 4242 4242 4242`, expiry `12/30`, CVV `123`.

Cash on delivery is also available and leaves the payment status as `pending` until staff mark it paid.

To accept real payments, replace `processCardPayment` in `src/controllers/orderController.js` with your gateway (Stripe, PayPal, etc.) and store only the gateway reference.

---

## 12. Troubleshooting

### `querySrv ECONNREFUSED` with MongoDB Atlas

Node may only see a loopback DNS resolver. The app includes a fallback that retries SRV lookups using the system DNS server, then public resolvers (`8.8.8.8`, `1.1.1.1`). If it still fails:

- check your internet connection
- confirm the Atlas cluster hostname in `MONGODB_URI`
- allow your IP in Atlas network access
- check that your firewall permits DNS and outbound TCP 27017

### `EADDRINUSE` on start

Another process is using the port. Either stop it or change `PORT` in `.env`.

### The dashboard is empty

That is expected on a fresh database. Either run `npm run seed` or add products manually.

### `401` or repeated sign-outs

- confirm cookies are enabled
- in production, session cookies are `Secure`, so the site must be served over HTTPS
- behind a reverse proxy, set `TRUST_PROXY=true`

### Storefront shows "No products"

The storefront only lists **active** products with catalogue data. Add or restore products in **Products & Stock**.

### Order placement says a product is out of stock

Stock is validated again at checkout. Refresh the storefront; the cart automatically reconciles with current stock.

### Password reset link does not appear

- links are only shown in the API response when `NODE_ENV` is not `production`
- set `APP_URL` correctly if the link points to the wrong host

### Port already used by another dev server

The app prints the port on startup. Confirm you are opening the same port in the browser.

---

## 13. Production checklist

Before exposing the app to real users:

- [ ] Serve over HTTPS and set `NODE_ENV=production`
- [ ] Set a strong, unique `ADMIN_PASSWORD`, then rotate it after bootstrap
- [ ] Set `APP_URL` and `TRUST_PROXY` for your domain/proxy
- [ ] Add rate limiting to `/api/auth/*`
- [ ] Connect a transactional email provider for password resets
- [ ] Replace the demo card gateway with a real payment provider
- [ ] Restrict CORS to your own origin
- [ ] Enable MongoDB authentication and backups
- [ ] Monitor the audit log for failed sign-ins and role changes
- [ ] Keep `.env` out of version control

---

## 14. Useful commands

| Command | Purpose |
| --- | --- |
| `npm install` | Install dependencies |
| `npm start` | Start the server |
| `npm run dev` | Start with automatic restarts |
| `npm run seed` | Reset and insert demo products/sales |

---

## 15. Where things live

| Area | File |
| --- | --- |
| Server entry point | `server.js` |
| Express app and routes | `src/app.js` |
| Database connection and DNS fallback | `src/config/db.js`, `src/config/dns.js` |
| First-admin bootstrap | `src/config/bootstrapAdmin.js` |
| Auth, roles and sessions | `src/controllers/authController.js`, `src/middleware/auth.js`, `src/utils/session.js` |
| Storefront and orders | `src/controllers/orderController.js`, `src/models/Order.js` |
| Audit trail | `src/utils/audit.js`, `src/controllers/auditController.js` |
| Staff UI | `public/index.html`, `public/js/app.js`, `public/css/styles.css` |
| Customer storefront | `public/store.html`, `public/js/store.js`, `public/css/store.css` |

For the API reference and business rules, see [`README.md`](README.md).
