import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';

import { env } from './config/env.js';
import { buildSessionMiddleware } from './config/session.js';
import { auditRouter, usersRouter, referenceAdminRouter } from './modules/administration/routes.js';
import { authRouter } from './modules/authentication/routes.js';
import { aircraftRouter, clientsRouter } from './modules/clients-aircraft/routes.js';
import { invoicesRouter, paymentsRouter } from './modules/finance/routes.js';
import { healthRouter } from './modules/health/routes.js';
import { partsRouter, inventoryRouter } from './modules/inventory/routes.js';
import { notificationsRouter } from './modules/notifications/routes.js';
import { tasksRouter, workOrdersRouter } from './modules/maintenance/routes.js';
import { referenceRouter, resourcesRouter } from './modules/resources/routes.js';
import { reportsRouter } from './modules/reporting/routes.js';
import { availabilityRouter, schedulesRouter } from './modules/scheduling/routes.js';
import { errorHandler } from './shared/middleware/error-handler.js';
import { notFound } from './shared/middleware/not-found.js';
import { requestLogger } from './shared/middleware/request-logger.js';
import { csrfProtection } from './shared/security/csrf.js';
import { mailer as defaultMailer } from './shared/mail/mailer.js';

export function createApp({ sessionStore, mailer = defaultMailer } = {}) {
  const app = express();

  // Behind Render/Vercel the TLS terminates at the proxy, so Express must
  // trust X-Forwarded-Proto before it will set secure session cookies.
  app.set('trust proxy', 1);
  app.locals.mailer = mailer;
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(buildSessionMiddleware(sessionStore));
  app.use(csrfProtection);
  app.use(requestLogger);

  app.use('/api/v1/health', healthRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', usersRouter);
  app.use('/api/v1/audit-logs', auditRouter);
  app.use('/api/v1/clients', clientsRouter);
  app.use('/api/v1/aircraft', aircraftRouter);
  app.use('/api/v1/resources', resourcesRouter);
  app.use('/api/v1/reference', referenceRouter);
  app.use('/api/v1/reference', referenceAdminRouter);
  app.use('/api/v1/parts', partsRouter);
  app.use('/api/v1/inventory', inventoryRouter);
  app.use('/api/v1/work-orders', workOrdersRouter);
  app.use('/api/v1/tasks', tasksRouter);
  app.use('/api/v1/schedules', schedulesRouter);
  app.use('/api/v1/availability', availabilityRouter);
  app.use('/api/v1/invoices', invoicesRouter);
  app.use('/api/v1/payments', paymentsRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/reports', reportsRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
