import { Router } from 'express';

import { databaseState } from '../../config/db.js';

export const healthRouter = Router();

healthRouter.get('/', (request, response) => {
  response.json({
    data: {
      status: 'ok',
      service: 'aeris-backend',
      database: databaseState(),
      uptimeSeconds: Math.round(process.uptime()),
    },
  });
});
