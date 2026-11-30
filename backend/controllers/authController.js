const crypto = require('crypto');
const { promisify } = require('util');
const jwt = require('jsonwebtoken');
const User = require('../models/userModel');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const sendEmail = require('../utils/email');

const signToken = id => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN,
  });
};

const createSendToken = (user, statusCode, res) => {
  const token = signToken(user._id);
  const cookieOptions = {
    expires: new Date(
      Date.now() + process.env.JWT_COOKIE_EXPIRES_IN * 24 * 60 * 60 * 1000,
    ),
    httpOnly: true,
  };
  if (process.env.NODE_ENV === 'production') cookieOptions.secure = true;

  res.cookie('jwt', token, cookieOptions);

  // Remove password from output
  user.password = undefined;

  res.status(statusCode).json({
    status: 'success',
    token,
    data: {
      user,
    },
  });
};

function parseIndianMobile(rawPhone) {
  const compact = String(rawPhone || '')
    .trim()
    .replace(/[\s()-]/g, '');
  const indianMobile = compact.startsWith('+91')
    ? compact.slice(3)
    : compact.startsWith('91') && compact.length === 12
      ? compact.slice(2)
      : compact.startsWith('0') && compact.length === 11
        ? compact.slice(1)
        : compact;

  if (!/^[6-9]\d{9}$/.test(indianMobile)) return null;
  return {
    indianMobile,
    formatted: `+91${indianMobile}`,
  };
}

exports.signup = catchAsync(async (req, res, next) => {
  const email = String(req.body.email || '')
    .trim()
    .toLowerCase();
  const submittedPhoneNumber = String(req.body.phoneNumber || '').trim();

  if (!submittedPhoneNumber) {
    return next(new AppError('Please provide your Indian mobile number.', 400));
  }

  const parsedPhone = parseIndianMobile(submittedPhoneNumber);
  if (!parsedPhone) {
    return next(
      new AppError(
        'Please enter a valid 10-digit Indian mobile number. You may include +91.',
        400,
      ),
    );
  }

  const { indianMobile, formatted: phoneNumber } = parsedPhone;

  // Explicitly check for duplicate email or WhatsApp/mobile number before creating the user
  const [existingEmail, existingPhone] = await Promise.all([
    email
      ? User.findOne({ email }).setOptions({ skipActiveFilter: true }).lean()
      : null,
    User.findOne({
      phoneNumber: { $in: [phoneNumber, indianMobile, `91${indianMobile}`] },
    })
      .setOptions({ skipActiveFilter: true })
      .lean(),
  ]);

  if (existingEmail) {
    return next(
      new AppError(
        'An account with this email address already exists. Please log in or use Forgot Password.',
        409,
      ),
    );
  }

  if (existingPhone) {
    return next(
      new AppError(
        'An account with this WhatsApp / mobile number already exists. Please log in to your existing account.',
        409,
      ),
    );
  }

  const newUser = await User.create({
    name: req.body.name,
    email,
    phoneNumber,
    password: req.body.password,
    passwordConfirm: req.body.passwordConfirm,
  });

  createSendToken(newUser, 201, res);
});

exports.login = catchAsync(async (req, res, next) => {
  const email = String(req.body.email || '')
    .trim()
    .toLowerCase();
  const { password } = req.body;

  // 1) Check if email and password exist
  if (!email || !password) {
    return next(new AppError('Please provide email and password!', 400));
  }

  // 2) Check if user exists && password is correct
  const user = await User.findOne({ email }).select('+password +active');

  if (!user || !(await user.correctPassword(password, user.password))) {
    return next(new AppError('Incorrect email or password', 401));
  }

  if (user.active === false) {
    return next(
      new AppError(
        'This account has been deactivated. Please contact support.',
        401,
      ),
    );
  }

  // 3) If everything ok, send token to client
  createSendToken(user, 200, res);
});

exports.protect = catchAsync(async (req, res, next) => {
  // 1) Getting token and check if it's there
  let token;
  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return next(
      new AppError('You are not logged in! Please log in to get access.', 401),
    );
  }

  // 2) Verification token
  const decoded = await promisify(jwt.verify)(token, process.env.JWT_SECRET);

  // 3) Check if user still exists
  const currentUser = await User.findOne({
    _id: decoded.id,
  })
    .select('+active')
    .setOptions({ skipActiveFilter: true });

  if (!currentUser) {
    return next(
      new AppError(
        'The user belonging to this token does no longer exist.',
        401,
      ),
    );
  }

  if (currentUser.active === false) {
    return next(
      new AppError(
        'This account has been deactivated. Please contact support.',
        401,
      ),
    );
  }

  // 4) Check if user changed password after the token was issued
  if (currentUser.changedPasswordAfter(decoded.iat)) {
    return next(
      new AppError('User recently changed password! Please log in again.', 401),
    );
  }

  // GRANT ACCESS TO PROTECTED ROUTE
  req.user = currentUser;
  next();
});

// This generic function handles your 'admin' checks
exports.restrictTo = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return next(
        new AppError('You do not have permission to perform this action', 403),
      );
    }

    next();
  };
};

exports.forgotPassword = catchAsync(async (req, res, next) => {
  const email = String(req.body.email || '')
    .trim()
    .toLowerCase();

  if (!email) {
    return next(
      new AppError('Please enter your registered email address.', 400),
    );
  }

  // 1) Get user based on POSTed email
  const user = await User.findOne({ email })
    .select('+active')
    .setOptions({ skipActiveFilter: true });

  if (!user) {
    return next(
      new AppError('No account was found with that email address.', 404),
    );
  }

  if (user.active === false) {
    return next(
      new AppError(
        'This account has been deactivated. Please contact support.',
        401,
      ),
    );
  }

  // 2) Generate a 6-digit password reset OTP (valid for 10 minutes)
  const resetOtp = user.createPasswordResetOtp();
  await user.save({ validateBeforeSave: false });

  // 3) Send the OTP to the user's email
  const customerName = String(user.name || 'Customer').trim();
  const message = [
    `Hello ${customerName},`,
    '',
    `Your Radha Rani Studio password reset code is: ${resetOtp}`,
    'This code is valid for 10 minutes.',
    '',
    'If you did not request a password reset, you can safely ignore this email.',
    '',
    'Warm regards,',
    'Radha Rani Studio',
  ].join('\n');

  const html = `
    <div style="margin:0;padding:28px 12px;background:#f7f4ef;font-family:Arial,sans-serif;color:#312418;">
      <div style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #e9e1d6;border-radius:12px;overflow:hidden;">
        <div style="padding:22px 26px 18px;text-align:center;border-bottom:2px solid #e1a932;">
          <div style="font-family:Georgia,serif;font-size:20px;letter-spacing:2px;font-weight:bold;">RADHA RANI STUDIO</div>
          <div style="margin-top:5px;color:#84766a;font-size:12px;">Password Reset Verification</div>
        </div>
        <div style="padding:26px;">
          <p style="margin:0 0 14px;line-height:1.6;">Hello <strong>${customerName.replace(/[<>&"]/g, '')}</strong>,</p>
          <p style="margin:0 0 18px;line-height:1.6;color:#5e554d;">Use the 6-digit verification code below to reset your Radha Rani Studio account password:</p>
          <div style="margin:0 0 18px;padding:16px;text-align:center;background:#fdfaf4;border:1px solid #e6dccc;border-radius:8px;">
            <span style="font-family:Georgia,serif;font-size:30px;font-weight:bold;letter-spacing:8px;color:#312418;">${resetOtp}</span>
          </div>
          <p style="margin:0 0 12px;font-size:13px;color:#74695d;">This code expires in <strong>10 minutes</strong>. If you did not request a password reset, please ignore this email.</p>
          <p style="margin:20px 0 0;font-size:13px;color:#312418;">Warm regards,<br><strong>Radha Rani Studio</strong></p>
        </div>
      </div>
    </div>`;

  try {
    await sendEmail({
      email: user.email,
      subject: 'Your Radha Rani Studio Password Reset Code (Valid 10 Min)',
      message,
      html,
    });

    res.status(200).json({
      status: 'success',
      message: 'A 6-digit password reset code has been sent to your email.',
    });
  } catch (err) {
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    await user.save({ validateBeforeSave: false });

    console.error('Forgot password email error:', err.message);
    return next(
      new AppError(
        'There was an error sending the reset code. Please try again later.',
        500,
      ),
    );
  }
});

exports.resetPassword = catchAsync(async (req, res, next) => {
  const { password, passwordConfirm } = req.body;
  const rawCode = String(req.params.token || req.body.otp || '').trim();
  const email = String(req.body.email || '')
    .trim()
    .toLowerCase();

  if (!rawCode) {
    return next(new AppError('Please enter the 6-digit reset code.', 400));
  }

  if (!password || String(password).length < 8) {
    return next(
      new AppError(
        'Please enter a new password of at least 8 characters.',
        400,
      ),
    );
  }

  if (password !== passwordConfirm) {
    return next(new AppError('Passwords do not match.', 400));
  }

  // 1) Hash the OTP / token and find the matching unexpired user
  const hashedToken = crypto.createHash('sha256').update(rawCode).digest('hex');

  const query = {
    passwordResetToken: hashedToken,
    passwordResetExpires: { $gt: Date.now() },
  };
  if (!req.params.token) {
    if (!email) {
      return next(new AppError('Please provide your email address.', 400));
    }
    query.email = email;
  }

  const user = await User.findOne(query);

  // 2) If token/OTP is valid and unexpired, set the new password
  if (!user) {
    return next(
      new AppError(
        'Reset code is invalid or has expired. Please request a new one.',
        400,
      ),
    );
  }

  user.password = password;
  user.passwordConfirm = passwordConfirm;
  user.passwordResetToken = undefined;
  user.passwordResetExpires = undefined;
  await user.save({ validateModifiedOnly: true });

  // 3) Log the user in and return a fresh JWT
  createSendToken(user, 200, res);
});

exports.updatePassword = catchAsync(async (req, res, next) => {
  // 1) Get user from collection
  const user = await User.findById(req.user.id).select('+password');

  // 2) Check if POSTed current password is correct
  if (!(await user.correctPassword(req.body.passwordCurrent, user.password))) {
    return next(new AppError('Your current password is wrong.', 401));
  }

  // 3) If so, update password
  user.password = req.body.password;
  user.passwordConfirm = req.body.passwordConfirm;
  await user.save({ validateModifiedOnly: true });

  // 4) Log user in, send JWT
  createSendToken(user, 200, res);
});
