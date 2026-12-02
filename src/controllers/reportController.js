const Product = require('../models/Product');
const Sale = require('../models/Sale');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const { round2 } = require('../utils/money');
const {
  dateKey,
  parseDateKey,
  startOfDay,
  addDays,
  dayRange,
  getLastNDays,
} = require('../utils/date');

const sumItems = (sales) =>
  sales.reduce(
    (total, sale) =>
      total + sale.items.reduce((itemTotal, item) => itemTotal + item.quantity, 0),
    0
  );

const sumRevenue = (sales) => round2(sales.reduce((total, sale) => total + sale.total, 0));

const buildPaymentBreakdown = (sales) => {
  const breakdown = {
    cash: { method: 'cash', amount: 0, count: 0 },
    card: { method: 'card', amount: 0, count: 0 },
    upi: { method: 'upi', amount: 0, count: 0 },
    bank: { method: 'bank', amount: 0, count: 0 },
  };

  sales.forEach((sale) => {
    if (!breakdown[sale.paymentMethod]) {
      breakdown[sale.paymentMethod] = {
        method: sale.paymentMethod,
        amount: 0,
        count: 0,
      };
    }
    breakdown[sale.paymentMethod].amount = round2(
      breakdown[sale.paymentMethod].amount + sale.total
    );
    breakdown[sale.paymentMethod].count += 1;
  });

  return Object.values(breakdown);
};

const buildTopProducts = (sales, limit = 8) => {
  const products = new Map();

  sales.forEach((sale) => {
    sale.items.forEach((item) => {
      const key = String(item.product);
      const current = products.get(key) || {
        product: key,
        name: item.name,
        sku: item.sku,
        quantity: 0,
        revenue: 0,
      };
      current.quantity = round2(current.quantity + item.quantity);
      current.revenue = round2(current.revenue + item.subtotal);
      products.set(key, current);
    });
  });

  return [...products.values()]
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, limit);
};

const buildHourlySales = (sales) => {
  const hours = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    revenue: 0,
    orders: 0,
  }));

  sales.forEach((sale) => {
    const hour = new Date(sale.createdAt).getHours();
    hours[hour].revenue = round2(hours[hour].revenue + sale.total);
    hours[hour].orders += 1;
  });

  return hours;
};

const getDashboardSummary = asyncHandler(async (req, res) => {
  const todayStart = startOfDay(new Date());
  const todayEnd = addDays(todayStart, 1);
  const weekDays = getLastNDays(7, todayStart);
  const weekStart = weekDays[0];
  const todayKey = dateKey(todayStart);
  const yesterdayKey = dateKey(addDays(todayStart, -1));

  const [weekSales, recentSales, lowStockProducts, productStats] = await Promise.all([
    Sale.find({
      status: 'completed',
      createdAt: { $gte: weekStart, $lt: todayEnd },
    })
      .select('invoiceNo total paymentMethod createdAt items')
      .lean(),
    Sale.find({ status: 'completed' })
      .sort({ createdAt: -1 })
      .limit(6)
      .select('invoiceNo customerName total paymentMethod createdAt items status')
      .lean(),
    Product.find({
      isActive: true,
      $expr: { $lte: ['$stock', '$lowStockThreshold'] },
    })
      .sort({ stock: 1, name: 1 })
      .limit(6)
      .select('name sku category stock lowStockThreshold unit price')
      .lean(),
    Product.aggregate([
      { $match: { isActive: true } },
      {
        $group: {
          _id: null,
          totalProducts: { $sum: 1 },
          lowStock: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $lte: ['$stock', '$lowStockThreshold'] },
                    { $gt: ['$stock', 0] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          outOfStock: {
            $sum: { $cond: [{ $eq: ['$stock', 0] }, 1, 0] },
          },
          inventoryValue: {
            $sum: { $multiply: ['$stock', '$price'] },
          },
          inventoryCostValue: {
            $sum: { $multiply: ['$stock', '$cost'] },
          },
        },
      },
    ]),
  ]);

  const todaySales = weekSales.filter((sale) => dateKey(new Date(sale.createdAt)) === todayKey);
  const yesterdaySales = weekSales.filter(
    (sale) => dateKey(new Date(sale.createdAt)) === yesterdayKey
  );

  const todayRevenue = sumRevenue(todaySales);
  const yesterdayRevenue = sumRevenue(yesterdaySales);
  const revenueChangePct =
    yesterdayRevenue > 0
      ? round2(((todayRevenue - yesterdayRevenue) / yesterdayRevenue) * 100)
      : todayRevenue > 0
        ? 100
        : 0;

  const week = weekDays.map((day) => {
    const key = dateKey(day);
    const daySales = weekSales.filter((sale) => dateKey(new Date(sale.createdAt)) === key);
    return {
      date: key,
      revenue: sumRevenue(daySales),
      orders: daySales.length,
      items: round2(sumItems(daySales)),
    };
  });

  const stats = productStats[0] || {
    totalProducts: 0,
    lowStock: 0,
    outOfStock: 0,
    inventoryValue: 0,
    inventoryCostValue: 0,
  };

  res.json({
    success: true,
    data: {
      stats: {
        todayRevenue,
        todayOrders: todaySales.length,
        todayItems: round2(sumItems(todaySales)),
        averageOrderValue:
          todaySales.length > 0 ? round2(todayRevenue / todaySales.length) : 0,
        yesterdayRevenue,
        revenueChangePct,
        totalProducts: stats.totalProducts,
        lowStock: stats.lowStock,
        outOfStock: stats.outOfStock,
        inventoryValue: round2(stats.inventoryValue),
        inventoryCostValue: round2(stats.inventoryCostValue),
      },
      week,
      recentSales,
      lowStockProducts,
      topProductsToday: buildTopProducts(todaySales, 5),
    },
  });
});

const getDailyReport = asyncHandler(async (req, res) => {
  const requestedDate = req.query.date || dateKey(new Date());

  if (!parseDateKey(requestedDate)) {
    throw new ApiError(400, 'Date must be a valid YYYY-MM-DD value.');
  }

  const { start, end, key } = dayRange(requestedDate);

  const [sales, voidedOrders] = await Promise.all([
    Sale.find({
      status: 'completed',
      createdAt: { $gte: start, $lt: end },
    })
      .sort({ createdAt: -1 })
      .lean(),
    Sale.countDocuments({
      status: 'voided',
      createdAt: { $gte: start, $lt: end },
    }),
  ]);

  const revenue = sumRevenue(sales);
  const items = round2(sumItems(sales));
  const subtotal = round2(sales.reduce((total, sale) => total + sale.subtotal, 0));
  const discount = round2(sales.reduce((total, sale) => total + sale.discount, 0));
  const tax = round2(sales.reduce((total, sale) => total + sale.tax, 0));

  res.json({
    success: true,
    data: {
      date: key,
      stats: {
        revenue,
        orders: sales.length,
        items,
        subtotal,
        discount,
        tax,
        averageOrderValue: sales.length > 0 ? round2(revenue / sales.length) : 0,
        voidedOrders,
      },
      paymentBreakdown: buildPaymentBreakdown(sales),
      topProducts: buildTopProducts(sales),
      hourly: buildHourlySales(sales),
      sales,
    },
  });
});

module.exports = { getDashboardSummary, getDailyReport };
