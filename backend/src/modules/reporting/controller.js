import * as service from './service.js';

export async function dashboard(request, response) {
  response.json({ data: await service.dashboard() });
}

export async function maintenance(request, response) {
  response.json({ data: await service.maintenanceReport(request.validatedQuery ?? {}) });
}

export async function inventory(request, response) {
  response.json({ data: await service.inventoryReport(request.validatedQuery ?? {}) });
}

export async function finance(request, response) {
  response.json({ data: await service.financeReport() });
}

export async function workload(request, response) {
  response.json({ data: await service.workloadReport(request.validatedQuery ?? {}) });
}
