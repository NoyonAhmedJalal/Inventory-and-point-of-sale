const AuditLog = require('../models/AuditLog');

/**
 * Writes an audit entry without ever failing the business operation.
 * `actor` can be supplied for public actions such as customer orders.
 */
const recordAudit = async (
  req,
  { action, entityType = '', entityId = '', description = '', metadata, actor }
) => {
  try {
    const user = actor || req?.user || null;

    await AuditLog.create({
      actor: user?._id || null,
      actorName: user?.name || '',
      actorEmail: user?.email || '',
      actorRole: user?.role || '',
      action,
      entityType,
      entityId: entityId ? String(entityId) : '',
      description,
      metadata,
      ip: String(req?.ip || ''),
      userAgent: String(req?.get?.('user-agent') || '').slice(0, 220),
    });
  } catch (error) {
    console.error('[audit] failed to write entry:', error.message);
  }
};

module.exports = recordAudit;
