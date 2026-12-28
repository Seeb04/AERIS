import * as service from './service.js';

export async function list(request, response) {
  const schedules = await service.listSchedules(request.validatedQuery ?? {});
  response.json({
    data: schedules.map((schedule) => schedule.toJSON()),
    meta: { count: schedules.length },
  });
}

export async function detail(request, response) {
  const schedule = await service.getSchedule(request.validatedParams.id);
  response.json({ data: schedule.toJSON() });
}

export async function propose(request, response) {
  const schedule = await service.createProposal(request.body, request.user, request);
  response.status(201).json({ data: schedule.toJSON() });
}

export async function approve(request, response) {
  const schedule = await service.approveSchedule(
    request.validatedParams.id,
    request.body,
    request.user,
    request,
  );
  response.json({ data: schedule.toJSON() });
}

export async function reject(request, response) {
  const schedule = await service.rejectSchedule(
    request.validatedParams.id,
    request.user,
    request,
  );
  response.json({ data: schedule.toJSON() });
}

export async function repair(request, response) {
  const schedule = await service.createRepair(
    request.validatedParams.id,
    request.body,
    request.user,
    request,
  );
  response.status(201).json({ data: schedule.toJSON() });
}

export async function manualProposal(request, response) {
  const schedule = await service.createManualProposal(request.body, request.user, request);
  response.status(201).json({ data: schedule.toJSON() });
}

export async function manualAssignment(request, response) {
  const schedule = await service.createManualAssignment(request.body, request.user, request);
  response.status(201).json({ data: schedule.toJSON() });
}

export async function rescheduleAssignment(request, response) {
  const schedule = await service.rescheduleAssignment(
    request.validatedParams.id,
    request.validatedParams.taskId,
    request.body,
    request.user,
    request,
  );
  response.json({ data: schedule.toJSON() });
}

export async function feasibility(request, response) {
  const result = await service.draftFeasibility(request.body);
  response.json({ data: result });
}
