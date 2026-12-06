const express = require('express');
const morgan = require('morgan');
const cors = require('cors');

const packageRouter = require('./routes/packageRoutes');
const userRouter = require('./routes/userRoutes');
const bookingRouter = require('./routes/bokingRoutes');
const feedbackRouter = require('./routes/feedbackRoutes');
const authOtpRouter = require('./routes/authOtp');
const galleryRouter = require('./routes/galleryRoutes');

const whatsappWebhookRoutes = require('./routes/whatsappWebhookRoutes');
const contactRouter = require('./routes/contactRoutes');
const whatsappInboxRouter = require('./routes/whatsappInboxRoutes');

const app = express();

app.use(
  cors({
    origin: [
      'https://radharanistudio.in',
      'https://www.radharanistudio.in',

      // Local development
      'http://127.0.0.1:5500',
      'http://localhost:5500',
      'http://127.0.0.1:8080',
      'http://localhost:8080',
    ],
    credentials: true,
  }),
);

if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

app.use(express.json());

// Routes
app.use('/api/v1/feedbacks', feedbackRouter);
app.use('/api/v1/packages', packageRouter);
app.use('/api/v1/users', userRouter);
app.use('/api/v1/bookings', bookingRouter);
app.use('/api/v1/auth', authOtpRouter);
app.use('/api/v1/galleries', galleryRouter);
app.use('/api/v1/webhooks/whatsapp', whatsappWebhookRoutes);
app.use('/api/v1/contact', contactRouter);
app.use('/api/v1/whatsapp/admin', whatsappInboxRouter);

// Handle unknown routes
app.use((req, res, next) => {
  res.status(404).json({
    status: 'fail',
    message: `Cannot find ${req.originalUrl} on this server`,
  });
});

// Global error handler
app.use((err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let status = err.status || 'error';
  let message = err.message || 'Something went wrong';

  // Invalid MongoDB document values, such as an invalid event date
  if (err.name === 'ValidationError' || err.name === 'CastError') {
    statusCode = 400;
    status = 'fail';
    message = 'Invalid data provided. Please check your input.';
  }

  res.status(statusCode).json({
    status,
    message,
  });
});

module.exports = app;
