import MongoStore from 'connect-mongo';

import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { env } from './config/env.js';

async function start() {
  try {
    await connectDatabase();
    console.log(`[aeris] database connected: ${env.MONGODB_DB_NAME}`);
  } catch (error) {
    console.error(`[aeris] database connection failed: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  const sessionStore = MongoStore.create({
    mongoUrl: env.MONGODB_URI,
    dbName: env.MONGODB_DB_NAME,
    collectionName: 'sessions',
    ttl: 8 * 60 * 60,
    autoRemove: 'native',
  });

  const app = createApp({ sessionStore });
  const server = app.listen(env.PORT, () => {
    console.log(`[aeris] API listening on http://localhost:${env.PORT}/api/v1`);
  });

  const shutdown = async (signal) => {
    console.log(`[aeris] ${signal} received, shutting down`);
    server.close(async () => {
      await sessionStore.close();
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start();
