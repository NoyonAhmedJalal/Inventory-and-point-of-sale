const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Product name is required.'],
      trim: true,
      maxlength: [120, 'Product name cannot exceed 120 characters.'],
    },
    sku: {
      type: String,
      required: [true, 'SKU is required.'],
      unique: true,
      trim: true,
      uppercase: true,
      maxlength: [40, 'SKU cannot exceed 40 characters.'],
    },
    category: {
      type: String,
      default: 'General',
      trim: true,
      maxlength: [60, 'Category cannot exceed 60 characters.'],
    },
    unit: {
      type: String,
      enum: {
        values: ['pcs', 'kg', 'g', 'ltr', 'ml', 'pack', 'box'],
        message: 'Unit must be one of: pcs, kg, g, ltr, ml, pack, box.',
      },
      default: 'pcs',
    },
    price: {
      type: Number,
      required: [true, 'Selling price is required.'],
      min: [0, 'Selling price cannot be negative.'],
    },
    cost: {
      type: Number,
      default: 0,
      min: [0, 'Cost price cannot be negative.'],
    },
    stock: {
      type: Number,
      default: 0,
      min: [0, 'Stock cannot be negative.'],
    },
    lowStockThreshold: {
      type: Number,
      default: 5,
      min: [0, 'Low-stock threshold cannot be negative.'],
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters.'],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

productSchema.index({ name: 'text', sku: 'text', description: 'text' });
productSchema.index({ category: 1, isActive: 1 });
productSchema.index({ stock: 1 });

productSchema.virtual('stockStatus').get(function stockStatus() {
  if (this.stock <= 0) return 'out';
  if (this.stock <= this.lowStockThreshold) return 'low';
  return 'healthy';
});

productSchema.virtual('stockValue').get(function stockValue() {
  return Math.round(this.stock * this.price * 100) / 100;
});

module.exports = mongoose.model('Product', productSchema);
