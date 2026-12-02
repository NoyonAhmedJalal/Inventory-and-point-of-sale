const path = require('path');
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const mongoose = require('mongoose');

const productRoutes = require('./routes/productRoutes');
const saleRoutes = require('./routes/saleRoutes');
const reportRoutes = require('./routes/reportRoutes');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const adminRoutes = require('./routes/adminRoutes');
const storeRoutes = require('./routes/storeRoutes');
const orderRoutes = require('./routes/orderRoutes');
const auditRoutes = require('./routes/auditRoutes');
const { requireAuth, requireRole } = require('./middleware/auth');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();
const publicDir = path.join(__dirname, '..', 'public');

app.disable('x-powered-by');

// Behind a reverse proxy (nginx, Render, Railway, etc.) trust the forwarded
// headers so audit logs and rate limiting see the real client IP.
const trustProxy = String(process.env.TRUST_PROXY || '').trim().toLowerCase();
if (trustProxy && !['false', '0', 'no', 'off'].includes(trustProxy)) {
  app.set(
    'trust proxy',
    trustProxy === 'true' ? 1 : /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy
  );
}

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

if (process.env.NODE_ENV !== 'test') {
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
}

app.get('/api/health', (req, res) => {
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  res.json({
    success: true,
    service: 'StockFlow POS API',
    database: states[mongoose.connection.readyState] || 'unknown',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/store', storeRoutes);
app.use('/api/users', requireAuth, requireRole('admin'), userRoutes);
app.use('/api/admin', requireAuth, requireRole('admin'), adminRoutes);
app.use('/api/audit-logs', requireAuth, requireRole('admin'), auditRoutes);
app.use('/api/orders', requireAuth, requireRole('admin', 'manager'), orderRoutes);

// Staff-only routes. Customers have their own storefront API and must never
// reach POS, catalogue management, sales or reporting endpoints.
const staffOnly = requireRole('admin', 'manager', 'cashier');
app.use('/api/products', requireAuth, staffOnly, productRoutes);
app.use('/api/sales', requireAuth, staffOnly, saleRoutes);
app.use('/api/reports', requireAuth, staffOnly, reportRoutes);

app.use(express.static(publicDir, { extensions: ['html'] }));

// Hash-based frontend routing only needs index.html for non-API GET requests.
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  return res.sendFile(path.join(publicDir, 'index.html'));
});

app.use(notFound);
app.use(errorHandler);

module.exports = app;
