import MongoStore from 'connect-mongo';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';

import { createApp } from '../../src/app.js';
import { User } from '../../src/modules/administration/model.js';
import { hashPassword } from '../../src/shared/security/password.js';

export async function startTestApp() {
  const mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const uri = mongod.getUri();
  await mongoose.connect(uri, { dbName: 'aeris_test' });
  const store = MongoStore.create({
    mongoUrl: uri,
    dbName: 'aeris_test',
    collectionName: 'sessions',
  });
  const sentMails = [];
  const mailer = {
    enabled: true,
    async sendMail(message) {
      sentMails.push(message);
      return { messageId: `test-${sentMails.length}` };
    },
  };
  const app = createApp({ sessionStore: store, mailer });

  return {
    app,
    store,
    mongod,
    sentMails,
    async stop() {
      await store.close();
      await mongoose.disconnect();
      await mongod.stop();
    },
  };
}

export async function seedUser({
  name = 'AERIS Admin',
  email = 'admin@aeris.test',
  password = 'Correct-Horse-9',
  role = 'admin',
  status = 'active',
  technicianId = null,
} = {}) {
  return User.create({
    name,
    email,
    passwordHash: await hashPassword(password),
    role,
    status,
    technicianId,
  });
}

export async function csrf(agent) {
  const response = await agent.get('/api/v1/auth/csrf');
  return response.body.data.token;
}

export async function login(agent, { email = 'admin@aeris.test', password = 'Correct-Horse-9' } = {}) {
  const token = await csrf(agent);
  return agent
    .post('/api/v1/auth/login')
    .set('x-csrf-token', token)
    .send({ email, password });
}
