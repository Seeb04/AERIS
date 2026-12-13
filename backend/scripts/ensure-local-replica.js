import { MongoClient } from 'mongodb';

const uri = 'mongodb://127.0.0.1:27018/?directConnection=true';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 2000 });

try {
  await client.connect();
  const admin = client.db('admin').admin();
  const hello = await admin.command({ hello: 1 });

  if (!hello.setName) {
    const result = await admin.command({
      replSetInitiate: {
        _id: 'rs0',
        members: [{ _id: 0, host: '127.0.0.1:27018' }],
      },
    });
    if (!result.ok) {
      throw new Error(`replSetInitiate failed: ${JSON.stringify(result)}`);
    }
    console.log('[aeris] initiated replica set rs0');
  } else {
    console.log(`[aeris] replica set already configured: ${hello.setName}`);
  }

  for (let attempt = 0; attempt < 30; attempt += 1) {
    const state = await admin.command({ hello: 1 });
    if (state.isWritablePrimary) {
      console.log('[aeris] local MongoDB is primary on 127.0.0.1:27018');
      process.exit(0);
    }
    await wait(500);
  }
  throw new Error('replica set did not become primary in time');
} finally {
  await client.close().catch(() => {});
}
