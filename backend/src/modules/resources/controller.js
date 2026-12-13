import * as service from './service.js';

export async function list(request, response) {
  const resources = await service.listResources(request.validatedQuery ?? {});
  response.json({
    data: resources.map((resource) => resource.toJSON()),
    meta: { count: resources.length },
  });
}

export async function create(request, response) {
  const resource = await service.createResource(request.body);
  response.status(201).json({ data: resource.toJSON() });
}

export async function detail(request, response) {
  const resource = await service.getResource(request.validatedParams.id);
  response.json({ data: resource.toJSON() });
}

export async function update(request, response) {
  const resource = await service.updateResource(request.validatedParams.id, request.body);
  response.json({ data: resource.toJSON() });
}

export async function deactivate(request, response) {
  const resource = await service.deactivateResource(request.validatedParams.id);
  response.json({ data: resource.toJSON() });
}

export async function qualifications(request, response) {
  const values = await service.listQualifications();
  response.json({ data: values, meta: { count: values.length } });
}

export async function availability(request, response) {
  const items = await service.listAvailability(request.validatedQuery);
  response.json({ data: items, meta: { count: items.length } });
}

export async function bookings(request, response) {
  const data = await service.resourceBookings(
    request.validatedParams.id,
    request.validatedQuery ?? {},
  );
  response.json({ data });
}
