const AuditLog = require('../models/AuditLog');
const asyncHandler = require('../utils/asyncHandler');

const escapeRegex = (value = '') => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const parsePage = (value, fallback = 1) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parseLimit = (value, fallback = 25, max = 100) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
};

const listAuditLogs = asyncHandler(async (req, res) => {
  const page = parsePage(req.query.page);
  const limit = parseLimit(req.query.limit);
  const query = {};

  if (req.query.action && req.query.action !== 'all') {
    query.action = String(req.query.action);
  }

  if (req.query.entityType && req.query.entityType !== 'all') {
    query.entityType = String(req.query.entityType);
  }

  if (req.query.search) {
    const search = new RegExp(escapeRegex(String(req.query.search).trim().slice(0, 80)), 'i');
    query.$or = [
      { actorName: search },
      { actorEmail: search },
      { description: search },
      { action: search },
      { entityId: search },
    ];
  }

  const [logs, total, actionValues, entityValues] = await Promise.all([
    AuditLog.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(query),
    AuditLog.distinct('action'),
    AuditLog.distinct('entityType'),
  ]);

  res.json({
    success: true,
    data: logs,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit)),
    },
    meta: {
      actions: actionValues.filter(Boolean).sort(),
      entityTypes: entityValues.filter(Boolean).sort(),
    },
  });
});

module.exports = { listAuditLogs };
