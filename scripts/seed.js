require('dotenv').config();

const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const Product = require('../src/models/Product');
const Sale = require('../src/models/Sale');
const StockMovement = require('../src/models/StockMovement');
const Counter = require('../src/models/Counter');
const { dateKey, startOfDay, addDays } = require('../src/utils/date');
const { round2 } = require('../src/utils/money');

const products = [
  {
    name: 'Arabica Coffee Beans 1kg',
    sku: 'BEV-001',
    category: 'Beverages',
    unit: 'pcs',
    price: 24.5,
    cost: 15,
    stock: 42,
    lowStockThreshold: 10,
    description: 'Medium-roast whole bean coffee, 1 kg bag.',
  },
  {
    name: 'Cold Brew Bottle',
    sku: 'BEV-002',
    category: 'Beverages',
    unit: 'pcs',
    price: 6.75,
    cost: 3.2,
    stock: 28,
    lowStockThreshold: 8,
    description: 'Slow-steeped cold brew coffee, 500 ml.',
  },
  {
    name: 'Matcha Green Tea',
    sku: 'BEV-003',
    category: 'Beverages',
    unit: 'pcs',
    price: 18.9,
    cost: 11.5,
    stock: 15,
    lowStockThreshold: 5,
    description: 'Ceremonial-grade matcha powder, 100 g tin.',
  },
  {
    name: 'Sparkling Water',
    sku: 'BEV-004',
    category: 'Beverages',
    unit: 'pcs',
    price: 2.25,
    cost: 0.9,
    stock: 64,
    lowStockThreshold: 12,
    description: 'Lime-flavoured sparkling mineral water.',
  },
  {
    name: 'Butter Croissant',
    sku: 'BAK-001',
    category: 'Bakery',
    unit: 'pcs',
    price: 3.75,
    cost: 1.6,
    stock: 24,
    lowStockThreshold: 8,
    description: 'Flaky all-butter croissant baked fresh daily.',
  },
  {
    name: 'Sourdough Loaf',
    sku: 'BAK-002',
    category: 'Bakery',
    unit: 'pcs',
    price: 7.5,
    cost: 3.2,
    stock: 9,
    lowStockThreshold: 6,
    description: 'Naturally leavened country sourdough.',
  },
  {
    name: 'Blueberry Muffin',
    sku: 'BAK-003',
    category: 'Bakery',
    unit: 'pcs',
    price: 3.25,
    cost: 1.2,
    stock: 18,
    lowStockThreshold: 6,
    description: 'Soft muffin loaded with wild blueberries.',
  },
  {
    name: 'Chicken Sandwich',
    sku: 'FOD-001',
    category: 'Food',
    unit: 'pcs',
    price: 9.95,
    cost: 4.8,
    stock: 12,
    lowStockThreshold: 5,
    description: 'Grilled chicken, greens and herb aioli on focaccia.',
  },
  {
    name: 'Caesar Salad',
    sku: 'FOD-002',
    category: 'Food',
    unit: 'pcs',
    price: 11.5,
    cost: 5.5,
    stock: 7,
    lowStockThreshold: 4,
    description: 'Romaine, parmesan, croutons and house Caesar dressing.',
  },
  {
    name: 'Tomato Soup',
    sku: 'FOD-003',
    category: 'Food',
    unit: 'pcs',
    price: 6.25,
    cost: 2.4,
    stock: 20,
    lowStockThreshold: 6,
    description: 'Roasted tomato and basil soup, 400 ml.',
  },
  {
    name: 'Ceramic Mug',
    sku: 'MER-001',
    category: 'Merchandise',
    unit: 'pcs',
    price: 14,
    cost: 6.5,
    stock: 16,
    lowStockThreshold: 4,
    description: 'Hand-glazed 350 ml stoneware mug.',
  },
  {
    name: 'Canvas Tote Bag',
    sku: 'MER-002',
    category: 'Merchandise',
    unit: 'pcs',
    price: 12.5,
    cost: 5,
    stock: 3,
    lowStockThreshold: 5,
    description: 'Heavy cotton tote with reinforced handles.',
  },
  {
    name: 'Reusable Straw Set',
    sku: 'MER-003',
    category: 'Merchandise',
    unit: 'pcs',
    price: 8,
    cost: 3.2,
    stock: 0,
    lowStockThreshold: 4,
    description: 'Stainless steel straws with cleaning brush.',
  },
  {
    name: 'Gift Card $25',
    sku: 'MER-004',
    category: 'Merchandise',
    unit: 'pcs',
    price: 25,
    cost: 0,
    stock: 50,
    lowStockThreshold: 10,
    description: 'In-store gift card, redeemable on any product.',
  },
];

const customerNames = [
  'Walk-in customer',
  'Maya Patel',
  'Liam Chen',
  'Sofia Rossi',
  'Noah Williams',
  'Emma Johnson',
  'Arjun Mehta',
  'Olivia Brown',
  'Ethan Davis',
  'Aisha Khan',
];

const paymentMethods = ['cash', 'card', 'card', 'upi', 'cash', 'bank'];
const taxRates = [0, 0, 5, 8.5];

let randomSeed = 2026;
const random = () => {
  randomSeed = (randomSeed * 1664525 + 1013904223) % 4294967296;
  return randomSeed / 4294967296;
};

const seed = async () => {
  await connectDB();

  console.log('[seed] clearing existing demo data...');
  await Promise.all([
    Product.deleteMany({}),
    Sale.deleteMany({}),
    StockMovement.deleteMany({}),
    Counter.deleteMany({}),
  ]);

  const createdProducts = await Product.insertMany(products);
  console.log(`[seed] inserted ${createdProducts.length} products`);

  await StockMovement.insertMany(
    createdProducts.map((product) => ({
      product: product._id,
      type: 'initial',
      change: product.stock,
      previousStock: 0,
      newStock: product.stock,
      reason: 'Demo opening stock',
    }))
  );

  const today = startOfDay(new Date());
  const now = new Date();
  const invoiceCounters = new Map();
  let saleCount = 0;

  for (let dayOffset = 6; dayOffset >= 0; dayOffset -= 1) {
    const day = addDays(today, -dayOffset);
    const key = dateKey(day);
    const salesForDay = dayOffset === 0 ? 4 : 3 + (dayOffset % 3);

    for (let index = 0; index < salesForDay; index += 1) {
      let saleDate = new Date(day);
      saleDate.setHours(9 + index * 2, (index * 17 + 8) % 60, 0, 0);

      if (saleDate > now) {
        saleDate = new Date(now.getTime() - (salesForDay - index) * 25 * 60 * 1000);
      }

      const itemCount = 1 + Math.floor(random() * 4);
      const chosen = new Set();
      const items = [];

      while (items.length < itemCount) {
        const productIndex = Math.floor(random() * createdProducts.length);
        if (chosen.has(productIndex)) continue;
        chosen.add(productIndex);

        const product = createdProducts[productIndex];
        const quantity = product.category === 'Beverages' && random() > 0.6 ? 2 : 1;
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
      const discount = random() > 0.78 ? round2(subtotal * 0.05) : 0;
      const taxRate = taxRates[Math.floor(random() * taxRates.length)];
      const tax = round2((subtotal - discount) * (taxRate / 100));
      const total = round2(subtotal - discount + tax);
      const paymentMethod = paymentMethods[Math.floor(random() * paymentMethods.length)];
      const amountPaid =
        paymentMethod === 'cash' ? Math.ceil(total / 5) * 5 : total;
      const seq = (invoiceCounters.get(key) || 0) + 1;
      invoiceCounters.set(key, seq);

      await Sale.create({
        invoiceNo: `INV-${key.replace(/-/g, '')}-${String(seq).padStart(4, '0')}`,
        items,
        subtotal,
        discount,
        taxRate,
        tax,
        total,
        amountPaid: round2(amountPaid),
        changeDue: round2(amountPaid - total),
        paymentMethod,
        customerName: customerNames[Math.floor(random() * customerNames.length)],
        cashier: 'Demo cashier',
        status: 'completed',
        createdAt: saleDate,
        updatedAt: saleDate,
      });

      saleCount += 1;
    }
  }

  // Add one voided sale so the sales history demonstrates that workflow.
  const yesterday = addDays(today, -1);
  const voidKey = dateKey(yesterday);
  const voidSeq = (invoiceCounters.get(voidKey) || 0) + 1;
  const voidProduct = createdProducts[0];
  const voidSubtotal = voidProduct.price;
  await Sale.create({
    invoiceNo: `INV-${voidKey.replace(/-/g, '')}-${String(voidSeq).padStart(4, '0')}`,
    items: [
      {
        product: voidProduct._id,
        name: voidProduct.name,
        sku: voidProduct.sku,
        unit: voidProduct.unit,
        price: voidProduct.price,
        quantity: 1,
        subtotal: voidSubtotal,
      },
    ],
    subtotal: voidSubtotal,
    discount: 0,
    taxRate: 0,
    tax: 0,
    total: voidSubtotal,
    amountPaid: voidSubtotal,
    changeDue: 0,
    paymentMethod: 'card',
    customerName: 'Demo customer',
    cashier: 'Demo cashier',
    status: 'voided',
    voidedAt: new Date(yesterday.getTime() + 12 * 60 * 60 * 1000),
    voidReason: 'Demo voided transaction',
    createdAt: new Date(yesterday.getTime() + 11 * 60 * 60 * 1000),
    updatedAt: new Date(yesterday.getTime() + 12 * 60 * 60 * 1000),
  });
  invoiceCounters.set(voidKey, voidSeq);

  await Promise.all(
    [...invoiceCounters.entries()].map(([key, seq]) =>
      Counter.create({ _id: `invoice-${key.replace(/-/g, '')}`, seq })
    )
  );

  console.log(`[seed] inserted ${saleCount + 1} sales across the last 7 days`);
  console.log('[seed] done. Start the app with: npm start');
};

seed()
  .catch((error) => {
    console.error('[seed] failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
