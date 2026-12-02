const crypto = require('crypto');
const mongoose = require('mongoose');
const Product = require('../models/Product');
const Order = require('../models/Order');
const User = require('../models/User');
const StockMovement = require('../models/StockMovement');
const Counter = require('../models/Counter');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const recordAudit = require('../utils/audit');
const { round2 } = require('../utils/money');
const { dateKey } = require('../utils/date');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const escapeRegex = (value = '') => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FREE_SHIPPING_THRESHOLD = Number(process.env.STORE_FREE_SHIPPING_THRESHOLD || 50);
const SHIPPING_FEE = Number(process.env.STORE_SHIPPING_FEE || 5);

const parsePage = (value, fallback = 1) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parseLimit = (value, fallback = 20, max = 100) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
};

const nextOrderNumber = async () => {
  const key = dateKey(new Date()).replace(/-/g, '');
  const counter = await Counter.findByIdAndUpdate(
    `order-${key}`,
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  return `ORD-${key}-${String(counter.seq).padStart(4, '0')}`;
};

const luhnValid = (number) => {
  let sum = 0;
  let double = false;

  for (let index = number.length - 1; index >= 0; index -= 1) {
    let digit = Number(number[index]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }

  return sum % 10 === 0;
};

const processCardPayment = (payment = {}) => {
  const cardNumber = String(payment.cardNumber || '').replace(/\s+/g, '');
  const cardName = String(payment.cardName || '').trim();
  const expiry = String(payment.expiry || '').trim();
  const cvv = String(payment.cvv || '').trim();

  if (!/^\d{13,19}$/.test(cardNumber) || !luhnValid(cardNumber)) {
    throw new ApiError(400, 'Enter a valid card number.');
  }
  if (cardName.length < 2) {
    throw new ApiError(400, 'Enter the name shown on the card.');
  }

  const expiryMatch = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(expiry);
  if (!expiryMatch) {
    throw new ApiError(400, 'Card expiry must use MM/YY format.');
  }

  const expiryDate = new Date(2000 + Number(expiryMatch[2]), Number(expiryMatch[1]), 1);
  if (expiryDate <= new Date()) {
    throw new ApiError(400, 'That card has expired.');
  }

  if (!/^\d{3,4}$/.test(cvv)) {
    throw new ApiError(400, 'Enter a valid CVV.');
  }

  // Demo gateway: a real integration would call Stripe/PayPal here and only
  // store the gateway reference, never the card details.
  return `MOCK-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;
};

const validateCustomer = (customer = {}) => {
  const name = String(customer.name || '').trim();
  const email = String(customer.email || '').trim().toLowerCase();
  const phone = String(customer.phone || '').trim();
  const address = String(customer.address || '').trim();
  const city = String(customer.city || '').trim();
  const postalCode = String(customer.postalCode || '').trim();
  const note = String(customer.note || '').trim();

  if (name.length < 2 || name.length > 80) {
    throw new ApiError(400, 'Enter the customer’s full name.');
  }
  if (!EMAIL_PATTERN.test(email) || email.length > 160) {
    throw new ApiError(400, 'Enter a valid email address.');
  }
  if (phone.length < 6 || phone.length > 30) {
    throw new ApiError(400, 'Enter a valid phone number.');
  }
  if (address.length < 5 || address.length > 220) {
    throw new ApiError(400, 'Enter a complete delivery address.');
  }

  return { name, email, phone, address, city, postalCode, note };
};

const getStoreProducts = asyncHandler(async (req, res) => {
  const query = { isActive: true };

  if (req.query.search) {
    const search = new RegExp(escapeRegex(String(req.query.search).trim().slice(0, 80)), 'i');
    query.$or = [{ name: search }, { sku: search }, { category: search }, { description: search }];
  }

  if (req.query.category && req.query.category !== 'All') {
    query.category = String(req.query.category);
  }

  const products = await Product.find(query)
    .select('name sku category unit price stock description')
    .sort({ name: 1 })
    .limit(200)
    .lean();

  const categories = await Product.distinct('category', { isActive: true });

  res.json({
    success: true,
    data: products,
    meta: {
      categories: categories.sort((a, b) => a.localeCompare(b)),
      freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
      shippingFee: SHIPPING_FEE,
    },
  });
});

const createOrder = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const account = req.user;

  if (!account || account.role !== 'customer') {
    throw new ApiError(403, 'Please sign in with a customer account to place an order.');
  }

  // The order always belongs to the signed-in customer. Contact details can be
  // edited for this delivery, but the email can never be spoofed.
  const customer = validateCustomer({
    ...(body.customer || {}),
    name: body.customer?.name || account.name,
    email: account.email,
  });

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new ApiError(400, 'Add at least one product to your cart.');
  }
  if (body.items.length > 100) {
    throw new ApiError(400, 'An order cannot contain more than 100 line items.');
  }

  const requestedItems = new Map();
  for (const rawItem of body.items) {
    const productId = String(rawItem.product || rawItem.productId || '');
    const quantity = Number(rawItem.quantity);

    if (!mongoose.isValidObjectId(productId)) {
      throw new ApiError(400, 'One of the selected products is invalid.');
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new ApiError(400, 'Every item must have a quantity greater than zero.');
    }

    requestedItems.set(productId, round2((requestedItems.get(productId) || 0) + quantity));
  }

  const productIds = [...requestedItems.keys()];
  const products = await Product.find({ _id: { $in: productIds }, isActive: true });
  if (products.length !== productIds.length) {
    throw new ApiError(404, 'One or more selected products are no longer available.');
  }

  const productMap = new Map(products.map((product) => [String(product._id), product]));
  const items = [];

  for (const [productId, quantity] of requestedItems.entries()) {
    const product = productMap.get(productId);
    if (quantity > product.stock) {
      throw new ApiError(
        409,
        `Only ${product.stock} ${product.unit} of ${product.name} are available.`
      );
    }

    items.push({
      product: product._id,
      name: product.name,
      sku: product.sku,
      unit: product.unit,
      price: product.price,
      quantity,
      subtotal: round2(product.price * quantity),
    });
  }

  const subtotal = round2(items.reduce((sum, item) => sum + item.subtotal, 0));
  const shipping =
    subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : round2(Math.max(0, SHIPPING_FEE));
  const taxRate = 0;
  const tax = 0;
  const total = round2(subtotal + shipping + tax);

  const paymentMethod = body.paymentMethod === 'card' ? 'card' : 'cod';
  let paymentStatus = 'pending';
  let paymentReference = '';

  if (paymentMethod === 'card') {
    paymentReference = processCardPayment(body.payment);
    paymentStatus = 'paid';
  }

  const decremented = [];
  let order;

  try {
    for (const item of items) {
      const updated = await Product.findOneAndUpdate(
        { _id: item.product, isActive: true, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity } },
        { new: true }
      );

      if (!updated) {
        throw new ApiError(
          409,
          `${item.name} just went out of stock. Please refresh your cart.`
        );
      }

      decremented.push({
        product: item.product,
        quantity: item.quantity,
        previousStock: round2(updated.stock + item.quantity),
        newStock: updated.stock,
      });
    }

    const orderNo = await nextOrderNumber();

    order = await Order.create({
      orderNo,
      user: account._id,
      customer,
      items,
      subtotal,
      shipping,
      taxRate,
      tax,
      total,
      paymentMethod,
      paymentStatus,
      paymentReference,
      status: 'pending',
      statusHistory: [
        {
          status: 'pending',
          note: 'Order placed by customer',
          changedBy: customer.name,
          changedAt: new Date(),
        },
      ],
    });
  } catch (error) {
    for (const entry of [...decremented].reverse()) {
      await Product.updateOne(
        { _id: entry.product },
        { $inc: { stock: entry.quantity } }
      ).catch((rollbackError) => {
        console.error('[order stock rollback failed]', rollbackError);
      });
    }
    throw error;
  }

  await StockMovement.insertMany(
    decremented.map((entry) => ({
      product: entry.product,
      type: 'order',
      change: -entry.quantity,
      previousStock: entry.previousStock,
      newStock: entry.newStock,
      reason: 'Online order',
      reference: order.orderNo,
    }))
  ).catch((error) => {
    console.error('[order stock movement logging failed]', error);
  });

  await recordAudit(
    req,
    {
      action: 'order.create',
      entityType: 'Order',
      entityId: order._id,
      description: `Online order ${order.orderNo} placed for ${order.customer.email}`,
      metadata: {
        orderNo: order.orderNo,
        total: order.total,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
      },
      actor: account,
    }
  );

  // Remember the delivery details so the next checkout is prefilled.
  const profileUpdate = {};
  if (customer.phone) profileUpdate.phone = customer.phone;
  if (customer.address) profileUpdate.address = customer.address;
  if (customer.city) profileUpdate.city = customer.city;
  if (customer.postalCode) profileUpdate.postalCode = customer.postalCode;

  if (Object.keys(profileUpdate).length) {
    await User.updateOne({ _id: account._id }, { $set: profileUpdate }).catch((error) => {
      console.error('[customer profile update failed]', error);
    });
  }

  res.status(201).json({
    success: true,
    message: `Order ${order.orderNo} placed successfully.`,
    data: order,
  });
});

const trackOrder = asyncHandler(async (req, res) => {
  const orderNo = String(req.body?.orderNo || '').trim().toUpperCase();
  const email = String(req.body?.email || '').trim().toLowerCase();

  if (!orderNo || !email) {
    throw new ApiError(400, 'Enter your order number and email address.');
  }

  const order = await Order.findOne({ orderNo, 'customer.email': email }).lean();
  if (!order) {
    throw new ApiError(404, 'No order was found with those details.');
  }

  res.json({
    success: true,
    data: {
      orderNo: order.orderNo,
      status: order.status,
      paymentStatus: order.paymentStatus,
      total: order.total,
      items: order.items,
      createdAt: order.createdAt,
      statusHistory: order.statusHistory,
    },
  });
});

const listMyOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ user: req.user._id })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  res.json({ success: true, data: orders });
});

const listOrders = asyncHandler(async (req, res) => {
  const page = parsePage(req.query.page);
  const limit = parseLimit(req.query.limit);
  const query = {};

  if (req.query.status) query.status = req.query.status;
  if (req.query.paymentStatus) query.paymentStatus = req.query.paymentStatus;

  if (req.query.search) {
    const search = new RegExp(escapeRegex(String(req.query.search).trim().slice(0, 80)), 'i');
    query.$or = [
      { orderNo: search },
      { 'customer.name': search },
      { 'customer.email': search },
      { 'customer.phone': search },
    ];
  }

  const [orders, total] = await Promise.all([
    Order.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Order.countDocuments(query),
  ]);

  const [summaryRows, statusRows] = await Promise.all([
    Order.aggregate([
      { $match: { status: { $ne: 'cancelled' } } },
      {
        $group: {
          _id: null,
          revenue: { $sum: '$total' },
          paidRevenue: {
            $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, '$total', 0] },
          },
        },
      },
    ]),
    Order.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);

  const statusCounts = statusRows.reduce((accumulator, row) => {
    accumulator[row._id] = row.count;
    return accumulator;
  }, {});

  const summary = {
    total: await Order.countDocuments(),
    revenue: round2(summaryRows[0]?.revenue || 0),
    paidRevenue: round2(summaryRows[0]?.paidRevenue || 0),
    awaitingFulfilment: (statusCounts.pending || 0) + (statusCounts.processing || 0),
    statusCounts,
  };

  res.json({
    success: true,
    data: orders,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit)),
    },
    meta: { summary },
  });
});

const getOrder = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id).lean();
  if (!order) throw new ApiError(404, 'Order not found.');
  res.json({ success: true, data: order });
});

const updateOrderStatus = asyncHandler(async (req, res) => {
  const status = String(req.body?.status || '');
  const allowed = ['pending', 'processing', 'shipped', 'completed', 'cancelled'];

  if (!allowed.includes(status)) {
    throw new ApiError(400, 'Choose a valid order status.');
  }

  const order = await Order.findById(req.params.id);
  if (!order) throw new ApiError(404, 'Order not found.');

  const note = String(req.body?.note || '').trim().slice(0, 300);
  const previousStatus = order.status;

  if (order.status === 'cancelled' && status !== 'cancelled') {
    throw new ApiError(409, 'A cancelled order cannot be reopened.');
  }

  if (status === 'cancelled' && !order.stockRestored) {
    for (const item of order.items) {
      const product = await Product.findByIdAndUpdate(
        item.product,
        { $inc: { stock: item.quantity } },
        { new: true }
      );

      if (product) {
        await StockMovement.create({
          product: product._id,
          type: 'order-cancel',
          change: item.quantity,
          previousStock: round2(product.stock - item.quantity),
          newStock: product.stock,
          reason: 'Online order cancelled',
          reference: order.orderNo,
        }).catch((error) => {
          console.error('[order cancel movement logging failed]', error);
        });
      }
    }

    order.stockRestored = true;
    if (order.paymentStatus === 'paid') order.paymentStatus = 'refunded';
  }

  if (status === 'completed' && order.paymentStatus === 'pending') {
    order.paymentStatus = 'paid';
  }

  order.status = status;
  order.statusHistory.push({
    status,
    note,
    changedBy: req.user?.name || 'Staff',
    changedAt: new Date(),
  });

  await order.save();

  await recordAudit(req, {
    action: 'order.status',
    entityType: 'Order',
    entityId: order._id,
    description: `Order ${order.orderNo} moved from ${previousStatus} to ${status}`,
    metadata: { orderNo: order.orderNo, previousStatus, status },
  });

  res.json({
    success: true,
    message: `Order ${order.orderNo} is now ${status}.`,
    data: order,
  });
});

const updateOrderPayment = asyncHandler(async (req, res) => {
  const paymentStatus = String(req.body?.paymentStatus || '');
  const allowed = ['pending', 'paid', 'failed', 'refunded'];

  if (!allowed.includes(paymentStatus)) {
    throw new ApiError(400, 'Choose a valid payment status.');
  }

  const order = await Order.findById(req.params.id);
  if (!order) throw new ApiError(404, 'Order not found.');

  order.paymentStatus = paymentStatus;
  await order.save();

  await recordAudit(req, {
    action: 'order.payment',
    entityType: 'Order',
    entityId: order._id,
    description: `Payment for ${order.orderNo} marked ${paymentStatus}`,
    metadata: { orderNo: order.orderNo, paymentStatus },
  });

  res.json({
    success: true,
    message: `Payment marked ${paymentStatus}.`,
    data: order,
  });
});

module.exports = {
  getStoreProducts,
  createOrder,
  trackOrder,
  listMyOrders,
  listOrders,
  getOrder,
  updateOrderStatus,
  updateOrderPayment,
};
