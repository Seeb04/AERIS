import * as service from './service.js';
import * as transactions from './transactions.js';

export async function list(request, response) {
  const query = request.validatedQuery ?? {};
  const [parts, total] = await Promise.all([
    service.listParts(query),
    service.countParts(query),
  ]);
  response.json({
    data: parts.map((part) => part.toJSON()),
    meta: { count: parts.length, total },
  });
}

export async function create(request, response) {
  const part = await service.createPart(request.body);
  response.status(201).json({ data: part.toJSON() });
}

export async function detail(request, response) {
  const part = await service.getPart(request.validatedParams.id);
  response.json({ data: part.toJSON() });
}

export async function update(request, response) {
  const part = await service.updatePart(request.validatedParams.id, request.body);
  response.json({ data: part.toJSON() });
}

export async function archive(request, response) {
  const part = await service.archivePart(request.validatedParams.id);
  response.json({ data: part.toJSON() });
}

export async function receive(request, response) {
  const result = await transactions.receiveParts(
    request.validatedParams.id,
    request.body,
    request.user,
    request,
  );
  response.status(201).json({
    data: { part: result.part.toJSON(), movement: result.movement.toJSON() },
  });
}

export async function issue(request, response) {
  const result = await transactions.issueParts(request.body, request.user, request);
  response.json({
    data: {
      part: result.part.toJSON(),
      task: result.task.toJSON(),
      movement: result.movement.toJSON(),
    },
  });
}

export async function reserve(request, response) {
  const result = await transactions.reserveParts(request.body, request.user, request);
  response.status(201).json({
    data: {
      part: result.part.toJSON(),
      task: result.task.toJSON(),
      movement: result.movement.toJSON(),
    },
  });
}

export async function release(request, response) {
  const result = await transactions.releaseReservation(request.body, request.user, request);
  response.json({
    data: {
      part: result.part.toJSON(),
      task: result.task.toJSON(),
      movement: result.movement.toJSON(),
    },
  });
}

export async function demand(request, response) {
  const rows = await transactions.listDemand();
  response.json({ data: rows, meta: { count: rows.length } });
}

export async function movements(request, response) {
  const items = await transactions.listMovements(request.validatedQuery ?? {});
  response.json({
    data: items.map((movement) => movement.toJSON()),
    meta: { count: items.length },
  });
}
