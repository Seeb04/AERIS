import { Router } from 'express';

import { ipThrottle, loginThrottle } from '../../shared/middleware/login-throttle.js';
import { denyReadOnly } from '../../shared/middleware/require-role.js';
import { requireAuth } from '../../shared/middleware/require-auth.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import {
  changeEmailSchema,
  changePasswordSchema,
  debugLoginSchema,
  forgotPasswordSchema,
  loginSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  roleRequestSchema,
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
  '/debug-login',
  ipThrottle('debug-login', 10),
  validate({ body: debugLoginSchema }),
  controller.debugLogin,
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
  denyReadOnly,
  validate({ body: changePasswordSchema }),
  controller.changePassword,
);
authRouter.patch(
  '/email',
  requireAuth,
  denyReadOnly,
  ipThrottle('email-change', 5),
  validate({ body: changeEmailSchema }),
  controller.changeEmail,
);
authRouter.post(
  '/verification',
  requireAuth,
  ipThrottle('verification', 5),
  controller.sendVerification,
);
authRouter.post(
  '/role-request',
  requireAuth,
  denyReadOnly,
  validate({ body: roleRequestSchema }),
  controller.requestRoleChange,
);
authRouter.delete('/role-request', requireAuth, denyReadOnly, controller.cancelRoleRequest);
