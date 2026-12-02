const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema(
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

const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    note: { type: String, default: '', maxlength: 300 },
    changedBy: { type: String, default: '' },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNo: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    customer: {
      name: {
        type: String,
        required: [true, 'Customer name is required.'],
        trim: true,
        maxlength: 80,
      },
      email: {
        type: String,
        required: [true, 'Email is required.'],
        lowercase: true,
        trim: true,
        maxlength: 160,
      },
      phone: {
        type: String,
        required: [true, 'Phone number is required.'],
        trim: true,
        maxlength: 30,
      },
      address: {
        type: String,
        required: [true, 'Delivery address is required.'],
        trim: true,
        maxlength: 220,
      },
      city: { type: String, default: '', trim: true, maxlength: 80 },
      postalCode: { type: String, default: '', trim: true, maxlength: 20 },
      note: { type: String, default: '', trim: true, maxlength: 300 },
    },
    items: {
      type: [orderItemSchema],
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: 'An order must contain at least one item.',
      },
    },
    subtotal: { type: Number, required: true, min: 0 },
    shipping: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 0, min: 0, max: 100 },
    tax: { type: Number, default: 0, min: 0 },
    total: { type: Number, required: true, min: 0 },
    paymentMethod: {
      type: String,
      enum: ['card', 'cod'],
      default: 'cod',
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'refunded'],
      default: 'pending',
      index: true,
    },
    paymentReference: { type: String, default: '' },
    status: {
      type: String,
      enum: ['pending', 'processing', 'shipped', 'completed', 'cancelled'],
      default: 'pending',
      index: true,
    },
    stockRestored: { type: Boolean, default: false },
    statusHistory: { type: [statusHistorySchema], default: [] },
  },
  {
    // Use a dedicated collection so storefront orders never collide with any
    // legacy order data that may already exist in the database.
    collection: 'store_orders',
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

orderSchema.index({ createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ 'customer.email': 1, createdAt: -1 });

orderSchema.virtual('itemCount').get(function itemCount() {
  return this.items.reduce((total, item) => total + Number(item.quantity || 0), 0);
});

module.exports = mongoose.model('Order', orderSchema);
