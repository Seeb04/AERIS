/**
 * Development-only server with a disposable in-memory MongoDB.
 *
 * This exists so the API and the frontend can be exercised without an Atlas
 * connection. Normal development and the demonstration use MONGODB_URI from
 * .env through `npm run dev`.
 */

import MongoStore from 'connect-mongo';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';

import { createApp } from '../src/app.js';
import { User, ActivityCategory } from '../src/modules/administration/model.js';
import { Aircraft, Client } from '../src/modules/clients-aircraft/model.js';
import { Invoice, Payment } from '../src/modules/finance/model.js';
import { Part } from '../src/modules/inventory/model.js';
import { Task, WorkOrder } from '../src/modules/maintenance/model.js';
import { Resource } from '../src/modules/resources/model.js';
import { Schedule } from '../src/modules/scheduling/model.js';
import { hashPassword } from '../src/shared/security/password.js';

const PORT = Number(process.env.PORT ?? 4000);
const EMAIL = 'admin@aeris.example';
const PASSWORD = 'ChangeMe-12345';

const ALL_DAYS = Array.from({ length: 7 }, (_, day) => ({
  dayOfWeek: day,
  startMinute: 8 * 60,
  endMinute: 18 * 60,
}));

// Wall-clock PKT (UTC+05:00) time `dayOffset` days from today.
function pktDate(dayOffset, hour, minute = 0) {
  const nowPkt = new Date(Date.now() + 5 * 60 * 60 * 1000);
  return new Date(
    Date.UTC(
      nowPkt.getUTCFullYear(),
      nowPkt.getUTCMonth(),
      nowPkt.getUTCDate() + dayOffset,
      hour - 5,
      minute,
    ),
  );
}

const mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
const uri = mongod.getUri();
await mongoose.connect(uri, { dbName: 'aeris_demo' });

await User.create({
  name: 'AERIS Administrator',
  email: EMAIL,
  passwordHash: await hashPassword(PASSWORD),
  role: 'admin',
  status: 'active',
});

await User.create({
  name: 'Sana Malik',
  email: 'finance@aeris.example',
  passwordHash: await hashPassword(PASSWORD),
  role: 'inventory_finance',
  status: 'active',
});

await User.create({
  name: 'AERIS Demo Viewer',
  email: 'aeris.demo@aeris.test',
  passwordHash: await hashPassword('aeris.demo.test'),
  role: 'viewer',
  status: 'active',
});

const northstar = await Client.create({
  type: 'organization',
  displayName: 'Northstar Aviation',
  organizationName: 'Northstar Aviation Ltd',
  contactName: 'Operations Desk',
  email: 'ops@northstar.example',
  phone: '+92 300 1112233',
});

await Client.create({
  type: 'individual',
  displayName: 'Hamza Iqbal',
  contactName: 'Hamza Iqbal',
  email: 'hamza.iqbal@example.com',
});

const aircraft = await Aircraft.create({
  registration: 'PK-ABC',
  manufacturer: 'ATR',
  model: 'ATR 72-600',
  serialNumber: 'ATR-72-1042',
  clientId: northstar.id,
  modelTags: ['ATR 72'],
});

const resources = await Resource.create([
  {
    type: 'technician',
    code: 'TEC-01',
    name: 'Ayesha Khan',
    qualifications: ['Electrical', 'General'],
    workingHours: ALL_DAYS,
  },
  {
    type: 'technician',
    code: 'TEC-02',
    name: 'Bilal Ahmed',
    qualifications: ['General', 'Structures'],
    workingHours: ALL_DAYS,
  },
  { type: 'bay', code: 'BAY-01', name: 'Bay 1', location: 'Hangar A', workingHours: ALL_DAYS },
  { type: 'bay', code: 'BAY-02', name: 'Bay 2', location: 'Hangar A', workingHours: ALL_DAYS },
]);

await ActivityCategory.create([
  { name: 'Inspection', qualification: 'General' },
  { name: 'Electrical inspection', qualification: 'Electrical' },
]);

const parts = await Part.create([
  {
    sku: 'P-205',
    name: 'Seal Kit B',
    storageLocation: 'Shelf B-01',
    onHandQty: 5,
    reorderThreshold: 5,
    purchaseCostMinor: 850000,
    defaultBillingPriceMinor: 977500,
  },
  {
    sku: 'P-118',
    name: 'Hydraulic Filter',
    storageLocation: 'Shelf A-03',
    onHandQty: 10,
    reservedQty: 2,
    reorderThreshold: 3,
    purchaseCostMinor: 450000,
    defaultBillingPriceMinor: 517500,
  },
]);

const workOrder = await WorkOrder.create({
  code: 'WO-1001',
  clientId: northstar.id,
  aircraftId: aircraft.id,
  title: 'Routine inspection package',
  description: 'Four-task inspection package for the fictional demonstration dataset.',
  status: 'open',
  priority: 'high',
});

const completedWorkOrder = await WorkOrder.create({
  code: 'WO-1002',
  clientId: northstar.id,
  aircraftId: aircraft.id,
  title: 'Avionics upgrade',
  description: 'Completed job ready for invoicing in the finance demonstration.',
  status: 'completed',
  priority: 'normal',
  completedAt: new Date('2026-12-10T12:00:00Z'),
});

const demoInvoice = await Invoice.create({
  invoiceNumber: 'INV-1001',
  clientId: northstar.id,
  workOrderId: completedWorkOrder.id,
  status: 'issued',
  currency: 'PKR',
  issueDate: new Date('2026-12-10T13:00:00Z'),
  dueDate: new Date('2026-12-24T13:00:00Z'),
  lines: [
    {
      lineType: 'labor',
      description: 'Avionics upgrade labor',
      quantity: 6,
      unitRateMinor: 450000,
      lineTotalMinor: 2700000,
    },
    {
      lineType: 'parts',
      description: 'Seal Kit B',
      quantity: 2,
      unitRateMinor: 1200000,
      lineTotalMinor: 2400000,
    },
  ],
  subtotalMinor: 5100000,
  totalMinor: 5100000,
  issuedAt: new Date('2026-12-10T13:00:00Z'),
});

await Payment.create({
  invoiceId: demoInvoice.id,
  amountMinor: 2000000,
  method: 'bank_transfer',
  reference: 'TRX-2026-001',
});

const assessment = await Task.create({
  code: 'T-01',
  workOrderId: workOrder.id,
  title: 'Initial assessment',
  durationMinutes: 60,
  status: 'completed',
  progressPercent: 100,
  startedAt: new Date('2026-12-14T08:00:00Z'),
  completedAt: new Date('2026-12-14T09:00:00Z'),
  qualificationRequirements: [{ qualification: 'General', count: 1 }],
});

await Task.create({
  code: 'T-02',
  workOrderId: workOrder.id,
  title: 'Electrical inspection',
  durationMinutes: 120,
  status: 'pending',
  bayRequired: true,
  prerequisites: [assessment.id],
  qualificationRequirements: [
    { qualification: 'Electrical', count: 1 },
    { qualification: 'General', count: 1 },
  ],
  parts: [{ partId: parts[0].id, requiredQty: 3 }],
});

const finalReview = await Task.create({
  code: 'T-03',
  workOrderId: workOrder.id,
  title: 'Final review',
  durationMinutes: 60,
  status: 'scheduled',
  prerequisites: [],
  qualificationRequirements: [{ qualification: 'General', count: 1 }],
});

const electricalFollowUp = await Task.create({
  code: 'T-04',
  workOrderId: workOrder.id,
  title: 'Electrical follow-up',
  durationMinutes: 120,
  status: 'pending',
  bayRequired: true,
  windowStart: pktDate(1, 9),
  windowEnd: pktDate(1, 11),
  prerequisites: [],
  qualificationRequirements: [{ qualification: 'Electrical', count: 1 }],
});

const ayesha = resources.find((resource) => resource.code === 'TEC-01');
await Schedule.create({
  kind: 'initial',
  status: 'approved',
  assignments: [
    {
      taskId: finalReview.id,
      startAt: pktDate(1, 8),
      endAt: pktDate(1, 9),
      technicianIds: [ayesha.id],
      bayId: null,
      status: 'approved',
    },
  ],
});

await Schedule.create({
  kind: 'initial',
  status: 'proposed',
  assignments: [],
  unscheduled: [
    {
      taskId: electricalFollowUp.id,
      reason: 'No feasible slot inside the requested window',
      conflicts: [
        'Electrical: 0 of 1 available · booked by WO-1002',
        'No maintenance bay available · booked by WO-1002',
      ],
    },
  ],
});

await User.create({
  name: 'Ayesha Khan',
  email: 'tech@aeris.example',
  passwordHash: await hashPassword(PASSWORD),
  role: 'technician',
  status: 'active',
  technicianId: ayesha.id,
});

const sessionStore = MongoStore.create({
  mongoUrl: uri,
  dbName: 'aeris_demo',
  collectionName: 'sessions',
});

const demoMailer = {
  enabled: false,
  async sendMail(message) {
    console.log(`[demo-mail] "${message.subject}" to ${message.to}`);
    return { skipped: true };
  },
};

const app = createApp({ sessionStore, mailer: demoMailer });
const server = app.listen(PORT, () => {
  console.log(`[aeris] in-memory demo API on http://localhost:${PORT}/api/v1`);
  console.log(`[aeris] admin login: ${EMAIL} / ${PASSWORD}`);
  console.log('[aeris] technician login: tech@aeris.example / ChangeMe-12345');
  console.log('[aeris] finance login: finance@aeris.example / ChangeMe-12345');
});

const shutdown = async () => {
  server.close(async () => {
    await sessionStore.close();
    await mongoose.disconnect();
    await mongod.stop();
    process.exit(0);
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
