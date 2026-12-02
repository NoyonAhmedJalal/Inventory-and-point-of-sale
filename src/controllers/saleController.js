const mongoose = require('mongoose');
const Product = require('../models/Product');
const Sale = require('../models/Sale');
const StockMovement = require('../models/StockMovement');
const Counter = require('../models/Counter');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const recordAudit = require('../utils/audit');
const { round2 } = require('../utils/money');
const { dayRange, dateKey } = require('../utils/date');

const escapeRegex = (value = '') => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const nextInvoiceNumber = async () => {
  const key = dateKey(new Date()).replace(/-/g, '');
  const counter = await Counter.findByIdAndUpdate(
    `invoice-${key}`,
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  return `INV-${key}-${String(counter.seq).padStart(4, '0')}`;
};

const normalizeCustomer = (value) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : 'Walk-in customer';

const createSale = asyncHandler(async (req, res) => {
  const body = req.body || {};

  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new ApiError(400, 'Add at least one product to complete a sale.');
  }

  if (body.items.length > 200) {
    throw new ApiError(400, 'A single sale cannot contain more than 200 line items.');
  }

  // Merge duplicate lines and validate IDs/quantities before touching stock.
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

    const current = requestedItems.get(productId) || 0;
    requestedItems.set(productId, round2(current + quantity));
  }

  const productIds = [...requestedItems.keys()];
  const products = await Product.find({
    _id: { $in: productIds },
    isActive: true,
  });

  if (products.length !== productIds.length) {
    throw new ApiError(404, 'One or more selected products are no longer available.');
  }

  const productMap = new Map(products.map((product) => [String(product._id), product]));
  const saleItems = [];

  for (const [productId, quantity] of requestedItems.entries()) {
    const product = productMap.get(productId);
    if (quantity > product.stock) {
      throw new ApiError(
        409,
        `Not enough stock for ${product.name}. Only ${product.stock} ${product.unit} available.`
      );
    }

    saleItems.push({
      product: product._id,
      name: product.name,
      sku: product.sku,
      unit: product.unit,
      price: product.price,
      quantity,
      subtotal: round2(product.price * quantity),
    });
  }

  const subtotal = round2(saleItems.reduce((sum, item) => sum + item.subtotal, 0));
  const discountInput = Number(body.discount ?? 0);
  const discount = Number.isFinite(discountInput) ? round2(Math.max(0, discountInput)) : 0;

  if (discount > subtotal) {
    throw new ApiError(400, 'Discount cannot be greater than the subtotal.');
  }

  const taxRateInput = Number(body.taxRate ?? 0);
  const taxRate = Number.isFinite(taxRateInput)
    ? Math.min(100, Math.max(0, taxRateInput))
    : 0;
  const taxableAmount = round2(subtotal - discount);
  const tax = round2(taxableAmount * (taxRate / 100));
  const total = round2(taxableAmount + tax);

  const amountPaidInput = Number(body.amountPaid ?? total);
  const amountPaid = Number.isFinite(amountPaidInput) ? round2(amountPaidInput) : total;

  if (amountPaid + 0.001 < total) {
    throw new ApiError(400, 'Amount paid cannot be less than the order total.');
  }

  const paymentMethod = ['cash', 'card', 'upi', 'bank'].includes(body.paymentMethod)
    ? body.paymentMethod
    : 'cash';

  // Decrement stock atomically, then create the sale. If any step fails, put
  // the stock back. This keeps a standalone MongoDB instance safe without
  // requiring replica-set transactions.
  const decremented = [];
  let sale;

  try {
    for (const item of saleItems) {
      const updated = await Product.findOneAndUpdate(
        {
          _id: item.product,
          isActive: true,
          stock: { $gte: item.quantity },
        },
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

    const invoiceNo = await nextInvoiceNumber();

    sale = await Sale.create({
      invoiceNo,
      items: saleItems,
      subtotal,
      discount,
      taxRate,
      tax,
      total,
      amountPaid,
      changeDue: round2(Math.max(0, amountPaid - total)),
      paymentMethod,
      customerName: normalizeCustomer(body.customerName),
      customerPhone: typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '',
      cashier: req.user?.name || 'Front desk',
      note: typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '',
      status: 'completed',
    });
  } catch (error) {
    // Compensate in reverse order.
    for (const entry of [...decremented].reverse()) {
      await Product.updateOne(
        { _id: entry.product },
        { $inc: { stock: entry.quantity } }
      ).catch((rollbackError) => {
        console.error('[stock rollback failed]', rollbackError);
      });
    }
    throw error;
  }

  try {
    await StockMovement.insertMany(
      decremented.map((entry) => ({
        product: entry.product,
        type: 'sale',
        change: -entry.quantity,
        previousStock: entry.previousStock,
        newStock: entry.newStock,
        reason: 'POS sale',
        reference: sale.invoiceNo,
      }))
    );
  } catch (movementError) {
    // The sale is already complete; audit logging should not fail the request.
    console.error('[stock movement logging failed]', movementError);
  }

  await recordAudit(req, {
    action: 'sale.create',
    entityType: 'Sale',
    entityId: sale._id,
    description: `Sale ${sale.invoiceNo} completed for $${round2(sale.total).toFixed(2)}`,
    metadata: {
      invoiceNo: sale.invoiceNo,
      total: sale.total,
      paymentMethod: sale.paymentMethod,
      items: sale.items.length,
      customerName: sale.customerName,
    },
  });

  res.status(201).json({
    success: true,
    message: 'Sale completed successfully.',
    data: sale,
  });
});

const getSales = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const query = {};

  if (req.query.status && ['completed', 'voided'].includes(req.query.status)) {
    query.status = req.query.status;
  }

  if (req.query.paymentMethod) {
    query.paymentMethod = req.query.paymentMethod;
  }

  if (req.query.date) {
    const { start, end } = dayRange(req.query.date);
    query.createdAt = { $gte: start, $lt: end };
  }

  if (req.query.search) {
    const search = new RegExp(escapeRegex(String(req.query.search).trim().slice(0, 80)), 'i');
    query.$or = [
      { invoiceNo: search },
      { customerName: search },
      { customerPhone: search },
    ];
  }

  const [sales, total] = await Promise.all([
    Sale.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Sale.countDocuments(query),
  ]);

  res.json({
    success: true,
    data: sales,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

const getSale = asyncHandler(async (req, res) => {
  const sale = await Sale.findById(req.params.id).lean();
  if (!sale) throw new ApiError(404, 'Sale not found.');
  res.json({ success: true, data: sale });
});

const voidSale = asyncHandler(async (req, res) => {
  const sale = await Sale.findOneAndUpdate(
    { _id: req.params.id, status: 'completed' },
    {
      $set: {
        status: 'voided',
        voidedAt: new Date(),
        voidReason:
          typeof req.body?.reason === 'string' && req.body.reason.trim()
            ? req.body.reason.trim().slice(0, 200)
            : `Voided by ${req.user?.name || 'staff'}`,
      },
    },
    { new: true }
  );

  if (!sale) {
    const exists = await Sale.exists({ _id: req.params.id });
    if (!exists) throw new ApiError(404, 'Sale not found.');
    throw new ApiError(409, 'This sale has already been voided.');
  }

  const movements = [];

  for (const item of sale.items) {
    const product = await Product.findByIdAndUpdate(
      item.product,
      { $inc: { stock: item.quantity } },
      { new: true }
    );

    if (product) {
      movements.push({
        product: product._id,
        type: 'void',
        change: item.quantity,
        previousStock: round2(product.stock - item.quantity),
        newStock: product.stock,
        reason: 'Sale voided',
        reference: sale.invoiceNo,
      });
    }
  }

  if (movements.length) {
    await StockMovement.insertMany(movements).catch((error) => {
      console.error('[void stock movement logging failed]', error);
    });
  }

  await recordAudit(req, {
    action: 'sale.void',
    entityType: 'Sale',
    entityId: sale._id,
    description: `Voided sale ${sale.invoiceNo} and restored stock`,
    metadata: {
      invoiceNo: sale.invoiceNo,
      total: sale.total,
      reason: sale.voidReason,
    },
  });

  res.json({
    success: true,
    message: 'Sale voided and stock restored.',
    data: sale,
  });
});

module.exports = { createSale, getSales, getSale, voidSale };
