const mongoose = require('mongoose');

const saleItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    name: { type: String, required: true },
    sku: { type: String, required: true },
    unit: { type: String, default: 'pcs' },
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 0.001 },
    subtotal: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const saleSchema = new mongoose.Schema(
  {
    invoiceNo: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    items: {
      type: [saleItemSchema],
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: 'A sale must contain at least one item.',
      },
    },
    subtotal: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 0, min: 0, max: 100 },
    tax: { type: Number, default: 0, min: 0 },
    total: { type: Number, required: true, min: 0 },
    amountPaid: { type: Number, required: true, min: 0 },
    changeDue: { type: Number, default: 0, min: 0 },
    paymentMethod: {
      type: String,
      enum: {
        values: ['cash', 'card', 'upi', 'bank'],
        message: 'Payment method must be cash, card, upi or bank.',
      },
      default: 'cash',
    },
    customerName: {
      type: String,
      default: 'Walk-in customer',
      trim: true,
      maxlength: [80, 'Customer name cannot exceed 80 characters.'],
    },
    customerPhone: {
      type: String,
      default: '',
      trim: true,
      maxlength: [30, 'Customer phone cannot exceed 30 characters.'],
    },
    cashier: {
      type: String,
      default: 'Front desk',
      trim: true,
      maxlength: [60, 'Cashier name cannot exceed 60 characters.'],
    },
    note: {
      type: String,
      default: '',
      trim: true,
      maxlength: [300, 'Note cannot exceed 300 characters.'],
    },
    status: {
      type: String,
      enum: ['completed', 'voided'],
      default: 'completed',
      index: true,
    },
    voidedAt: { type: Date, default: null },
    voidReason: { type: String, default: '' },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

saleSchema.index({ createdAt: -1 });
saleSchema.index({ status: 1, createdAt: -1 });
saleSchema.index({ paymentMethod: 1, createdAt: -1 });

saleSchema.virtual('itemCount').get(function itemCount() {
  return this.items.reduce((total, item) => total + item.quantity, 0);
});

module.exports = mongoose.model('Sale', saleSchema);
