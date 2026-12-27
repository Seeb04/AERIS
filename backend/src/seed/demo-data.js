/**
 * Deterministic, full-scale demo data for AERIS.
 *
 * The generator writes straight through the Mongoose models so that a seeded
 * database exercises every module with cross-referenced documents:
 * staff, clients, aircraft, technicians/bays, parts and movement history,
 * work orders and tasks, schedules, invoices and payments, audit entries and
 * sequence counters.
 *
 * Determinism:
 *   - all "random" values come from mulberry32 seeded with DEMO_SEED;
 *   - the reference clock is fixed (DEMO_REFERENCE_NOW), so repeated runs
 *     produce the same dates, codes and quantities;
 *   - object ids are derived from the same PRNG, so references are stable too
 *     (the one exception is the argon2 password hash, which is salted).
 *
 * Safety:
 *   - refuses to run with NODE_ENV=production;
 *   - refuses a database whose name does not contain "demo" unless
 *     allowAnyDatabase is set;
 *   - reset:true deletes only the collections owned by this seed before
 *     inserting. Without reset, an already seeded database is left untouched
 *     and reported as skipped.
 */

import mongoose from 'mongoose';

import { AuditLog, User } from '../modules/administration/model.js';
import { Aircraft, Client } from '../modules/clients-aircraft/model.js';
import { Invoice, Payment } from '../modules/finance/model.js';
import { InventoryMovement } from '../modules/inventory/movement-model.js';
import { Part } from '../modules/inventory/model.js';
import { Counter, Task, WorkOrder } from '../modules/maintenance/model.js';
import { Resource } from '../modules/resources/model.js';
import { Schedule } from '../modules/scheduling/model.js';
import { hashPassword } from '../shared/security/password.js';
import { resourceAvailable } from '../shared/time/availability.js';

export const DEMO_SEED = 20261212;
export const DEMO_PASSWORD = 'AerisDemo-2026!';
export const DEMO_VIEWER_EMAIL = 'aeris.demo@aeris.test';
export const DEMO_VIEWER_PASSWORD = 'aeris.demo.test';
export const DEMO_REFERENCE_NOW = new Date('2026-12-12T10:00:00+05:00');
export const DEMO_MARKER_EMAIL = 'admin1@demo.aeris.test';

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTES_PER_DAY = 24 * 60;

export const DEMO_QUALIFICATIONS = [
  'Electrical',
  'General',
  'Avionics',
  'Structures',
  'Interiors',
];

const WORKING_HOURS = Array.from({ length: 6 }, (_, dayOfWeek) => ({
  dayOfWeek,
  startMinute: 8 * 60,
  endMinute: 18 * 60,
}));

/** Local (Asia/Karachi, UTC+5) date helper. minute is a minute of the day. */
function pkt(date, minute = 0) {
  const hours = String(Math.floor(minute / 60)).padStart(2, '0');
  const minutes = String(minute % 60).padStart(2, '0');
  return new Date(`${date}T${hours}:${minutes}:00.000+05:00`);
}

function addDays(date, days) {
  return new Date(date.getTime() + days * DAY_MS);
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

function pad(value, width) {
  return String(value).padStart(width, '0');
}

/** Start of the local (PKT) day containing `date`, as a real UTC instant. */
function localDayStart(date) {
  const shifted = new Date(date.getTime() + PKT_OFFSET_MS);
  return new Date(
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ) - PKT_OFFSET_MS,
  );
}

/**
 * Mulberry32: small, fast, deterministic PRNG.
 * Exported so tests can verify the sequence is stable.
 */
export function createPrng(seed = DEMO_SEED) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AIRCRAFT_MODELS = [
  { manufacturer: 'ATR', model: 'ATR 72-600', tag: 'ATR-72' },
  { manufacturer: 'Airbus', model: 'A320neo', tag: 'A320' },
  { manufacturer: 'Boeing', model: '737-800', tag: 'B737' },
  { manufacturer: 'Cessna', model: '208B Grand Caravan', tag: 'C208' },
  { manufacturer: 'ATR', model: 'ATR 42-500', tag: 'ATR-42' },
];

const ORGANIZATIONS = [
  'Northstar Aviation',
  'Indus Air Charter',
  'Karachi Aero Club',
  'Skyline Cargo',
  'Falcon Executive Jets',
  'Ravi Aviation Services',
  'Margalla Flight School',
  'Sea Breeze Airlines',
  'Khyber Air Ambulance',
  'Sindh Survey Wing',
  'Himalaya Leasing',
  'Thar Regional Airways',
];

const INDIVIDUALS = [
  'Hamza Iqbal',
  'Ayesha Malik',
  'Daniyal Sheikh',
  'Mahnoor Ali',
  'Bilal Yousaf',
  'Nimra Shah',
];

const STAFF_NAMES = [
  'Ayesha Siddiqui',
  'Bilal Ahmed',
  'Hassan Raza',
  'Fatima Noor',
  'Usman Tariq',
  'Zara Malik',
  'Omar Farooq',
  'Sana Qureshi',
  'Kamran Aziz',
  'Mehwish Anwar',
  'Talha Javed',
  'Rabia Hussain',
];

const TECHNICIAN_NAMES = [
  'Arslan Mehmood',
  'Nadia Kamal',
  'Imran Bashir',
  'Sadia Rehman',
  'Fahad Mirza',
  'Hira Aslam',
  'Shahid Latif',
  'Mariam Zafar',
  'Adnan Qazi',
  'Komal Nadeem',
  'Waqar Younis',
  'Sumbal Hameed',
];

// Every technician carries 2-3 qualifications; the first five rows guarantee
// that all five qualification types are represented even at scale 0.5.
const TECHNICIAN_QUALIFICATIONS = [
  ['Electrical', 'General'],
  ['General', 'Structures'],
  ['Avionics', 'Electrical'],
  ['Interiors', 'General'],
  ['Structures', 'Interiors'],
  ['Electrical', 'Avionics'],
  ['General', 'Interiors'],
  ['Structures', 'Electrical'],
  ['Avionics', 'General'],
  ['Interiors', 'Avionics'],
  ['Electrical', 'Structures', 'General'],
  ['Avionics', 'Interiors', 'General'],
];

const PART_NAMES = [
  'Hydraulic Filter',
  'Brake Assembly',
  'Seal Kit',
  'Avionics Relay',
  'Landing Gear Actuator',
  'Fuel Nozzle',
  'Cabin Window Panel',
  'Engine Oil Filter',
  'Static Inverter',
  'Wheel Bearing',
  'Pitot Tube Heater',
  'Interior Seat Rail',
  'Engine Bypass Duct',
  'Flight Control Cable',
  'Oxygen Cylinder',
  'Anti-Ice Valve',
  'Main Battery',
  'Navigation Light',
  'Cargo Door Seal',
  'Propeller Blade',
];

const WORK_ORDER_TITLES = [
  'A-check inspection package',
  'Landing gear overhaul',
  'Avionics upgrade',
  'Hydraulic leak rectification',
  'Cabin interior refurbishment',
  'Annual airworthiness inspection',
  'Engine hot section inspection',
  'Fuel system calibration',
  'Structural repair assessment',
  'Cabin connectivity retrofit',
  'Brake and wheel service',
  'Pressurization system check',
];

const TASK_TITLES = [
  'Preliminary inspection',
  'Hydraulic system service',
  'Electrical continuity check',
  'Avionics software verification',
  'Structural fastener inspection',
  'Cabin interior refit',
  'Landing gear lubrication',
  'Engine oil and filter change',
  'Fuel system leak check',
  'Flight control rigging',
  'Brake wear measurement',
  'Corrosion treatment',
  'Post-maintenance functional test',
  'Documentation and release review',
];

const STATUS_BASE_COUNTS = {
  draft: 3,
  open: 4,
  scheduled: 5,
  in_progress: 4,
  completed: 5,
  cancelled: 3,
};

const WO_TASK_COUNT = {
  draft: 3,
  open: 4,
  scheduled: 4,
  in_progress: 4,
  completed: 4,
  cancelled: 3,
};

const DURATION_CHOICES = [30, 45, 60, 90, 120, 150, 180, 240];

const SCHEDULE_CATEGORIES = {
  completed: {
    earliest: pkt('2026-12-01', 8 * 60),
    latest: pkt('2026-12-05', 18 * 60),
    approvedAt: pkt('2026-11-29', 9 * 60),
  },
  scheduled: {
    earliest: pkt('2026-12-14', 8 * 60),
    latest: pkt('2026-12-19', 18 * 60),
    approvedAt: pkt('2026-12-12', 8 * 60 + 30),
  },
  in_progress: {
    earliest: pkt('2026-12-07', 8 * 60),
    latest: pkt('2026-12-11', 18 * 60),
    approvedAt: pkt('2026-12-05', 9 * 60),
    activeStart: pkt('2026-12-12', 8 * 60),
    activeLatestStart: pkt('2026-12-12', 9 * 60 + 30),
    activeEnd: pkt('2026-12-12', 18 * 60),
  },
  proposed: {
    earliest: pkt('2026-12-21', 8 * 60),
    latest: pkt('2026-12-24', 18 * 60),
  },
};

function scaleCount(base, scale) {
  return Math.max(1, Math.round(base * scale));
}

/** Deterministic proportional allocation (largest remainder, stable order). */
function distributeCounts(total, weights) {
  const entries = Object.entries(weights);
  const weightTotal = entries.reduce((sum, [, weight]) => sum + weight, 0);
  const result = {};
  const remainders = [];

  for (const [key, weight] of entries) {
    const exact = (total * weight) / weightTotal;
    result[key] = Math.floor(exact);
    remainders.push({ key, remainder: exact - Math.floor(exact) });
  }

  let assigned = entries.reduce((sum, [key]) => sum + result[key], 0);
  remainders.sort((a, b) => b.remainder - a.remainder);
  let index = 0;
  while (assigned < total) {
    result[remainders[index % remainders.length].key] += 1;
    assigned += 1;
    index += 1;
  }

  // Every status that matters for the demo needs at least one work order.
  for (const key of ['completed', 'in_progress', 'scheduled']) {
    if (result[key] < 1) {
      const donor = Object.keys(result).find((candidate) => result[candidate] > 1);
      if (donor) {
        result[donor] -= 1;
        result[key] += 1;
      }
    }
  }
  return result;
}

function chunk(list, size) {
  const chunks = [];
  for (let index = 0; index < list.length; index += size) {
    chunks.push(list.slice(index, index + size));
  }
  return chunks;
}

function requireConnectedDatabase() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error('seedDemoData requires an active Mongoose connection');
  }
  return mongoose.connection.db.databaseName;
}

function ownedCollections() {
  return [
    User,
    Client,
    Aircraft,
    Resource,
    Part,
    InventoryMovement,
    WorkOrder,
    Task,
    Schedule,
    Invoice,
    Payment,
    AuditLog,
    Counter,
  ];
}

async function clearOwnedCollections() {
  for (const Model of ownedCollections()) {
    await Model.deleteMany({});
  }
}

async function collectCounts() {
  const [
    users,
    clients,
    aircraft,
    technicians,
    bays,
    parts,
    inventoryMovements,
    workOrders,
    tasks,
    schedules,
    invoices,
    payments,
    auditLogs,
    counters,
  ] = await Promise.all([
    User.countDocuments({}),
    Client.countDocuments({}),
    Aircraft.countDocuments({}),
    Resource.countDocuments({ type: 'technician' }),
    Resource.countDocuments({ type: 'bay' }),
    Part.countDocuments({}),
    InventoryMovement.countDocuments({}),
    WorkOrder.countDocuments({}),
    Task.countDocuments({}),
    Schedule.countDocuments({}),
    Invoice.countDocuments({}),
    Payment.countDocuments({}),
    AuditLog.countDocuments({}),
    Counter.countDocuments({}),
  ]);

  return {
    users,
    clients,
    aircraft,
    technicians,
    bays,
    parts,
    inventoryMovements,
    workOrders,
    tasks,
    schedules,
    invoices,
    payments,
    auditLogs,
    counters,
  };
}

function buildIdFactory(rng) {
  const prefix = Array.from({ length: 8 }, () =>
    Math.floor(rng() * 256)
      .toString(16)
      .padStart(2, '0'),
  ).join('');
  let counter = 0;
  return function nextId() {
    return new mongoose.Types.ObjectId(`${prefix}${pad(counter++, 8)}`);
  };
}

function chooseTaskParts({ rng, aircraft, parts }) {
  const matching = parts.filter((part) => part.modelTags.includes(aircraft.modelTags[0]));
  const pool = matching.length > 0 ? matching : parts;
  const draw = rng();
  const count = draw < 0.25 ? 0 : draw < 0.75 ? 1 : 2;
  const requirements = [];
  const used = new Set();

  while (requirements.length < count) {
    const part = pool[Math.floor(rng() * pool.length)];
    if (used.has(String(part._id))) {
      continue;
    }
    used.add(String(part._id));
    requirements.push({
      partId: part._id,
      requiredQty: 1 + Math.floor(rng() * 4),
      reservedQty: 0,
      issuedQty: 0,
    });
  }
  return requirements;
}

/**
 * Generate all demo documents in memory, then insert them in dependency order.
 * Everything here is synchronous after the single password hash so the PRNG
 * sequence is stable.
 */
async function buildDemoData({ scale, database }) {
  const rng = createPrng(DEMO_SEED);
  const nextId = buildIdFactory(rng);
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const chance = (probability) => rng() < probability;

  const passwordHash = await hashPassword(DEMO_PASSWORD);

  // -------------------------------------------------------------------------
  // Staff
  // -------------------------------------------------------------------------
  const staffCount = scaleCount(8, scale);
  const staffRoleCounts = distributeCounts(staffCount, {
    manager: 2,
    technician: 3,
    inventory_finance: 2,
    admin: 1,
  });
  const rolePrefix = {
    manager: 'manager',
    technician: 'technician',
    inventory_finance: 'finance',
    admin: 'admin',
  };
  const users = [];
  let nameIndex = 0;
  for (const role of ['manager', 'technician', 'inventory_finance', 'admin']) {
    for (let number = 1; number <= staffRoleCounts[role]; number += 1) {
      const createdAt = new Date(pkt('2026-10-01', 9 * 60).getTime() + nameIndex * 60_000);
      users.push({
        _id: nextId(),
        name: STAFF_NAMES[nameIndex % STAFF_NAMES.length],
        email: `${rolePrefix[role]}${number}@demo.aeris.test`,
        passwordHash,
        role,
        status: 'active',
        lastLoginAt: pkt('2026-12-11', 16 * 60),
        passwordChangedAt: new Date(createdAt),
        createdAt: new Date(createdAt),
        updatedAt: new Date(createdAt),
      });
      nameIndex += 1;
    }
  }
  const viewerCreatedAt = new Date(pkt('2026-10-01', 9 * 60).getTime() + nameIndex * 60_000);
  users.push({
    _id: nextId(),
    name: 'AERIS Viewer',
    email: DEMO_VIEWER_EMAIL,
    passwordHash: await hashPassword(DEMO_VIEWER_PASSWORD),
    role: 'viewer',
    status: 'active',
    lastLoginAt: null,
    passwordChangedAt: viewerCreatedAt,
    createdAt: viewerCreatedAt,
    updatedAt: viewerCreatedAt,
  });
  const manager = users.find((user) => user.role === 'manager');
  const financeActor = users.find((user) => user.role === 'inventory_finance');
  const admin = users.find((user) => user.role === 'admin');

  // -------------------------------------------------------------------------
  // Clients and aircraft
  // -------------------------------------------------------------------------
  const clientCount = scaleCount(12, scale);
  const organizationCount = Math.max(1, Math.round(clientCount * (8 / 12)));
  const clients = [];
  for (let index = 0; index < clientCount; index += 1) {
    const organization = index < organizationCount;
    const displayName = organization
      ? ORGANIZATIONS[index % ORGANIZATIONS.length]
      : INDIVIDUALS[index % INDIVIDUALS.length];
    const createdAt = new Date(pkt('2026-10-05', 9 * 60).getTime() + index * 3_600_000);
    clients.push({
      _id: nextId(),
      type: organization ? 'organization' : 'individual',
      displayName,
      organizationName: organization ? `${displayName} Ltd` : null,
      contactName: organization ? 'Operations Desk' : displayName,
      email: `${organization ? 'ops' : 'owner'}${index + 1}@client.demo`,
      phone: `+92 300 ${pad(1000000 + index * 137, 7)}`,
      billingAddress: `${index + 1} Airport Road, Karachi`,
      notes: null,
      isArchived: false,
      createdAt: new Date(createdAt),
      updatedAt: new Date(createdAt),
    });
  }

  const aircraftCount = scaleCount(20, scale);
  const aircraft = [];
  for (let index = 0; index < aircraftCount; index += 1) {
    const spec = AIRCRAFT_MODELS[index % AIRCRAFT_MODELS.length];
    const client = clients[index % clients.length];
    const createdAt = new Date(pkt('2026-10-15', 10 * 60).getTime() + index * 1_800_000);
    aircraft.push({
      _id: nextId(),
      registration: `AP-D${pad(index + 1, 2)}`,
      manufacturer: spec.manufacturer,
      model: spec.model,
      serialNumber: `SN-${spec.tag}-${pad(index + 1, 3)}`,
      clientId: client._id,
      modelTags: [spec.tag],
      notes: null,
      isArchived: false,
      createdAt: new Date(createdAt),
      updatedAt: new Date(createdAt),
    });
  }

  // -------------------------------------------------------------------------
  // Technicians and bays
  // -------------------------------------------------------------------------
  const technicians = [];
  const technicianCount = scaleCount(10, scale);
  for (let index = 0; index < technicianCount; index += 1) {
    const createdAt = new Date(pkt('2026-10-12', 8 * 60).getTime() + index * 900_000);
    technicians.push({
      _id: nextId(),
      type: 'technician',
      code: `TEC-${pad(index + 1, 2)}`,
      name: TECHNICIAN_NAMES[index % TECHNICIAN_NAMES.length],
      qualifications: TECHNICIAN_QUALIFICATIONS[index % TECHNICIAN_QUALIFICATIONS.length],
      workingHours: WORKING_HOURS.map((window) => ({ ...window })),
      unavailability: [],
      location: null,
      capacity: null,
      isActive: true,
      createdAt: new Date(createdAt),
      updatedAt: new Date(createdAt),
    });
  }
  // Representative unavailable windows. The scheduler must route around them.
  if (technicians[0]) {
    technicians[0].unavailability = [
      {
        startAt: pkt('2026-12-15', 10 * 60),
        endAt: pkt('2026-12-15', 12 * 60),
      },
    ];
  }
  if (technicians[3]) {
    technicians[3].unavailability = [
      {
        startAt: pkt('2026-12-16', 8 * 60),
        endAt: pkt('2026-12-16', 10 * 60),
      },
    ];
  }
  if (technicians[6]) {
    technicians[6].unavailability = [
      {
        startAt: pkt('2026-12-12', 8 * 60),
        endAt: pkt('2026-12-12', 10 * 60),
      },
    ];
  }

  const bayCount = scaleCount(4, scale);
  const bays = [];
  for (let index = 0; index < bayCount; index += 1) {
    const createdAt = new Date(pkt('2026-10-12', 11 * 60).getTime() + index * 600_000);
    bays.push({
      _id: nextId(),
      type: 'bay',
      code: `BAY-${pad(index + 1, 2)}`,
      name: `Maintenance Bay ${index + 1}`,
      qualifications: [],
      workingHours: WORKING_HOURS.map((window) => ({ ...window })),
      unavailability: [],
      location: index < 2 ? 'Hangar A' : 'Hangar B',
      capacity: 1,
      isActive: true,
      createdAt: new Date(createdAt),
      updatedAt: new Date(createdAt),
    });
  }
  if (bays[3]) {
    bays[3].unavailability = [
      {
        startAt: pkt('2026-12-15', 8 * 60),
        endAt: pkt('2026-12-15', 12 * 60),
      },
    ];
  }

  // -------------------------------------------------------------------------
  // Parts (stock totals are replaced by the generated movement history later)
  // -------------------------------------------------------------------------
  const partCount = scaleCount(40, scale);
  const parts = [];
  for (let index = 0; index < partCount; index += 1) {
    const spec = AIRCRAFT_MODELS[index % AIRCRAFT_MODELS.length];
    const purchaseCostMinor = 25_000 + Math.floor(rng() * 925_000);
    const createdAt = new Date(pkt('2026-11-01', 8 * 60).getTime() + index * 300_000);
    parts.push({
      _id: nextId(),
      sku: `AER-P${pad(index + 1, 4)}`,
      name: `${PART_NAMES[index % PART_NAMES.length]} [${spec.tag}]`,
      description: `Rotable/consumable supporting ${spec.model}`,
      unit: index % 5 === 0 ? 'kit' : 'unit',
      storageLocation: `Shelf ${String.fromCharCode(65 + (index % 6))}-${pad((index % 12) + 1, 2)}`,
      onHandQty: 0,
      reservedQty: 0,
      reorderThreshold: 2 + (index % 11),
      purchaseCostMinor,
      defaultBillingPriceMinor: Math.round(purchaseCostMinor * 1.15),
      currency: 'PKR',
      modelTags: [spec.tag],
      isBillable: true,
      isArchived: false,
      createdAt: new Date(createdAt),
      updatedAt: new Date(createdAt),
    });
  }

  // -------------------------------------------------------------------------
  // Work orders and tasks
  // -------------------------------------------------------------------------
  const workOrderStatusCounts = distributeCounts(
    scaleCount(24, scale),
    STATUS_BASE_COUNTS,
  );
  const statusQueue = [];
  for (const status of Object.keys(STATUS_BASE_COUNTS)) {
    for (let index = 0; index < workOrderStatusCounts[status]; index += 1) {
      statusQueue.push(status);
    }
  }

  const workOrderCreatedAt = {
    draft: pkt('2026-12-08', 10 * 60),
    open: pkt('2026-12-06', 10 * 60),
    scheduled: pkt('2026-12-04', 10 * 60),
    in_progress: pkt('2026-12-01', 10 * 60),
    completed: pkt('2026-11-18', 10 * 60),
    cancelled: pkt('2026-12-02', 10 * 60),
  };
  const requestedWindow = {
    draft: { start: pkt('2026-12-21', 8 * 60), end: pkt('2026-12-28', 18 * 60) },
    open: { start: pkt('2026-12-21', 8 * 60), end: pkt('2026-12-30', 18 * 60) },
    scheduled: { start: pkt('2026-12-14', 8 * 60), end: pkt('2026-12-19', 18 * 60) },
    in_progress: { start: pkt('2026-12-07', 8 * 60), end: pkt('2026-12-15', 18 * 60) },
    completed: { start: pkt('2026-12-01', 8 * 60), end: pkt('2026-12-05', 18 * 60) },
    cancelled: { start: pkt('2026-12-15', 8 * 60), end: pkt('2026-12-20', 18 * 60) },
  };

  const workOrders = [];
  const tasks = [];
  const tasksByWorkOrder = new Map();

  statusQueue.forEach((status, index) => {
    const aircraftDoc = aircraft[index % aircraft.length];
    const createdAt = new Date(
      workOrderCreatedAt[status].getTime() + index * 11 * 60_000,
    );
    const workOrder = {
      _id: nextId(),
      code: `WO-${pad(index + 1, 4)}`,
      clientId: aircraftDoc.clientId,
      aircraftId: aircraftDoc._id,
      title: WORK_ORDER_TITLES[index % WORK_ORDER_TITLES.length],
      description: `${WORK_ORDER_TITLES[index % WORK_ORDER_TITLES.length]} for ${aircraftDoc.registration}`,
      status,
      priority: pick(['low', 'normal', 'normal', 'high', 'urgent']),
      requestedStart: requestedWindow[status].start,
      requestedEnd: requestedWindow[status].end,
      completedAt: null,
      cancelledAt: status === 'cancelled' ? pkt('2026-12-03', 15 * 60) : null,
      createdAt,
      updatedAt: createdAt,
    };
    workOrders.push(workOrder);

    const count = WO_TASK_COUNT[status];
    const workOrderTasks = [];
    for (let taskIndex = 0; taskIndex < count; taskIndex += 1) {
      const isActiveTask =
        status === 'in_progress' && taskIndex === count - 1;
      let taskStatus = 'pending';
      if (status === 'scheduled') {
        taskStatus = 'scheduled';
      } else if (status === 'completed') {
        taskStatus = 'completed';
      } else if (status === 'cancelled') {
        taskStatus = 'cancelled';
      } else if (status === 'in_progress') {
        taskStatus = isActiveTask ? 'in_progress' : 'completed';
      }

      const durationMinutes = isActiveTask
        ? pick([120, 150, 180, 240])
        : pick(DURATION_CHOICES);
      const chosenQualifications = [];
      if (isActiveTask) {
        // Every in-progress work order has one task running at the reference
        // time. Keeping those slots on General-qualified staff guarantees the
        // simultaneous active tasks stay feasible at every supported scale.
        chosenQualifications.push('General');
      } else {
        const qualificationSlots = chance(0.35) ? 2 : 1;
        while (chosenQualifications.length < qualificationSlots) {
          const qualification = pick(DEMO_QUALIFICATIONS);
          if (!chosenQualifications.includes(qualification)) {
            chosenQualifications.push(qualification);
          }
        }
      }

      const task = {
        _id: nextId(),
        code: `T-${pad(taskIndex + 1, 2)}`,
        workOrderId: workOrder._id,
        title: TASK_TITLES[(index + taskIndex) % TASK_TITLES.length],
        description: null,
        status: taskStatus,
        durationMinutes,
        windowStart: null,
        windowEnd: null,
        bayRequired: chance(0.45),
        prerequisites: [],
        qualificationRequirements: chosenQualifications.map((qualification) => ({
          qualification,
          count: 1,
        })),
        parts: [],
        progressPercent: taskStatus === 'completed' ? 100 : 0,
        startedAt: null,
        completedAt: null,
        createdAt: new Date(createdAt.getTime() + taskIndex * 600_000),
        updatedAt: new Date(createdAt.getTime() + taskIndex * 600_000),
      };

      if (taskIndex > 0 && chance(0.55)) {
        const prerequisite = workOrderTasks[Math.floor(rng() * taskIndex)];
        task.prerequisites.push(prerequisite._id);
        if (taskIndex > 1 && chance(0.2)) {
          const second = workOrderTasks[Math.floor(rng() * (taskIndex - 1))];
          if (String(second._id) !== String(prerequisite._id)) {
            task.prerequisites.push(second._id);
          }
        }
      }

      task.parts = chooseTaskParts({
        rng,
        aircraft: aircraftDoc,
        parts,
      });

      tasks.push(task);
      workOrderTasks.push(task);
    }
    tasksByWorkOrder.set(String(workOrder._id), workOrderTasks);
  });

  // -------------------------------------------------------------------------
  // Conflict-free schedule construction
  // -------------------------------------------------------------------------
  const dayStartCache = new Map();
  const calendars = new Map();
  const technicianLoad = new Map();
  const bayLoad = new Map();

  for (const technician of technicians) {
    calendars.set(String(technician._id), []);
    technicianLoad.set(String(technician._id), 0);
  }
  for (const bay of bays) {
    calendars.set(String(bay._id), []);
    bayLoad.set(String(bay._id), 0);
  }

  function isFree(resourceId, start, end) {
    const intervals = calendars.get(resourceId) ?? [];
    const startMs = start.getTime();
    const endMs = end.getTime();
    return !intervals.some((interval) => startMs < interval.end && interval.start < endMs);
  }

  function reserveResource(resourceId, start, end) {
    calendars.get(resourceId).push({ start: start.getTime(), end: end.getTime() });
  }

  function dayOffsetFor(date) {
    const key = localDayStart(date).getTime();
    if (!dayStartCache.has(key)) {
      dayStartCache.set(
        key,
        Math.round((key - pkt('2026-11-29', 0).getTime()) / DAY_MS),
      );
    }
    return dayStartCache.get(key);
  }

  function slotAt(dayOffset, minute) {
    return new Date(pkt('2026-11-29', 0).getTime() + dayOffset * DAY_MS + minute * 60_000);
  }

  function chooseTeam(qualificationsNeeded, start, end) {
    const slots = qualificationsNeeded.map((qualification, index) => ({
      qualification,
      index,
      candidates: technicians
        .filter(
          (technician) =>
            technician.qualifications.includes(qualification) &&
            resourceAvailable(start, end, technician) &&
            isFree(String(technician._id), start, end),
        )
        .sort(
          (left, right) =>
            technicianLoad.get(String(left._id)) - technicianLoad.get(String(right._id)) ||
            left.code.localeCompare(right.code),
        ),
    }));
    slots.sort(
      (left, right) =>
        left.candidates.length - right.candidates.length || left.index - right.index,
    );

    const chosen = [];
    const used = new Set();

    function search(index) {
      if (index === slots.length) {
        return [...chosen];
      }
      for (const candidate of slots[index].candidates) {
        const id = String(candidate._id);
        if (used.has(id)) {
          continue;
        }
        used.add(id);
        chosen.push(candidate);
        const result = search(index + 1);
        if (result) {
          return result;
        }
        chosen.pop();
        used.delete(id);
      }
      return null;
    }

    return search(0);
  }

  function chooseBay(start, end) {
    return (
      bays
        .filter(
          (bay) =>
            resourceAvailable(start, end, bay) && isFree(String(bay._id), start, end),
        )
        .sort(
          (left, right) =>
            bayLoad.get(String(left._id)) - bayLoad.get(String(right._id)) ||
            left.code.localeCompare(right.code),
        )[0] ?? null
    );
  }

  function findSlot({
    qualifications,
    durationMinutes,
    earliest,
    latest,
    latestStart = null,
    bayRequired,
  }) {
    let dayOffset = dayOffsetFor(earliest);
    for (let guard = 0; guard < 90; guard += 1, dayOffset += 1) {
      const dayStart = slotAt(dayOffset, 0);
      if (dayStart.getTime() > latest.getTime()) {
        break;
      }
      const weekday = new Date(dayStart.getTime() + PKT_OFFSET_MS).getUTCDay();
      if (weekday === 0) {
        continue;
      }
      for (let minute = 8 * 60; minute + durationMinutes <= 18 * 60; minute += 30) {
        const start = slotAt(dayOffset, minute);
        const end = addMinutes(start, durationMinutes);
        if (start.getTime() < earliest.getTime()) {
          continue;
        }
        if (latestStart && start.getTime() > latestStart.getTime()) {
          break;
        }
        if (end.getTime() > latest.getTime()) {
          break;
        }
        const team = chooseTeam(qualifications, start, end);
        if (!team) {
          continue;
        }
        let bay = null;
        if (bayRequired) {
          bay = chooseBay(start, end);
          if (!bay) {
            continue;
          }
        }
        return { startAt: start, endAt: end, team, bay };
      }
    }
    throw new Error(
      `Unable to place task (${durationMinutes}m, ${qualifications.join('+')}) between ${earliest.toISOString()} and ${latest.toISOString()}`,
    );
  }

  function scheduleWorkOrders({
    workOrders: batchWorkOrders,
    category,
    useActiveWindow = false,
  }) {
    const window = SCHEDULE_CATEGORIES[category];
    const assignments = [];
    const taskEnds = new Map();

    for (const workOrder of batchWorkOrders) {
      const workOrderTasks = tasksByWorkOrder.get(String(workOrder._id)) ?? [];
      for (const task of workOrderTasks) {
        const isActive = useActiveWindow && task.status === 'in_progress';
        let earliest = window.earliest;
        let latest = window.latest;
        let latestStart = null;

        if (isActive) {
          earliest = window.activeStart;
          latest = window.activeEnd;
          latestStart = window.activeLatestStart;
        }

        for (const prerequisiteId of task.prerequisites) {
          const prerequisiteEnd = taskEnds.get(String(prerequisiteId));
          if (prerequisiteEnd && prerequisiteEnd.getTime() > earliest.getTime()) {
            earliest = prerequisiteEnd;
          }
        }

        const qualifications = task.qualificationRequirements.flatMap((requirement) =>
          Array.from({ length: requirement.count }, () => requirement.qualification),
        );
        const slot = findSlot({
          qualifications,
          durationMinutes: task.durationMinutes,
          earliest,
          latest,
          latestStart,
          bayRequired: task.bayRequired,
        });

        for (const member of slot.team) {
          const id = String(member._id);
          reserveResource(id, slot.startAt, slot.endAt);
          technicianLoad.set(
            id,
            technicianLoad.get(id) + task.durationMinutes,
          );
        }
        if (slot.bay) {
          const id = String(slot.bay._id);
          reserveResource(id, slot.startAt, slot.endAt);
          bayLoad.set(id, bayLoad.get(id) + task.durationMinutes);
        }

        assignments.push({
          taskId: task._id,
          startAt: slot.startAt,
          endAt: slot.endAt,
          technicianIds: slot.team.map((member) => member._id),
          bayId: slot.bay?._id ?? null,
          status: 'approved',
        });

        taskEnds.set(String(task._id), slot.endAt);

        if (task.status === 'completed') {
          task.startedAt = slot.startAt;
          task.completedAt = slot.endAt;
          task.progressPercent = 100;
        } else if (task.status === 'in_progress') {
          task.startedAt = slot.startAt;
          task.completedAt = null;
          const elapsed = DEMO_REFERENCE_NOW.getTime() - slot.startAt.getTime();
          const total = slot.endAt.getTime() - slot.startAt.getTime();
          task.progressPercent = Math.min(
            95,
            Math.max(5, Math.round((elapsed / total) * 100)),
          );
        }
      }
    }

    const starts = assignments.map((assignment) => assignment.startAt.getTime());
    const ends = assignments.map((assignment) => assignment.endAt.getTime());
    return {
      assignments,
      horizon: {
        startAt: new Date(Math.min(...starts) - 30 * 60_000),
        endAt: new Date(Math.max(...ends) + 30 * 60_000),
      },
    };
  }

  const workOrdersByStatus = {};
  for (const status of Object.keys(STATUS_BASE_COUNTS)) {
    workOrdersByStatus[status] = workOrders.filter((order) => order.status === status);
  }

  const schedules = [];
  const approvedSchedules = [];

  function makeSchedule({
    kind = 'initial',
    status,
    assignments,
    horizon,
    approvedAt = null,
    proposedBy = null,
    approvedBy = null,
    baseScheduleId = null,
    version = 1,
    createdAt = null,
    unscheduled = [],
    changes = [],
  }) {
    const created = createdAt ?? approvedAt ?? DEMO_REFERENCE_NOW;
    const schedule = {
      _id: nextId(),
      kind,
      status,
      baseScheduleId,
      version,
      assignments,
      unscheduled,
      changes,
      metrics: {
        horizon,
        assignmentCount: assignments.length,
        taskCount: new Set(assignments.map((assignment) => String(assignment.taskId))).size,
        totalMinutes: assignments.reduce(
          (sum, assignment) =>
            sum + (assignment.endAt.getTime() - assignment.startAt.getTime()) / 60_000,
          0,
        ),
      },
      proposedBy: proposedBy?._id ?? null,
      approvedBy: approvedBy?._id ?? null,
      rejectedBy: null,
      approvedAt,
      rejectedAt: null,
      createdAt: created,
      updatedAt: created,
    };
    schedules.push(schedule);
    return schedule;
  }

  // Approved schedules for completed work orders.
  const completedChunks = chunk(workOrdersByStatus.completed, 5);
  for (const [index, batch] of completedChunks.entries()) {
    const built = scheduleWorkOrders({ workOrders: batch, category: 'completed' });
    const schedule = makeSchedule({
      status: 'approved',
      assignments: built.assignments,
      horizon: built.horizon,
      approvedAt: addMinutes(SCHEDULE_CATEGORIES.completed.approvedAt, index * 15),
      proposedBy: manager,
      approvedBy: manager,
      createdAt: addMinutes(SCHEDULE_CATEGORIES.completed.approvedAt, index * 15),
    });
    approvedSchedules.push(schedule);
  }

  // Approved schedules for in-progress work orders: completed tasks are
  // historical; the last task of each order is still in progress at DEMO_NOW.
  const inProgressChunks = chunk(workOrdersByStatus.in_progress, 2);
  for (const [index, batch] of inProgressChunks.entries()) {
    const built = scheduleWorkOrders({
      workOrders: batch,
      category: 'in_progress',
      useActiveWindow: true,
    });
    const schedule = makeSchedule({
      status: 'approved',
      assignments: built.assignments,
      horizon: built.horizon,
      approvedAt: addMinutes(SCHEDULE_CATEGORIES.in_progress.approvedAt, index * 15),
      proposedBy: manager,
      approvedBy: manager,
      createdAt: addMinutes(SCHEDULE_CATEGORIES.in_progress.approvedAt, index * 15),
    });
    approvedSchedules.push(schedule);
  }

  // Approved schedules for work orders that are scheduled but not started.
  const scheduledChunks = chunk(workOrdersByStatus.scheduled, 3);
  const scheduledScheduleRecords = [];
  for (const [index, batch] of scheduledChunks.entries()) {
    const built = scheduleWorkOrders({ workOrders: batch, category: 'scheduled' });
    const schedule = makeSchedule({
      status: 'approved',
      assignments: built.assignments,
      horizon: built.horizon,
      approvedAt: addMinutes(SCHEDULE_CATEGORIES.scheduled.approvedAt, index * 10),
      proposedBy: manager,
      approvedBy: manager,
      createdAt: addMinutes(SCHEDULE_CATEGORIES.scheduled.approvedAt, index * 10),
    });
    scheduledScheduleRecords.push(schedule);
    approvedSchedules.push(schedule);
  }

  // A superseded version of the first future schedule. Its replacement carries
  // baseScheduleId/version so the history reads like a real re-plan.
  let supersededSchedule = null;
  if (scheduledScheduleRecords[0]) {
    const original = scheduledScheduleRecords[0];
    supersededSchedule = makeSchedule({
      status: 'superseded',
      assignments: original.assignments.map((assignment) => ({
        ...assignment,
        status: 'superseded',
      })),
      horizon: original.metrics.horizon,
      proposedBy: manager,
      createdAt: pkt('2026-12-11', 16 * 60),
    });
    original.baseScheduleId = supersededSchedule._id;
    original.version = 2;
  }

  // Proposed schedules for open work orders (tasks stay pending and no stock is
  // reserved until a manager approves them).
  const openChunks = chunk(workOrdersByStatus.open, 4);
  for (const [index, batch] of openChunks.entries()) {
    const built = scheduleWorkOrders({ workOrders: batch, category: 'proposed' });
    makeSchedule({
      kind: 'initial',
      status: 'proposed',
      assignments: built.assignments.map((assignment) => ({
        ...assignment,
        status: 'proposed',
      })),
      horizon: built.horizon,
      proposedBy: manager,
      createdAt: addMinutes(pkt('2026-12-12', 11 * 60), index * 10),
    });
  }

  // A repair proposal derived from an approved future schedule.
  if (scheduledScheduleRecords[0]) {
    const base = scheduledScheduleRecords[0];
    const assignments = base.assignments.map((assignment) => ({
      ...assignment,
      startAt: new Date(assignment.startAt.getTime() + 60 * 60_000),
      endAt: new Date(assignment.endAt.getTime() + 60 * 60_000),
      status: 'proposed',
    }));
    const moved = assignments[assignments.length - 1];
    makeSchedule({
      kind: 'repair',
      status: 'proposed',
      baseScheduleId: base._id,
      assignments,
      horizon: {
        startAt: new Date(
          Math.min(...assignments.map((assignment) => assignment.startAt.getTime())) -
            30 * 60_000,
        ),
        endAt: new Date(
          Math.max(...assignments.map((assignment) => assignment.endAt.getTime())) +
            30 * 60_000,
        ),
      },
      proposedBy: manager,
      createdAt: pkt('2026-12-12', 11 * 60 + 20),
      changes: [
        {
          taskId: moved.taskId,
          from: { startAt: base.assignments.at(-1).startAt, endAt: base.assignments.at(-1).endAt },
          to: { startAt: moved.startAt, endAt: moved.endAt },
          reason: 'Technician availability changed',
        },
      ],
      unscheduled: [],
    });
  }

  // -------------------------------------------------------------------------
  // Inventory movement history, then derive Part.onHandQty / reservedQty
  // -------------------------------------------------------------------------
  const taskById = new Map(tasks.map((task) => [String(task._id), task]));
  const partById = new Map(parts.map((part) => [String(part._id), part]));
  const inventoryEvents = [];
  let eventSequence = 0;

  function addEvent(event) {
    inventoryEvents.push({ ...event, order: eventSequence++ });
  }

  for (const schedule of approvedSchedules) {
    for (const assignment of schedule.assignments) {
      const task = taskById.get(String(assignment.taskId));
      if (!task) {
        continue;
      }
      const reservationAt = addMinutes(schedule.approvedAt, 5 + (eventSequence % 20));
      let releaseApplied = false;

      for (const requirement of task.parts) {
        addEvent({
          type: 'reservation',
          partId: requirement.partId,
          quantity: requirement.requiredQty,
          workOrderId: task.workOrderId,
          taskId: task._id,
          at: reservationAt,
          note: 'Reserved on schedule approval',
        });

        let remainingReserved = requirement.requiredQty;

        // A few future reservations are deliberately reduced before the job
        // starts so the release movement type is represented in the data.
        if (task.status === 'scheduled' && !releaseApplied && chance(0.18)) {
          const releaseQty = 1;
          addEvent({
            type: 'release',
            partId: requirement.partId,
            quantity: releaseQty,
            workOrderId: task.workOrderId,
            taskId: task._id,
            at: addMinutes(reservationAt, 60),
            note: 'Reservation reduced after scope review',
          });
          remainingReserved -= releaseQty;
          releaseApplied = true;
        }

        let issueQty = 0;
        if (task.status === 'completed') {
          issueQty = requirement.requiredQty;
        } else if (task.status === 'in_progress') {
          issueQty = Math.min(
            remainingReserved,
            Math.max(1, Math.round((requirement.requiredQty * task.progressPercent) / 100)),
          );
        }

        if (issueQty > 0 && task.startedAt) {
          addEvent({
            type: 'issue',
            partId: requirement.partId,
            quantity: issueQty,
            workOrderId: task.workOrderId,
            taskId: task._id,
            at: addMinutes(task.startedAt, 10),
            note: `Issued for ${task.code}`,
          });
          requirement.issuedQty = issueQty;
          remainingReserved -= issueQty;
        }

        requirement.reservedQty = Math.max(0, remainingReserved);
      }
    }
  }

  const demandByPart = new Map();
  for (const event of inventoryEvents) {
    const key = String(event.partId);
    const demand = demandByPart.get(key) ?? { reserved: 0, released: 0, issued: 0 };
    if (event.type === 'reservation') {
      demand.reserved += event.quantity;
    } else if (event.type === 'release') {
      demand.released += event.quantity;
    } else if (event.type === 'issue') {
      demand.issued += event.quantity;
    }
    demandByPart.set(key, demand);
  }

  for (const part of parts) {
    const demand = demandByPart.get(String(part._id)) ?? {
      reserved: 0,
      released: 0,
      issued: 0,
    };
    const openingStock = 3 + Math.floor(rng() * 28);
    const receiptTotal = demand.reserved - demand.released + openingStock;
    const firstReceipt = Math.max(0, Math.round(receiptTotal * 0.6));
    const secondReceipt = receiptTotal - firstReceipt;

    if (firstReceipt > 0) {
      addEvent({
        type: 'receipt',
        partId: part._id,
        quantity: firstReceipt,
        unitCostMinor: part.purchaseCostMinor,
        at: addMinutes(pkt('2026-11-03', 9 * 60), eventSequence % 240),
        note: 'Opening stock receipt',
      });
    }
    if (secondReceipt > 0) {
      addEvent({
        type: 'receipt',
        partId: part._id,
        quantity: secondReceipt,
        unitCostMinor: part.purchaseCostMinor,
        at: addMinutes(pkt('2026-11-09', 11 * 60), eventSequence % 240),
        note: 'Replenishment receipt',
      });
    }
  }

  inventoryEvents.sort((left, right) => {
    const delta = left.at.getTime() - right.at.getTime();
    return delta !== 0 ? delta : left.order - right.order;
  });

  const runningByPart = new Map();
  const movements = [];
  for (const event of inventoryEvents) {
    const key = String(event.partId);
    const part = partById.get(key);
    if (!part) {
      throw new Error(`Inventory event references missing part ${key}`);
    }
    const running = runningByPart.get(key) ?? { onHand: 0, reserved: 0 };

    if (event.type === 'receipt') {
      running.onHand += event.quantity;
    } else if (event.type === 'reservation') {
      running.reserved += event.quantity;
    } else if (event.type === 'release') {
      running.reserved -= event.quantity;
    } else if (event.type === 'issue') {
      if (running.reserved < event.quantity) {
        throw new Error(
          `Issue of ${event.quantity} for ${part.sku} exceeds reserved stock (${running.reserved})`,
        );
      }
      running.onHand -= event.quantity;
      running.reserved -= event.quantity;
    } else if (event.type === 'adjustment') {
      running.onHand += event.quantity;
    }

    if (running.onHand < 0 || running.reserved < 0 || running.reserved > running.onHand) {
      throw new Error(
        `Inventory history for ${part.sku} becomes invalid at ${event.at.toISOString()}`,
      );
    }

    runningByPart.set(key, running);
    const isCosted = event.type === 'receipt' || event.type === 'issue';
    const unitCostMinor = isCosted ? part.purchaseCostMinor : null;
    const unitPriceMinor = event.type === 'issue' ? part.defaultBillingPriceMinor : null;
    movements.push({
      _id: nextId(),
      type: event.type,
      partId: event.partId,
      quantity: event.quantity,
      workOrderId: event.workOrderId ?? null,
      taskId: event.taskId ?? null,
      unitCostMinor,
      totalCostMinor: isCosted ? Math.round(unitCostMinor * event.quantity) : null,
      unitPriceMinor,
      totalPriceMinor:
        event.type === 'issue' ? Math.round(unitPriceMinor * event.quantity) : null,
      balanceAfter: running.onHand,
      reservedAfter: running.reserved,
      note: event.note ?? null,
      actorUserId: financeActor?._id ?? null,
      createdAt: event.at,
    });
  }

  for (const part of parts) {
    const finalState = runningByPart.get(String(part._id)) ?? { onHand: 0, reserved: 0 };
    part.onHandQty = finalState.onHand;
    part.reservedQty = finalState.reserved;
  }

  // Cross-check: every remaining reservation must belong to a task requirement.
  const reservedByTaskRequirements = new Map();
  for (const task of tasks) {
    for (const requirement of task.parts) {
      const key = String(requirement.partId);
      reservedByTaskRequirements.set(
        key,
        (reservedByTaskRequirements.get(key) ?? 0) + requirement.reservedQty,
      );
    }
  }
  for (const part of parts) {
    const expected = reservedByTaskRequirements.get(String(part._id)) ?? 0;
    if (expected !== part.reservedQty) {
      throw new Error(
        `Part ${part.sku} reserved total ${part.reservedQty} does not match task requirements (${expected})`,
      );
    }
  }

  // -------------------------------------------------------------------------
  // Work order completion timestamps from the generated schedule history
  // -------------------------------------------------------------------------
  for (const workOrder of workOrders) {
    const workOrderTasks = tasksByWorkOrder.get(String(workOrder._id)) ?? [];
    if (workOrder.status === 'completed') {
      const completedTimes = workOrderTasks
        .filter((task) => task.completedAt)
        .map((task) => task.completedAt.getTime());
      workOrder.completedAt = new Date(Math.max(...completedTimes));
      workOrder.updatedAt = workOrder.completedAt;
    }
  }

  // -------------------------------------------------------------------------
  // Invoices and payments
  // -------------------------------------------------------------------------
  const completedWorkOrders = workOrdersByStatus.completed;
  const invoiceCount = Math.min(
    scaleCount(18, scale),
    Math.max(1, completedWorkOrders.length * 4),
  );
  const invoiceCategoryPlan = [
    'draft',
    'draft',
    'draft',
    'draft',
    'draft',
    'overdue',
    'overdue',
    'unpaid',
    'unpaid',
    'unpaid',
    'partial',
    'partial',
    'partial',
    'paid',
    'paid',
    'paid',
    'paid',
    'paid',
  ];

  const invoices = [];
  const payments = [];

  for (let index = 0; index < invoiceCount; index += 1) {
    const workOrder = completedWorkOrders[index % completedWorkOrders.length];
    const workOrderTasks = tasksByWorkOrder.get(String(workOrder._id)) ?? [];
    const category = invoiceCategoryPlan[index % invoiceCategoryPlan.length];
    const isDraft = category === 'draft';
    const baseIssueDate = workOrder.completedAt
      ? addDays(workOrder.completedAt, 1)
      : pkt('2026-12-02', 9 * 60);
    const issueDate = isDraft ? null : addDays(baseIssueDate, index % 2);
    const dueDate = isDraft
      ? pkt('2026-12-27', 18 * 60)
      : category === 'overdue'
        ? new Date(Math.min(addDays(issueDate, 5).getTime(), DEMO_REFERENCE_NOW.getTime() - DAY_MS))
        : addDays(issueDate, 14);

    const lines = [];
    const laborTasks = workOrderTasks.slice(0, 2);
    for (const [lineIndex, task] of laborTasks.entries()) {
      const quantity = Math.max(1, Math.round(task.durationMinutes / 30) / 2);
      const unitRateMinor = 450_000 + (lineIndex === 0 ? 0 : 25_000);
      lines.push({
        lineType: 'labor',
        description: `${task.code} ${task.title}`,
        quantity,
        unitRateMinor,
        lineTotalMinor: Math.round(quantity * unitRateMinor),
        partId: null,
        taskId: task._id,
      });
    }

    const utilizedParts = [];
    for (const task of workOrderTasks) {
      for (const requirement of task.parts) {
        if (requirement.issuedQty > 0) {
          utilizedParts.push({ task, requirement });
        }
      }
    }
    for (const { task, requirement } of utilizedParts.slice(0, 2)) {
      const part = partById.get(String(requirement.partId));
      if (!part) {
        continue;
      }
      lines.push({
        lineType: 'parts',
        description: `${part.sku} ${part.name}`,
        quantity: requirement.issuedQty,
        unitRateMinor: part.defaultBillingPriceMinor,
        lineTotalMinor: Math.round(
          requirement.issuedQty * part.defaultBillingPriceMinor,
        ),
        partId: part._id,
        taskId: task._id,
      });
    }

    if (chance(0.35) || lines.length === 0) {
      const quantity = 1;
      const unitRateMinor = 150_000 + (index % 4) * 25_000;
      lines.push({
        lineType: 'additional',
        description: 'Shop consumables and documentation',
        quantity,
        unitRateMinor,
        lineTotalMinor: Math.round(quantity * unitRateMinor),
        partId: null,
        taskId: null,
      });
    }

    const totalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
    const invoice = {
      _id: nextId(),
      invoiceNumber: `INV-${pad(index + 1, 4)}`,
      clientId: workOrder.clientId,
      workOrderId: workOrder._id,
      status: isDraft ? 'draft' : 'issued',
      currency: 'PKR',
      issueDate,
      dueDate,
      lines,
      subtotalMinor: totalMinor,
      totalMinor,
      notes: isDraft ? 'Prepared but not yet issued' : null,
      issuedAt: issueDate,
      issuedBy: isDraft ? null : financeActor._id,
      createdAt: issueDate ?? addMinutes(pkt('2026-12-09', 10 * 60), index * 10),
      updatedAt: issueDate ?? addMinutes(pkt('2026-12-09', 10 * 60), index * 10),
    };
    invoices.push(invoice);

    if (isDraft) {
      continue;
    }

    const paymentMethods = ['bank_transfer', 'cheque', 'card', 'cash'];
    if (category === 'paid') {
      const receivedAt = addDays(issueDate, 2);
      const payment = {
        _id: nextId(),
        invoiceId: invoice._id,
        amountMinor: totalMinor,
        currency: 'PKR',
        method: paymentMethods[index % paymentMethods.length],
        receivedAt,
        reference: `TRX-${invoice.invoiceNumber}-1`,
        note: null,
        recordedBy: financeActor._id,
        createdAt: receivedAt,
      };
      payments.push(payment);
    } else if (category === 'partial') {
      const firstAmount = Math.max(1, Math.floor(totalMinor * 0.35));
      const firstReceived = addDays(issueDate, 1);
      payments.push({
        _id: nextId(),
        invoiceId: invoice._id,
        amountMinor: firstAmount,
        currency: 'PKR',
        method: paymentMethods[index % paymentMethods.length],
        receivedAt: firstReceived,
        reference: `TRX-${invoice.invoiceNumber}-1`,
        note: null,
        recordedBy: financeActor._id,
        createdAt: firstReceived,
      });

      if (index % 3 === 0) {
        const secondAmount = Math.max(1, Math.floor(totalMinor * 0.2));
        const secondReceived = addDays(issueDate, 3);
        payments.push({
          _id: nextId(),
          invoiceId: invoice._id,
          amountMinor: secondAmount,
          currency: 'PKR',
          method: paymentMethods[(index + 1) % paymentMethods.length],
          receivedAt: secondReceived,
          reference: `TRX-${invoice.invoiceNumber}-2`,
          note: null,
          recordedBy: financeActor._id,
          createdAt: secondReceived,
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Audit entries for representative actions
  // -------------------------------------------------------------------------
  const auditLogs = [];
  const auditActor = (user) => ({
    actorUserId: user?._id ?? null,
    actorRole: user?.role ?? null,
  });

  for (const schedule of approvedSchedules) {
    auditLogs.push({
      _id: nextId(),
      ...auditActor(manager),
      action: 'schedule.approve',
      entityType: 'schedule',
      entityId: String(schedule._id),
      metadata: {
        kind: schedule.kind,
        version: schedule.version,
        assigned: schedule.assignments.length,
      },
      ip: null,
      userAgent: null,
      createdAt: addMinutes(schedule.approvedAt, 1),
    });
  }

  for (const invoice of invoices) {
    if (invoice.status !== 'issued') {
      continue;
    }
    auditLogs.push({
      _id: nextId(),
      ...auditActor(financeActor),
      action: 'finance.invoice_issue',
      entityType: 'invoice',
      entityId: String(invoice._id),
      metadata: {
        invoiceNumber: invoice.invoiceNumber,
        totalMinor: invoice.totalMinor,
      },
      ip: null,
      userAgent: null,
      createdAt: addMinutes(invoice.issuedAt, 2),
    });
  }

  for (const payment of payments) {
    auditLogs.push({
      _id: nextId(),
      ...auditActor(financeActor),
      action: 'finance.payment_record',
      entityType: 'invoice',
      entityId: String(payment.invoiceId),
      metadata: {
        paymentId: String(payment._id),
        amountMinor: payment.amountMinor,
        method: payment.method,
      },
      ip: null,
      userAgent: null,
      createdAt: addMinutes(payment.receivedAt, 1),
    });
  }

  for (const movement of movements) {
    if (movement.type !== 'issue') {
      continue;
    }
    auditLogs.push({
      _id: nextId(),
      ...auditActor(financeActor),
      action: 'inventory.issue',
      entityType: 'part',
      entityId: String(movement.partId),
      metadata: {
        quantity: movement.quantity,
        taskId: String(movement.taskId),
        workOrderId: String(movement.workOrderId),
        balanceAfter: movement.balanceAfter,
      },
      ip: null,
      userAgent: null,
      createdAt: addMinutes(movement.createdAt, 1),
    });
  }

  // -------------------------------------------------------------------------
  // Counters so newly generated codes continue after the seeded values
  // -------------------------------------------------------------------------
  const counters = [
    { _id: nextId(), key: 'workOrder', seq: workOrders.length },
    { _id: nextId(), key: 'invoice', seq: invoices.length },
  ];
  for (const workOrder of workOrders) {
    const workOrderTasks = tasksByWorkOrder.get(String(workOrder._id)) ?? [];
    counters.push({
      _id: nextId(),
      key: `task:${workOrder._id}`,
      seq: workOrderTasks.length,
    });
  }

  return {
    database,
    users,
    clients,
    aircraft,
    technicians,
    bays,
    parts,
    workOrders,
    tasks,
    schedules,
    movements,
    invoices,
    payments,
    auditLogs,
    counters,
  };
}

async function insertDemoData(data) {
  await User.insertMany(data.users, { timestamps: false });
  await Client.insertMany(data.clients, { timestamps: false });
  await Aircraft.insertMany(data.aircraft, { timestamps: false });
  await Resource.insertMany([...data.technicians, ...data.bays], { timestamps: false });
  await Part.insertMany(data.parts, { timestamps: false });
  await WorkOrder.insertMany(data.workOrders, { timestamps: false });
  await Task.insertMany(data.tasks, { timestamps: false });
  await Schedule.insertMany(data.schedules, { timestamps: false });
  await InventoryMovement.insertMany(data.movements, { timestamps: false });
  await Invoice.insertMany(data.invoices, { timestamps: false });
  await Payment.insertMany(data.payments, { timestamps: false });
  await AuditLog.insertMany(data.auditLogs, { timestamps: false });
  await Counter.insertMany(data.counters, { timestamps: false });
}

/**
 * Seed the connected database with deterministic demo data.
 *
 * @param {object} [options]
 * @param {boolean} [options.reset=false] delete the collections this seed owns first
 * @param {boolean} [options.allowAnyDatabase=false] permit a database name without "demo"
 * @param {number} [options.scale=1] multiplier for the base data volumes
 * @returns {Promise<{database: string, scale: number, reset: boolean, skipped: boolean, counts: object}>}
 */
export async function seedDemoData(options = {}) {
  const {
    reset = false,
    allowAnyDatabase = false,
    scale = 1,
  } = options;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo data seeding is disabled in production');
  }

  const numericScale = Number(scale);
  if (!Number.isFinite(numericScale) || numericScale < 0.5) {
    throw new Error('scale must be a number greater than or equal to 0.5');
  }

  const database = requireConnectedDatabase();
  if (!allowAnyDatabase && !/demo/i.test(database)) {
    throw new Error(
      `Refusing to seed database "${database}" because its name does not contain "demo" (pass allowAnyDatabase to override)`,
    );
  }

  if (!reset) {
    const marker = await User.exists({ email: DEMO_MARKER_EMAIL });
    if (marker) {
      return {
        database,
        scale: numericScale,
        reset: false,
        skipped: true,
        counts: await collectCounts(),
      };
    }
    const existing = await collectCounts();
    const total = Object.values(existing).reduce((sum, value) => sum + value, 0);
    if (total > 0) {
      throw new Error(
        'The database is not empty and does not contain the AERIS demo marker; pass reset:true to replace the demo collections',
      );
    }
  }

  if (reset) {
    await clearOwnedCollections();
  }

  const data = await buildDemoData({ scale: numericScale, database });
  await insertDemoData(data);

  return {
    database,
    scale: numericScale,
    reset,
    skipped: false,
    counts: await collectCounts(),
  };
}
