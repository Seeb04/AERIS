import * as service from './service.js';

export async function list(request, response) {
  response.json({ data: await service.listNotifications(request.user.id) });
}

export async function read(request, response) {
  const data = await service.markNotificationRead(
    request.user.id,
    request.validatedParams.id,
  );
  response.json({ data });
}

export async function readAll(request, response) {
  response.json({ data: await service.markAllNotificationsRead(request.user.id) });
}
