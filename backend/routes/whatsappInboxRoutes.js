const express = require('express');
const authController = require('../controllers/authController');
const whatsappInboxController = require('../controllers/whatsappInboxController');

const router = express.Router();

router.use(authController.protect);
router.use(authController.restrictTo('admin'));

router.get('/conversations', whatsappInboxController.getConversations);
router.get(
  '/conversations/:waId/messages',
  whatsappInboxController.getConversationMessages,
);
router.post(
  '/conversations/:waId/reply',
  whatsappInboxController.sendAdminReply,
);

module.exports = router;
