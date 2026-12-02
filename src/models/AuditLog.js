const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    actorName: { type: String, default: '', maxlength: 80 },
    actorEmail: { type: String, default: '', maxlength: 160 },
    actorRole: { type: String, default: '', maxlength: 30 },
    action: {
      type: String,
      required: true,
      index: true,
      maxlength: 80,
    },
    entityType: { type: String, default: '', maxlength: 60 },
    entityId: { type: String, default: '', maxlength: 80 },
    description: { type: String, default: '', maxlength: 400 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: undefined },
    ip: { type: String, default: '', maxlength: 60 },
    userAgent: { type: String, default: '', maxlength: 220 },
    createdAt: { type: Date, default: Date.now, index: true },
  },
  { versionKey: false }
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
