import mongoose from 'mongoose';
import { ALLOWED_COLORS } from './Task.js';

export const ALLOWED_CATEGORY_KINDS = ['training', 'studying', 'other'] as const;

const categorySchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    color: {
      type: String,
      required: true,
      enum: ALLOWED_COLORS,
      default: 'Mint',
    },
    icon: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64,
      default: 'tag',
    },
    kind: {
      type: String,
      required: true,
      enum: ALLOWED_CATEGORY_KINDS,
      default: 'other',
    },
    order: {
      type: Number,
      default: 0,
      min: 0,
      max: 10000,
    },
  },
  {
    timestamps: true,
    strict: true,
  }
);

categorySchema.index({ userId: 1, order: 1 });

export const Category = mongoose.model('Category', categorySchema);
