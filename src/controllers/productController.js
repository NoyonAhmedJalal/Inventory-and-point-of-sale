const Product = require('../models/Product');
const StockMovement = require('../models/StockMovement');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const recordAudit = require('../utils/audit');

const escapeRegex = (value = '') => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const parsePage = (value, fallback = 1) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parseLimit = (value, fallback = 100, max = 500) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
};

const normalizeText = (value, fallback = '') =>
  typeof value === 'string' ? value.trim() : fallback;

const lowStockExpression = {
  $expr: {
    $and: [
      { $lte: ['$stock', '$lowStockThreshold'] },
      { $gt: ['$stock', 0] },
    ],
  },
};

const getProducts = asyncHandler(async (req, res) => {
  const page = parsePage(req.query.page);
  const limit = parseLimit(req.query.limit);
  const includeInactive = req.query.includeInactive === 'true';
  const query = {};

  if (!includeInactive) {
    query.isActive = true;
  }

  if (req.query.search) {
    const search = new RegExp(escapeRegex(String(req.query.search).trim().slice(0, 80)), 'i');
    query.$or = [{ name: search }, { sku: search }, { category: search }];
  }

  if (req.query.category && req.query.category !== 'All') {
    query.category = req.query.category;
  }

  if (req.query.stockStatus === 'low') {
    Object.assign(query, lowStockExpression);
  } else if (req.query.stockStatus === 'out') {
    query.stock = 0;
  } else if (req.query.stockStatus === 'healthy') {
    query.$expr = { $gt: ['$stock', '$lowStockThreshold'] };
  }

  const sortOptions = {
    name: { name: 1 },
    stock: { stock: 1 },
    newest: { createdAt: -1 },
    price: { price: -1 },
  };
  const sort = sortOptions[req.query.sort] || sortOptions.name;

  const [products, total, categories, activeCount, lowStockCount, outOfStockCount] =
    await Promise.all([
      Product.find(query)
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Product.countDocuments(query),
      Product.distinct('category', { isActive: true }),
      Product.countDocuments({ isActive: true }),
      Product.countDocuments({ isActive: true, ...lowStockExpression }),
      Product.countDocuments({ isActive: true, stock: 0 }),
    ]);

  res.json({
    success: true,
    data: products,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit)),
    },
    meta: {
      categories: categories.sort((a, b) => a.localeCompare(b)),
      activeCount,
      lowStockCount,
      outOfStockCount,
    },
  });
});

const getProduct = asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw new ApiError(404, 'Product not found.');
  res.json({ success: true, data: product });
});

const createProduct = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const stock = Number(body.stock ?? 0);

  const product = await Product.create({
    name: normalizeText(body.name),
    sku: normalizeText(body.sku).toUpperCase(),
    category: normalizeText(body.category, 'General') || 'General',
    unit: body.unit || 'pcs',
    price: Number(body.price ?? 0),
    cost: Number(body.cost ?? 0),
    stock: Number.isFinite(stock) ? stock : 0,
    lowStockThreshold: Number(body.lowStockThreshold ?? 5),
    description: normalizeText(body.description),
  });

  if (product.stock > 0) {
    await StockMovement.create({
      product: product._id,
      type: 'initial',
      change: product.stock,
      previousStock: 0,
      newStock: product.stock,
      reason: 'Opening stock',
    }).catch((error) => {
      console.error('[initial stock movement logging failed]', error);
    });
  }

  await recordAudit(req, {
    action: 'product.create',
    entityType: 'Product',
    entityId: product._id,
    description: `Created product ${product.name} (${product.sku})`,
    metadata: { price: product.price, stock: product.stock, category: product.category },
  });

  res.status(201).json({
    success: true,
    message: 'Product created successfully.',
    data: product,
  });
});

const updateProduct = asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw new ApiError(404, 'Product not found.');

  const body = req.body || {};
  const editableFields = [
    'name',
    'category',
    'unit',
    'price',
    'cost',
    'lowStockThreshold',
    'description',
  ];

  editableFields.forEach((field) => {
    if (body[field] !== undefined) {
      product[field] = field === 'name' ? normalizeText(body[field]) : body[field];
    }
  });

  if (body.sku !== undefined) {
    product.sku = normalizeText(body.sku).toUpperCase();
  }

  // Stock changes must go through the dedicated stock endpoint so every
  // change is recorded as a stock movement.
  await product.save();

  await recordAudit(req, {
    action: 'product.update',
    entityType: 'Product',
    entityId: product._id,
    description: `Updated product ${product.name} (${product.sku})`,
    metadata: { price: product.price, category: product.category },
  });

  res.json({
    success: true,
    message: 'Product updated successfully.',
    data: product,
  });
});

const archiveProduct = asyncHandler(async (req, res) => {
  const product = await Product.findByIdAndUpdate(
    req.params.id,
    { $set: { isActive: false } },
    { new: true }
  );

  if (!product) throw new ApiError(404, 'Product not found.');

  await recordAudit(req, {
    action: 'product.archive',
    entityType: 'Product',
    entityId: product._id,
    description: `Archived product ${product.name} (${product.sku})`,
  });

  res.json({
    success: true,
    message: 'Product archived. Existing sales records are unchanged.',
    data: product,
  });
});

const restoreProduct = asyncHandler(async (req, res) => {
  const product = await Product.findByIdAndUpdate(
    req.params.id,
    { $set: { isActive: true } },
    { new: true }
  );

  if (!product) throw new ApiError(404, 'Product not found.');

  await recordAudit(req, {
    action: 'product.restore',
    entityType: 'Product',
    entityId: product._id,
    description: `Restored product ${product.name} (${product.sku})`,
  });

  res.json({
    success: true,
    message: 'Product restored.',
    data: product,
  });
});

const adjustStock = asyncHandler(async (req, res) => {
  const { type = 'in', quantity, reason = '' } = req.body || {};
  const amount = Number(quantity);

  if (!['in', 'out', 'set'].includes(type)) {
    throw new ApiError(400, 'Stock adjustment type must be in, out or set.');
  }

  if (!Number.isFinite(amount) || amount < 0 || (type !== 'set' && amount <= 0)) {
    throw new ApiError(400, 'Enter a valid stock quantity.');
  }

  const product = await Product.findById(req.params.id);
  if (!product) throw new ApiError(404, 'Product not found.');

  const previousStock = product.stock;
  let newStock = previousStock;

  if (type === 'in') newStock = previousStock + amount;
  if (type === 'out') {
    if (previousStock < amount) {
      throw new ApiError(
        409,
        `Only ${previousStock} ${product.unit} of ${product.name} are in stock.`
      );
    }
    newStock = previousStock - amount;
  }
  if (type === 'set') newStock = amount;

  product.stock = Math.round(newStock * 1000) / 1000;
  await product.save();

  await StockMovement.create({
    product: product._id,
    type: type === 'in' ? 'restock' : 'adjustment',
    change: product.stock - previousStock,
    previousStock,
    newStock: product.stock,
    reason: normalizeText(reason) || `Manual stock ${type}`,
  }).catch((error) => {
    console.error('[stock movement logging failed]', error);
  });

  await recordAudit(req, {
    action: 'stock.adjust',
    entityType: 'Product',
    entityId: product._id,
    description: `Stock ${type} for ${product.name}: ${previousStock} → ${product.stock}`,
    metadata: {
      type,
      previousStock,
      newStock: product.stock,
      reason: normalizeText(reason),
    },
  });

  res.json({
    success: true,
    message: 'Stock updated successfully.',
    data: product,
  });
});

const getStockMovements = asyncHandler(async (req, res) => {
  const limit = parseLimit(req.query.limit, 30, 100);
  const product = await Product.exists({ _id: req.params.id });
  if (!product) throw new ApiError(404, 'Product not found.');

  const movements = await StockMovement.find({ product: req.params.id })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  res.json({ success: true, data: movements });
});

module.exports = {
  getProducts,
  getProduct,
  createProduct,
  updateProduct,
  archiveProduct,
  restoreProduct,
  adjustStock,
  getStockMovements,
};
