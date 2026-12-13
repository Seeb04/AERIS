import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { User } from '../modules/administration/model.js';
import { hashPassword } from '../shared/security/password.js';

const name = process.env.ADMIN_NAME ?? 'AERIS Administrator';
const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;

if (!email || !password) {
  console.error('ADMIN_EMAIL and ADMIN_PASSWORD must be set to create the first administrator');
  process.exit(1);
}
if (password.length < 10) {
  console.error('ADMIN_PASSWORD must be at least 10 characters');
  process.exit(1);
}

await connectDatabase();
try {
  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    console.log(`Administrator already exists: ${existing.email}`);
  } else {
    const user = await User.create({
      name,
      email,
      passwordHash: await hashPassword(password),
      role: 'admin',
      status: 'active',
    });
    console.log(`Created administrator: ${user.email}`);
  }
} finally {
  await disconnectDatabase();
}
