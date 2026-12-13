import { AppError } from '../../shared/errors/app-error.js';
import { escapeRegex } from '../../shared/utils/regex.js';

import { Aircraft, Client } from './model.js';

function textFilter(search, fields) {
  if (!search) {
    return null;
  }
  const pattern = { $regex: escapeRegex(search), $options: 'i' };
  return { $or: fields.map((field) => ({ [field]: pattern })) };
}

export async function listClients({ search, type, includeArchived } = {}) {
  const filter = {};
  if (!includeArchived) {
    filter.isArchived = false;
  }
  if (type) {
    filter.type = type;
  }
  const searchFilter = textFilter(search, ['displayName', 'organizationName', 'email']);
  if (searchFilter) {
    Object.assign(filter, searchFilter);
  }
  return Client.find(filter).sort({ displayName: 1 }).limit(200);
}

export async function createClient(input) {
  return Client.create(input);
}

export async function getClient(id) {
  const client = await Client.findById(id);
  if (!client) {
    throw new AppError('CLIENT_NOT_FOUND', 'The requested client does not exist', 404);
  }
  return client;
}

export async function updateClient(id, input) {
  const client = await getClient(id);
  Object.assign(client, input);
  await client.save();
  return client;
}

export async function archiveClient(id) {
  const client = await getClient(id);
  client.isArchived = true;
  await client.save();
  return client;
}

export async function listAircraft({ search, clientId, includeArchived } = {}) {
  const filter = {};
  if (!includeArchived) {
    filter.isArchived = false;
  }
  if (clientId) {
    filter.clientId = clientId;
  }
  const searchFilter = textFilter(search, ['registration', 'manufacturer', 'model']);
  if (searchFilter) {
    Object.assign(filter, searchFilter);
  }
  return Aircraft.find(filter)
    .populate('clientId', 'displayName type email')
    .sort({ registration: 1 })
    .limit(200);
}

async function assertClient(clientId) {
  const exists = await Client.exists({ _id: clientId });
  if (!exists) {
    throw new AppError('INVALID_REFERENCE', 'The referenced client does not exist', 400);
  }
}

export async function createAircraft(input) {
  await assertClient(input.clientId);
  try {
    return await Aircraft.create(input);
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError('REGISTRATION_TAKEN', 'That registration is already recorded', 409);
    }
    throw error;
  }
}

export async function getAircraft(id) {
  const aircraft = await Aircraft.findById(id).populate('clientId', 'displayName type email');
  if (!aircraft) {
    throw new AppError('AIRCRAFT_NOT_FOUND', 'The requested aircraft does not exist', 404);
  }
  return aircraft;
}

export async function updateAircraft(id, input) {
  const aircraft = await getAircraft(id);
  if (input.clientId) {
    await assertClient(input.clientId);
  }
  Object.assign(aircraft, input);
  try {
    await aircraft.save();
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError('REGISTRATION_TAKEN', 'That registration is already recorded', 409);
    }
    throw error;
  }
  return aircraft;
}

export async function archiveAircraft(id) {
  const aircraft = await getAircraft(id);
  aircraft.isArchived = true;
  await aircraft.save();
  return aircraft;
}
