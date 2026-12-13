import { Router } from 'express';

import { requireAuth } from '../../shared/middleware/require-auth.js';
import { requireRole } from '../../shared/middleware/require-role.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import {
  createInvoiceSchema,
  idParamsSchema,
  listInvoicesQuerySchema,
  recordPaymentSchema,
  suggestionsQuerySchema,
  updateInvoiceSchema,
} from './validation.js';

const financeAccess = requireRole('manager', 'inventory_finance', 'admin');

export const invoicesRouter = Router();
export const paymentsRouter = Router();

invoicesRouter.use(requireAuth, financeAccess);
invoicesRouter.get('/', validate({ query: listInvoicesQuerySchema }), controller.list);
invoicesRouter.post('/', validate({ body: createInvoiceSchema }), controller.create);
invoicesRouter.get(
  '/line-suggestions',
  validate({ query: suggestionsQuerySchema }),
  controller.suggestions,
);
invoicesRouter.get('/:id', validate({ params: idParamsSchema }), controller.detail);
invoicesRouter.get('/:id/pdf', validate({ params: idParamsSchema }), controller.pdf);
invoicesRouter.patch(
  '/:id',
  validate({ params: idParamsSchema, body: updateInvoiceSchema }),
  controller.update,
);
invoicesRouter.post(
  '/:id/issue',
  validate({ params: idParamsSchema }),
  controller.issue,
);
invoicesRouter.post(
  '/:id/payments',
  validate({ params: idParamsSchema, body: recordPaymentSchema }),
  controller.recordPayment,
);

paymentsRouter.use(requireAuth, financeAccess);
paymentsRouter.get('/', controller.payments);
