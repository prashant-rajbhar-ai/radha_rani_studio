const mongoose = require('mongoose');

const whatsappMessageSchema = new mongoose.Schema(
  {
    waId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    customerName: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    direction: {
      type: String,
      enum: ['inbound', 'outbound'],
      required: true,
    },
    senderType: {
      type: String,
      enum: ['customer', 'admin', 'bot'],
      default: 'customer',
    },
    type: {
      type: String,
      default: 'text',
    },
    body: {
      type: String,
      required: true,
      maxlength: 4096,
    },
    mediaId: {
      type: String,
      trim: true,
      default: '',
    },
    mediaKey: {
      type: String,
      trim: true,
      default: '',
    },
    mediaUrl: {
      type: String,
      trim: true,
      default: '',
    },
    mediaMimeType: {
      type: String,
      trim: true,
      default: '',
    },
    mediaSizeBytes: {
      type: Number,
      default: 0,
    },
    metaMessageId: {
      type: String,
      trim: true,
    },
    readByAdmin: {
      type: Boolean,
      default: false,
      index: true,
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  { timestamps: true },
);

whatsappMessageSchema.index({ waId: 1, timestamp: -1 });
whatsappMessageSchema.index(
  { metaMessageId: 1 },
  { unique: true, sparse: true, name: 'unique_wa_meta_message_id' },
);

const WhatsAppMessage = mongoose.model(
  'WhatsAppMessage',
  whatsappMessageSchema,
);

module.exports = WhatsAppMessage;
