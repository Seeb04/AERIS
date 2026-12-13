import * as service from './service.js';

function collection(documents) {
  return { data: documents.map((document) => document.toJSON()), meta: { count: documents.length } };
}

export async function listClients(request, response) {
  response.json(collection(await service.listClients(request.validatedQuery ?? {})));
}

export async function createClient(request, response) {
  const client = await service.createClient(request.body);
  response.status(201).json({ data: client.toJSON() });
}

export async function getClient(request, response) {
  const client = await service.getClient(request.validatedParams.id);
  response.json({ data: client.toJSON() });
}

export async function updateClient(request, response) {
  const client = await service.updateClient(request.validatedParams.id, request.body);
  response.json({ data: client.toJSON() });
}

export async function archiveClient(request, response) {
  const client = await service.archiveClient(request.validatedParams.id);
  response.json({ data: client.toJSON() });
}

export async function listAircraft(request, response) {
  response.json(collection(await service.listAircraft(request.validatedQuery ?? {})));
}

export async function createAircraft(request, response) {
  const aircraft = await service.createAircraft(request.body);
  response.status(201).json({ data: aircraft.toJSON() });
}

export async function getAircraft(request, response) {
  const aircraft = await service.getAircraft(request.validatedParams.id);
  response.json({ data: aircraft.toJSON() });
}

export async function updateAircraft(request, response) {
  const aircraft = await service.updateAircraft(request.validatedParams.id, request.body);
  response.json({ data: aircraft.toJSON() });
}

export async function archiveAircraft(request, response) {
  const aircraft = await service.archiveAircraft(request.validatedParams.id);
  response.json({ data: aircraft.toJSON() });
}
