import { Router } from 'express';

import { loginThrottle } from '../../shared/middleware/login-throttle.js';
import { requireAuth } from '../../shared/middleware/require-auth.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import { changePasswordSchema, loginSchema } from './validation.js';

export const authRouter = Router();

authRouter.get('/csrf', controller.csrfToken);
authRouter.post(
  '/login',
  loginThrottle,
  validate({ body: loginSchema }),
  controller.login,
);
authRouter.get('/me', requireAuth, controller.me);
authRouter.post('/logout', requireAuth, controller.logout);
authRouter.patch(
  '/password',
  requireAuth,
  validate({ body: changePasswordSchema }),
  controller.changePassword,
);
