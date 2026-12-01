const validator = require('validator');
const ContactEnquiry = require('../models/contactEnquiryModel');
const sendEmail = require('../utils/email');

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

exports.createContactEnquiry = async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '')
      .trim()
      .toLowerCase();
    const message = String(req.body.message || '').trim();

    if (!name || !email || !message) {
      return res.status(400).json({
        status: 'fail',
        message: 'Please provide your name, email address, and message.',
      });
    }

    if (
      name.length > 100 ||
      message.length > 5000 ||
      !validator.isEmail(email)
    ) {
      return res.status(400).json({
        status: 'fail',
        message: 'Please check your details and enter a valid email address.',
      });
    }

    // Save enquiry to MongoDB first.
    const enquiry = await ContactEnquiry.create({
      name,
      email,
      message,
    });

    // Send email notification.
    let emailNotificationSent = false;

    try {
      const recipient = String(
        process.env.CONTACT_NOTIFICATION_EMAIL || '',
      ).trim();

      if (!recipient) {
        throw new Error('CONTACT_NOTIFICATION_EMAIL is not configured.');
      }

      const safeName = escapeHtml(name);
      const safeEmail = escapeHtml(email);
      const safeMessage = escapeHtml(message).replace(/\r?\n/g, '<br>');

      await sendEmail({
        to: recipient,
        replyTo: email,
        subject: `New website enquiry from ${name}`,
        message: [
          'New contact form enquiry',
          `Name: ${name}`,
          `Email: ${email}`,
          '',
          'Message:',
          message,
        ].join('\n'),
        html: `
          <h2>New website enquiry</h2>
          <p><strong>Name:</strong> ${safeName}</p>
          <p><strong>Email:</strong> ${safeEmail}</p>
          <p><strong>Message:</strong><br>${safeMessage}</p>
        `,
        category: 'contact-enquiry',
      });

      emailNotificationSent = true;
      enquiry.emailNotificationSent = true;
      await enquiry.save();
    } catch (emailError) {
      console.error(
        'Contact enquiry email notification failed:',
        emailError.message,
      );
    }

    return res.status(201).json({
      status: 'success',
      message: emailNotificationSent
        ? 'Thank you! Your enquiry has been received.'
        : 'Your enquiry has been saved. Email notification is temporarily unavailable.',
      data: {
        enquiryId: enquiry._id,
        emailNotificationSent,
      },
    });
  } catch (error) {
    return next(error);
  }
};
