# StockFlow POS

A complete full-stack **inventory management and point-of-sale** application built with **HTML5, CSS3, vanilla JavaScript, Node.js, Express.js and MongoDB**.

It covers the full shop workflow: manage products and stock, sell through a POS cart, print receipts, review sales, generate a printable daily sales report, and take online orders through a customer-facing storefront with checkout and order tracking.

---

## Features

### Accounts & access
- Separate customer and staff sign-in/sign-up flows with secure, HTTP-only session cookies
- Four roles: **customer**, **administrator**, **manager** and **cashier**
- Customer sign-up is public on the storefront; admin sign-up only accepts the `ADMIN_EMAIL` and `ADMIN_PASSWORD` configured in `.env`
- The first administrator is also created from `ADMIN_EMAIL` / `ADMIN_PASSWORD` on first run
- Customers cannot open the staff dashboard, admin panel or audit logs
- Admin panel to create team accounts, change roles and enable/disable access
- Profile page for updating your name, email and password
- Forgot-password flow with single-use, 30-minute reset links
- Every API route is protected; write operations are enforced by role
- **Audit log** of sign-ins, account changes, product/stock edits, sales, voids, orders, payments and password resets

### Dashboard
- Today's revenue, order count, items sold and inventory value
- Revenue trend against yesterday
- Last 7 days revenue chart
- Low-stock and out-of-stock alerts
- Recent sales with quick receipt access

### Products & stock
- Create, edit and archive/restore products
- SKU, category, unit, selling price, cost price, reorder point
- Search, category filter and stock-status filters
- Stock status badges and visual stock levels
- Dedicated stock adjustment flow:
  - add stock (restock)
  - remove stock
  - set an exact stock count
- Every stock change is written to a stock movement audit log

### Point of Sale
- Searchable product catalogue with category filters
- Live cart with quantity controls
- Customer name, discount and tax rate
- Cash, card and UPI payment options
- Cash-received and change calculation
- Server-side stock validation and atomic stock decrement
- Receipt preview and print support
- Automatic invoice numbering (`INV-YYYYMMDD-0001`)

### Sales history
- Search by invoice, customer or phone
- Filter by date and payment method
- Paginated transaction list
- View/print any receipt
- Void a completed sale and automatically restore stock

### Daily sales report
- Any date via date picker
- Net revenue, orders, items, average order value, discounts and tax
- Payment-method breakdown
- Top-selling products
- Hourly revenue chart
- Full transaction table
- Print-friendly daily report

### Customer storefront
- Standalone storefront at **`/store.html`** with its own customer sign-in/sign-up
- Customers must be signed in to place an order; browsing and tracking stay public
- Customer account menu with recent order history
- Live product catalogue with search, category filters and sorting
- Stock-aware product cards, sold-out and low-stock states
- Persistent shopping cart (local storage) with quantity controls
- Responsive cart drawer and a three-step checkout
- Cash-on-delivery or a validated **demo card gateway**
- Order confirmation, printable packing slip and public order tracking
- Free-delivery threshold and shipping fee configurable through `.env`

### Online orders & payments
- Separate order model from POS sales, with sequential `ORD-YYYYMMDD-0001` numbers
- Atomic stock reservation when an order is placed, with rollback on failure
- Order statuses: `pending`, `processing`, `shipped`, `completed`, `cancelled`
- Payment statuses: `pending`, `paid`, `failed`, `refunded`
- Cancelling an order restores stock and refunds a paid order automatically
- Manager/admin order queue with search, status and payment filters
- Order detail view with fulfilment history and payment controls

### Audit logs
- Append-only trail of sensitive actions with actor, role, IP and user agent
- Filter by action, entity type or free-text search
- Admin-only view in the dashboard (`#audit`)
- Failed and blocked sign-in attempts are recorded too

---

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | HTML5, CSS3, vanilla JavaScript ES modules |
| Backend | Node.js, Express.js |
| Database | MongoDB with Mongoose |
| Utilities | dotenv, cors, morgan |

No frontend framework or build step is required.

---

## Getting started

> For a full step-by-step setup (local MongoDB or Atlas, first-admin options, verification checklist and troubleshooting), see [`INSTALL.md`](INSTALL.md).

### Prerequisites

- Node.js **18+**
- MongoDB **6+** running locally, or a MongoDB Atlas connection string

### 1. Install dependencies

```bash
npm install
```

### 2. Create the environment file

PowerShell:

```powershell
Copy-Item .env.example .env
```

macOS/Linux:

```bash
cp .env.example .env
```

Then edit `.env`:

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/stockflow_pos
NODE_ENV=development
ADMIN_EMAIL=your-admin@gmail.com
ADMIN_PASSWORD=ChangeMe123!
APP_URL=http://localhost:5000
STORE_FREE_SHIPPING_THRESHOLD=50
STORE_SHIPPING_FEE=5
```

`ADMIN_EMAIL` and `ADMIN_PASSWORD` do two things: they create the first administrator automatically when the `users` collection is empty, and they are the only credentials accepted by the **Admin sign up** form. Customer sign-up never accepts these fields and always creates a customer account.

`APP_URL` controls the base URL used in password reset links. Set `TRUST_PROXY=true` when the app runs behind a reverse proxy so audit logs capture the real client IP.

For MongoDB Atlas:

```env
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>/stockflow_pos?retryWrites=true&w=majority
```

### 3. Make sure MongoDB is running

Local example:

```bash
mongod --dbpath C:\data\db
```

Or start the MongoDB service installed on your machine.

### 4. Seed optional demo data

```bash
npm run seed
```

This inserts 14 demo products and 29 sales across the last 7 days so the dashboard and reports are populated immediately.

> **Warning:** the seed script clears the `products`, `sales`, `stockmovements` and `counters` collections in the configured database before inserting demo data.

### 5. Start the application

```bash
npm start
```

Open **http://localhost:5000**.

For development with automatic server restart:

```bash
npm run dev
```

> **DNS note:** if Atlas fails with `querySrv ECONNREFUSED`, Node is only using a loopback resolver (common when the router supplies DNS over DHCP). The app now detects this at startup and retries with the Windows system DNS server or a public resolver, so no manual configuration is needed.

---

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5000` | HTTP port for the Express server |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/stockflow_pos` | MongoDB connection string |
| `NODE_ENV` | `development` | Enables development logging, error stacks and dev-only reset links |
| `ADMIN_EMAIL` | – | Bootstrap administrator email (used when no users exist) |
| `ADMIN_PASSWORD` | – | Bootstrap administrator password (used when no users exist) |
| `APP_URL` | request host | Public base URL used in password reset links |
| `TRUST_PROXY` | – | Set to `true` or a hop count behind a reverse proxy |
| `STORE_FREE_SHIPPING_THRESHOLD` | `50` | Order subtotal that unlocks free delivery |
| `STORE_SHIPPING_FEE` | `5` | Delivery fee for smaller orders |

---

## Project structure

```text
Inventory and point of sale/
├─ package.json
├─ server.js                    # Starts Express after MongoDB connects
├─ .env.example
├─ INSTALL.md                   # Step-by-step installation guide
├─ scripts/
│  └─ seed.js                   # Demo products and sales
├─ src/
│  ├─ app.js                    # Express app, middleware and routes
│  ├─ config/
│  │  ├─ bootstrapAdmin.js      # Creates the first administrator
│  │  ├─ db.js                  # Mongoose connection
│  │  └─ dns.js                 # SRV lookup fallback for Atlas
│  ├─ controllers/
│  │  ├─ adminController.js     # Admin overview statistics
│  │  ├─ auditController.js     # Audit log listing and filters
│  │  ├─ authController.js      # Register, login, logout, profile, password reset
│  │  ├─ orderController.js     # Storefront catalogue, orders, tracking, payments
│  │  ├─ productController.js
│  │  ├─ reportController.js
│  │  ├─ saleController.js
│  │  └─ userController.js      # Team account management
│  ├─ middleware/
│  │  ├─ auth.js                # requireAuth / requireRole / optionalAuth
│  │  └─ errorHandler.js
│  ├─ models/
│  │  ├─ AuditLog.js
│  │  ├─ Counter.js
│  │  ├─ Order.js               # Storefront orders (store_orders collection)
│  │  ├─ PasswordReset.js
│  │  ├─ Product.js
│  │  ├─ Sale.js
│  │  ├─ Session.js
│  │  ├─ StockMovement.js
│  │  └─ User.js
│  ├─ routes/
│  │  ├─ adminRoutes.js
│  │  ├─ auditRoutes.js
│  │  ├─ authRoutes.js
│  │  ├─ orderRoutes.js
│  │  ├─ productRoutes.js
│  │  ├─ reportRoutes.js
│  │  ├─ saleRoutes.js
│  │  ├─ storeRoutes.js
│  │  └─ userRoutes.js
│  └─ utils/
│     ├─ ApiError.js
│     ├─ asyncHandler.js
│     ├─ audit.js               # Non-blocking audit writer
│     ├─ date.js
│     ├─ money.js
│     ├─ password.js            # scrypt hashing and verification
│     └─ session.js             # Session cookies and tokens
└─ public/
   ├─ index.html                # Staff SPA shell and inline SVG icon sprite
   ├─ store.html                # Customer storefront
   ├─ css/
   │  ├─ styles.css             # Staff dashboard design system
   │  └─ store.css              # Storefront design system
   └─ js/
      ├─ api.js                 # Fetch API wrapper
      ├─ utils.js               # Formatting, modals, toast, printing
      ├─ app.js                 # Staff routing and all screen logic
      └─ store.js               # Storefront catalogue, cart, checkout and tracking
```

---

## API reference

Base URL: `/api`

All routes except the public auth endpoints, `/health`, `/store/products`, `/store/track` and the storefront sign-in/sign-up routes require a signed-in session cookie.

### Authentication

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/auth/customer/register` | Create a customer account and sign in |
| `POST` | `/auth/customer/login` | Customer sign-in |
| `POST` | `/auth/admin/register` | Create an admin using `ADMIN_EMAIL` + `ADMIN_PASSWORD` from `.env` |
| `POST` | `/auth/admin/login` | Staff sign-in (admin, manager or cashier) |
| `POST` | `/auth/forgot-password` | Create a single-use reset token (`audience: "customer"` or `"staff"`) |
| `POST` | `/auth/reset-password` | Set a new password using a reset token |
| `POST` | `/auth/logout` | Sign out and clear the session |
| `GET` | `/auth/me` | Return the signed-in user |
| `PATCH` | `/auth/profile` | Update name, email, phone, address or password |

`POST /auth/register` remains an alias for customer registration, and `POST /auth/login` remains an alias for staff login. Neither alias can create a staff account.

Customer register body:

```json
{
  "name": "Maya Patel",
  "email": "maya@shop.com",
  "password": "AtLeast8Chars"
}
```

Admin register body (email and `adminPassword` must match `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`):

```json
{
  "name": "Store Owner",
  "email": "your-admin@gmail.com",
  "password": "NewAdminPassword1!",
  "adminPassword": "ChangeMe123!"
}
```

### Team management (admin only)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/users` | List team accounts |
| `POST` | `/users` | Create an account with a chosen role |
| `PATCH` | `/users/:id` | Change a role or activate/deactivate an account |
| `GET` | `/admin/overview` | User, session, catalogue and revenue summary |

### Products

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/products` | List products with search, filters and pagination |
| `GET` | `/products/:id` | Get one product |
| `POST` | `/products` | Create a product |
| `PUT` | `/products/:id` | Update product details (not stock) |
| `DELETE` | `/products/:id` | Archive a product |
| `PATCH` | `/products/:id/restore` | Restore an archived product |
| `PATCH` | `/products/:id/stock` | Add, remove or set stock |
| `GET` | `/products/:id/movements` | Recent stock movement history |

Product query parameters:

- `search` – name, SKU or category
- `category` – exact category
- `stockStatus` – `low`, `out` or `healthy`
- `includeInactive=true` – include archived products
- `page`, `limit`, `sort` – `name`, `stock`, `newest`, `price`

Stock adjustment body:

```json
{
  "type": "in",
  "quantity": 10,
  "reason": "Supplier delivery"
}
```

`type` can be `in`, `out` or `set`.

### Sales

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/sales` | Paginated sales list |
| `GET` | `/sales/:id` | Get one sale with line items |
| `POST` | `/sales` | Complete a sale |
| `PATCH` | `/sales/:id/void` | Void a sale and restore stock |

Create-sale body:

```json
{
  "items": [
    { "product": "PRODUCT_OBJECT_ID", "quantity": 2 }
  ],
  "discount": 2.5,
  "taxRate": 8.5,
  "paymentMethod": "cash",
  "amountPaid": 50,
  "customerName": "Maya Patel",
  "note": "Optional note"
}
```

The server uses the current product price from MongoDB, validates stock, decrements stock atomically, and calculates totals. Client-supplied prices are ignored.

### Reports

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/reports/summary` | Dashboard statistics and 7-day chart |
| `GET` | `/reports/daily?date=YYYY-MM-DD` | Daily sales report |

### Storefront

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/store/products` | Public | Active products, categories and shipping rules |
| `POST` | `/store/orders` | Customer | Place a storefront order (COD or demo card) |
| `GET` | `/store/orders` | Customer | List the signed-in customer's recent orders |
| `POST` | `/store/track` | Public | Look up an order by number and email |

The order email is always taken from the signed-in customer account, so it cannot be spoofed. Create-order body:

```json
{
  "customer": {
    "name": "Maya Patel",
    "email": "maya@example.com",
    "phone": "+1 555 010 2020",
    "address": "221B Baker Street",
    "city": "Springfield",
    "postalCode": "12345",
    "note": "Leave at reception"
  },
  "items": [{ "product": "PRODUCT_OBJECT_ID", "quantity": 2 }],
  "paymentMethod": "card",
  "payment": {
    "cardNumber": "4242424242424242",
    "cardName": "MAYA PATEL",
    "expiry": "12/30",
    "cvv": "123"
  }
}
```

For `paymentMethod: "cod"` omit the `payment` object. Card payments use a demo gateway (Luhn validation + expiry/CVV checks) and only the generated reference is stored — card details are never persisted.

### Online orders (admin & manager)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/orders` | Paginated order list with summary; filters: `search`, `status`, `paymentStatus` |
| `GET` | `/orders/:id` | Full order detail with status history |
| `PATCH` | `/orders/:id/status` | Update fulfilment status (cancelling restores stock) |
| `PATCH` | `/orders/:id/payment` | Mark payment as `pending`, `paid`, `failed` or `refunded` |

### Audit logs (admin only)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/audit-logs` | Paginated audit trail; filters: `search`, `action`, `entityType` |

### Health

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/health` | API and database connection status |

---

## Business rules

- **Invoice numbers** use a MongoDB counter per day and are generated as `INV-YYYYMMDD-0001`.
- **Online order numbers** use a separate daily counter and are generated as `ORD-YYYYMMDD-0001`.
- **Stock is decremented atomically** with a `stock >= quantity` condition. If any item fails, previously decremented stock is rolled back — for both POS sales and storefront orders.
- **Voiding a sale** restores its quantities to product stock and logs the movement.
- **Cancelling an online order** restores stock, marks it `stockRestored`, and refunds a paid payment. Cancelled orders cannot be reopened.
- **Storefront orders live in the `store_orders` collection** so they never collide with any legacy `orders` data already present in a database.
- **Archiving a product** hides it from the POS and storefront but keeps historical sale/order records intact.
- **Roles are enforced on the server**:
  - `customer` — storefront account; can place and track their own orders, but cannot open any staff route.
  - `admin` — everything, including team management, audit logs and online orders.
  - `manager` — products, stock, sales, voiding sales and online orders.
  - `cashier` — POS sales, sales history, reports and receipts (view-only catalogue; no order admin or audit access).
- **Sessions** are stored as hashed tokens in MongoDB and sent as `HttpOnly`, `SameSite=Lax` cookies. Expired sessions are removed automatically. Passwords use Node's `scrypt` with a per-user salt.
- **Password reset tokens** are random, single-use, valid for 30 minutes and stored as SHA-256 hashes. Completing a reset signs out every existing session for that account.
- **No SMTP provider is configured.** In development the reset link is returned in the API response and shown on screen; in production `NODE_ENV=production` hides it, so connect an email provider before relying on self-service resets.
- **Card payments are a demo gateway.** The server validates the number with the Luhn algorithm plus expiry and CVV, then returns a generated reference. No card details are stored. Replace `processCardPayment` in `orderController.js` with Stripe/PayPal for live payments.
- **Audit logging never blocks the business operation.** If an audit write fails it is logged to the console and the request continues.
- **Reports use the server's local calendar day** for daily boundaries. Set the process timezone (for example `TZ=Asia/Dhaka`) if you need a specific shop timezone.
- **Currency is Bangladeshi Taka (৳)** in both frontends. Amounts are formatted by the `money` helper in `public/js/utils.js` and `public/js/store.js`.
- Completed sales are included in reports; voided sales are excluded and counted separately.

---

## Scripts

| Command | Description |
| --- | --- |
| `npm start` | Start the production-style server |
| `npm run dev` | Start with Node's watch mode |
| `npm run seed` | Clear and insert demo products/sales |

---

## Notes for deployment

The app ships with authentication, hashed sessions, server-side role checks and an audit trail, but before exposing it publicly you should still:

- serve it over HTTPS (set `NODE_ENV=production` so session cookies become `Secure`)
- configure `APP_URL` and `TRUST_PROXY` for your domain/proxy
- add request rate limiting, especially on `/api/auth/*`
- connect a real email provider and a real payment gateway to replace the development reset link and demo card processing
- schedule database backups and rotate bootstrap credentials
- review CORS (currently open by default for local development)

The app does not require a frontend build step and is served directly by Express from `public/`.
