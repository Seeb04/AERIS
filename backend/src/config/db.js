import mongoose from 'mongoose';

import { env } from './env.js';

const STATE_NAMES = ['disconnected', 'connected', 'connecting', 'disconnecting'];

export function databaseState() {
  return STATE_NAMES[mongoose.connection.readyState] ?? 'unknown';
}

export async function connectDatabase(uri = env.MONGODB_URI) {
  if (!uri) {
    throw new Error('MONGODB_URI is not set; copy .env.example to .env and fill it in');
  }
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    dbName: env.MONGODB_DB_NAME,
    serverSelectionTimeoutMS: 8000,
  });
  return mongoose.connection;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}
