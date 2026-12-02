const User = require('../models/User');
const Session = require('../models/Session');
const Product = require('../models/Product');
const Sale = require('../models/Sale');
const Order = require('../models/Order');
const AuditLog = require('../models/AuditLog');
const asyncHandler = require('../utils/asyncHandler');
const { dateKey } = require('../utils/date');

const getOverview = asyncHandler(async (req, res) => {
  const todayKey = dateKey(new Date());
  const [year, month, day] = todayKey.split('-').map(Number);
  const start = new Date(year, month - 1, day);
  const end = new Date(year, month - 1, day + 1);

  const [
    totalUsers,
    activeUsers,
    admins,
    managers,
    cashiers,
    activeSessions,
    totalProducts,
    lowStock,
    todayOrders,
    revenue,
    totalOnlineOrders,
    pendingOnlineOrders,
    todayOnlineOrders,
    onlineRevenue,
    totalAuditLogs,
  ] = await Promise.all([
    User.countDocuments({ role: { $in: ['admin', 'manager', 'cashier'] } }),
    User.countDocuments({ role: { $in: ['admin', 'manager', 'cashier'] }, isActive: true }),
    User.countDocuments({ role: 'admin', isActive: true }),
    User.countDocuments({ role: 'manager', isActive: true }),
    User.countDocuments({ role: 'cashier', isActive: true }),
    Session.countDocuments({ expiresAt: { $gt: new Date() } }),
    Product.countDocuments({ isActive: true }),
    Product.countDocuments({
      isActive: true,
      $expr: {
        $and: [
          { $lte: ['$stock', '$lowStockThreshold'] },
          { $gt: ['$stock', 0] },
        ],
      },
    }),
    Sale.countDocuments({ status: 'completed', createdAt: { $gte: start, $lt: end } }),
    Sale.aggregate([
      { $match: { status: 'completed', createdAt: { $gte: start, $lt: end } } },
      { $group: { _id: null, total: { $sum: '$total' } } },
    ]),
    Order.countDocuments(),
    Order.countDocuments({ status: { $in: ['pending', 'processing', 'shipped'] } }),
    Order.countDocuments({ createdAt: { $gte: start, $lt: end } }),
    Order.aggregate([
      {
        $match: {
          createdAt: { $gte: start, $lt: end },
          status: { $ne: 'cancelled' },
        },
      },
      { $group: { _id: null, total: { $sum: '$total' } } },
    ]),
    AuditLog.countDocuments(),
  ]);

  res.json({
    success: true,
    data: {
      users: {
        total: totalUsers,
        active: activeUsers,
        admins,
        managers,
        cashiers,
      },
      sessions: { active: activeSessions },
      products: { total: totalProducts, lowStock },
      sales: {
        todayOrders,
        todayRevenue: revenue[0]?.total || 0,
      },
      orders: {
        total: totalOnlineOrders,
        pending: pendingOnlineOrders,
        today: todayOnlineOrders,
        todayRevenue: onlineRevenue[0]?.total || 0,
      },
      audit: { total: totalAuditLogs },
      generatedAt: new Date().toISOString(),
    },
  });
});

module.exports = { getOverview };
