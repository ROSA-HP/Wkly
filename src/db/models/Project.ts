import mongoose from 'mongoose';
import { ALLOWED_COLORS } from './Task.js';

export const ALLOWED_PROJECT_STATUSES = ['active', 'paused', 'completed', 'archived'] as const;
export const MAX_PROJECT_DEPTH = 3;
export const MAX_PROJECT_NOTES = 100;
export const MAX_PROJECT_NOTE_LENGTH = 5000;

const projectNoteSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, maxlength: 100 },
    text: { type: String, required: true, trim: true, maxlength: MAX_PROJECT_NOTE_LENGTH },
    createdAt: { type: String, required: true, maxlength: 64 },
    updatedAt: { type: String, required: true, maxlength: 64 },
  },
  { _id: false, strict: true }
);

const projectSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
    },
    categoryId: {
      type: String,
      default: null,
      index: true,
    },
    color: {
      type: String,
      required: true,
      enum: ALLOWED_COLORS,
      default: 'Lavender',
    },
    icon: {
      type: String,
      default: 'folder',
      trim: true,
      maxlength: 64,
    },
    status: {
      type: String,
      enum: ALLOWED_PROJECT_STATUSES,
      default: 'active',
      index: true,
    },
    startDate: {
      type: String,
      default: null,
      maxlength: 16,
    },
    deadline: {
      type: String,
      default: null,
      maxlength: 16,
    },
    parentId: {
      type: String,
      default: null,
      index: true,
    },
    order: {
      type: Number,
      default: 0,
      min: 0,
      max: 10000,
    },
    notes: {
      type: [projectNoteSchema],
      default: [],
      validate: [
        (arr: unknown[]) => !arr || arr.length <= MAX_PROJECT_NOTES,
        'Exceeded maximum allowed project notes',
      ],
    },
  },
  {
    timestamps: true,
    strict: true,
  }
);

projectSchema.index({ userId: 1, parentId: 1, order: 1 });

export const Project = mongoose.model('Project', projectSchema);
