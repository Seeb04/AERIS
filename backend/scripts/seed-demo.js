#!/usr/bin/env node
/**
 * Seed a deterministic demo dataset into a disposable MongoDB database.
 *
 * Usage:
 *   node scripts/seed-demo.js [options]
 *
 * Options:
 *   --reset                 Delete the collections owned by the demo seed first
 *   --scale=<number>        Multiply the base volumes (default 1, minimum 0.5)
 *   --allow-any-database    Permit a database name that does not contain "demo"
 *   -h, --help              Show this help
 *
 * Environment:
 *   MONGODB_URI             Required. Connection string, e.g.
 *                           mongodb://127.0.0.1:27017/aeris_demo?replicaSet=rs0
 *   MONGODB_DB_NAME         Fallback database name when the URI has no path
 *
 * Safety:
 *   The CLI refuses to run when NODE_ENV=production, and refuses a database
 *   name without "demo" unless --allow-any-database is supplied.
 */

import 'dotenv/config';

import mongoose from 'mongoose';

import {
  DEMO_PASSWORD,
  seedDemoData,
} from '../src/seed/demo-data.js';

const USAGE = `AERIS deterministic demo-data seeder

Usage:
  node scripts/seed-demo.js [options]

Options:
  --reset                 Delete the collections owned by the demo seed first
  --scale=<number>        Multiply the base volumes (default 1, minimum 0.5)
  --allow-any-database    Permit a database name that does not contain "demo"
  -h, --help              Show this help

Environment:
  MONGODB_URI             Required. Example:
                          mongodb://127.0.0.1:27017/aeris_demo?replicaSet=rs0
  MONGODB_DB_NAME         Fallback database name when the URI has no path

The seed is deterministic: the same MONGODB_URI and options produce the same
records, codes and dates. It refuses to run with NODE_ENV=production and
refuses databases whose name does not contain "demo" unless
--allow-any-database is passed.
`;

function parseArgs(argv) {
  const options = {
    reset: false,
    scale: 1,
    allowAnyDatabase: false,
    help: false,
  };

  for (const arg of argv) {
    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '--reset') {
      options.reset = true;
    } else if (arg === '--allow-any-database') {
      options.allowAnyDatabase = true;
    } else if (arg.startsWith('--scale=')) {
      const value = Number(arg.slice('--scale='.length));
      if (!Number.isFinite(value) || value < 0.5) {
        throw new Error('--scale must be a number greater than or equal to 0.5');
      }
      options.scale = value;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  return options;
}

function databaseNameFromUri(uri) {
  try {
    const parsed = new URL(uri);
    const path = parsed.pathname.replace(/^\/+/, '');
    return path ? decodeURIComponent(path.split('/')[0]) : null;
  } catch {
    return null;
  }
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    console.error('Run with --help for usage.');
    process.exitCode = 1;
    return;
  }

  if (options.help) {
    console.log(USAGE);
    return;
  }

  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed demo data with NODE_ENV=production.');
    process.exitCode = 1;
    return;
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is not set. Point it at a disposable demo database.');
    process.exitCode = 1;
    return;
  }
  if (!/^mongodb(\+srv)?:\/\//.test(uri)) {
    console.error('MONGODB_URI must start with mongodb:// or mongodb+srv://');
    process.exitCode = 1;
    return;
  }

  const database =
    databaseNameFromUri(uri) ?? process.env.MONGODB_DB_NAME ?? null;
  if (!database) {
    console.error(
      'Could not determine the database name from MONGODB_URI; set MONGODB_DB_NAME as well.',
    );
    process.exitCode = 1;
    return;
  }

  if (!options.allowAnyDatabase && !/demo/i.test(database)) {
    console.error(
      `Refusing to seed database "${database}": its name does not contain "demo".`,
    );
    console.error('Pass --allow-any-database if this is intentional.');
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(uri, {
    dbName: database,
    serverSelectionTimeoutMS: 8000,
  });

  try {
    const result = await seedDemoData({
      reset: options.reset,
      allowAnyDatabase: options.allowAnyDatabase,
      scale: options.scale,
    });

    console.log(
      `[seed:demo] ${result.skipped ? 'dataset already present' : 'dataset written'} in database "${result.database}" (scale ${result.scale}).`,
    );
    if (result.skipped) {
      console.log('[seed:demo] pass --reset to rebuild the demo collections.');
    }
    console.log('[seed:demo] counts:');
    for (const [name, count] of Object.entries(result.counts)) {
      console.log(`  ${name.padEnd(20)} ${count}`);
    }
    if (!result.skipped) {
      console.log(`[seed:demo] staff login: admin1@demo.aeris.test / ${DEMO_PASSWORD}`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(async (error) => {
  console.error(`[seed:demo] failed: ${error.message}`);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore disconnect failure
  }
  process.exitCode = 1;
});
