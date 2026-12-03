const mongoose = require('mongoose');

const whatsappLanguageSchema = new mongoose.Schema(
  {
    waId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    lang: {
      type: String,
      enum: ['en', 'hi'],
      default: 'en',
    },
  },
  { timestamps: true },
);

module.exports =
  mongoose.models.WhatsAppLanguage ||
  mongoose.model('WhatsAppLanguage', whatsappLanguageSchema);
