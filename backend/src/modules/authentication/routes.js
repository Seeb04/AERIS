import { Router } from 'express';

import { ipThrottle, loginThrottle } from '../../shared/middleware/login-throttle.js';
import { requireAuth } from '../../shared/middleware/require-auth.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  signupSchema,
  verifyEmailSchema,
} from './validation.js';

export const authRouter = Router();

authRouter.get('/csrf', controller.csrfToken);
authRouter.post(
  '/login',
  loginThrottle,
  validate({ body: loginSchema }),
  controller.login,
);
authRouter.post(
  '/signup',
  ipThrottle('signup', 5),
  validate({ body: signupSchema }),
  controller.signup,
);
authRouter.post(
  '/verify-email',
  validate({ body: verifyEmailSchema }),
  controller.verifyEmail,
);
authRouter.post(
  '/resend-verification',
  ipThrottle('resend-verification', 5),
  validate({ body: resendVerificationSchema }),
  controller.resendVerification,
);
authRouter.post(
  '/forgot-password',
  ipThrottle('forgot-password', 5),
  validate({ body: forgotPasswordSchema }),
  controller.forgotPassword,
);
authRouter.post(
  '/reset-password',
  ipThrottle('reset-password', 10),
  validate({ body: resetPasswordSchema }),
  controller.resetPassword,
);
authRouter.get('/me', requireAuth, controller.me);
authRouter.post('/logout', requireAuth, controller.logout);
authRouter.patch(
  '/password',
  requireAuth,
  validate({ body: changePasswordSchema }),
  controller.changePassword,
);
