const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required.'],
      trim: true,
      maxlength: [80, 'Name cannot exceed 80 characters.'],
    },
    email: {
      type: String,
      required: [true, 'Email is required.'],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: [160, 'Email cannot exceed 160 characters.'],
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: {
        values: ['admin', 'manager', 'cashier', 'customer'],
        message: 'Role must be admin, manager, cashier or customer.',
      },
      default: 'customer',
      index: true,
    },
    phone: {
      type: String,
      default: '',
      trim: true,
      maxlength: [30, 'Phone cannot exceed 30 characters.'],
    },
    address: {
      type: String,
      default: '',
      trim: true,
      maxlength: [220, 'Address cannot exceed 220 characters.'],
    },
    city: {
      type: String,
      default: '',
      trim: true,
      maxlength: [80, 'City cannot exceed 80 characters.'],
    },
    postalCode: {
      type: String,
      default: '',
      trim: true,
      maxlength: [20, 'Postal code cannot exceed 20 characters.'],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.index({ role: 1, isActive: 1 });

module.exports = mongoose.model('User', userSchema);