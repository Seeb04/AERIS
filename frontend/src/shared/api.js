const API_BASE = import.meta.env.VITE_API_BASE ?? '/api/v1';

export class ApiError extends Error {
  constructor(message, code = 'REQUEST_FAILED', status = 500, details = undefined) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

let csrfToken = null;

async function loadCsrfToken() {
  const response = await fetch(`${API_BASE}/auth/csrf`, { credentials: 'include' });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      payload?.error?.message ?? 'Could not obtain a CSRF token.',
      payload?.error?.code ?? 'CSRF_UNAVAILABLE',
      response.status,
    );
  }
  csrfToken = payload.data.token;
  return csrfToken;
}

async function request(path, options = {}) {
  const { raw = false, ...init } = options;
  const method = (init.method ?? 'GET').toUpperCase();
  const stateChanging = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const headers = {
    'Content-Type': 'application/json',
    ...(init.headers ?? {}),
  };

  if (stateChanging) {
    headers['x-csrf-token'] = await loadCsrfToken();
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      ...init,
      headers,
    });
  } catch {
    throw new ApiError(
      'The API is not reachable. Start the backend on port 4000.',
      'NETWORK_ERROR',
      0,
    );
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('aeris:unauthorized'));
    }
    if (payload?.error?.code === 'CSRF_INVALID') {
      csrfToken = null;
    }
    throw new ApiError(
      payload?.error?.message ?? 'The request failed.',
      payload?.error?.code ?? 'REQUEST_FAILED',
      response.status,
      payload?.error?.details,
    );
  }
  return raw ? payload : (payload?.data ?? payload);
}

export const api = {
  health: () => request('/health'),
  login: (credentials) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify(credentials) }),
  me: () => request('/auth/me'),
  logout: () => request('/auth/logout', { method: 'POST' }),
  changePassword: (payload) =>
    request('/auth/password', { method: 'PATCH', body: JSON.stringify(payload) }),
  auth: {
    signup: (payload) =>
      request('/auth/signup', { method: 'POST', body: JSON.stringify(payload) }),
    verifyEmail: (payload) =>
      request('/auth/verify-email', { method: 'POST', body: JSON.stringify(payload) }),
    resendVerification: (payload) =>
      request('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    forgotPassword: (payload) =>
      request('/auth/forgot-password', { method: 'POST', body: JSON.stringify(payload) }),
    resetPassword: (payload) =>
      request('/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) }),
    changePassword: (payload) =>
      request('/auth/password', { method: 'PATCH', body: JSON.stringify(payload) }),
    changeEmail: (payload) =>
      request('/auth/email', { method: 'PATCH', body: JSON.stringify(payload) }),
    sendVerification: () => request('/auth/verification', { method: 'POST' }),
    requestRoleChange: (payload) =>
      request('/auth/role-request', { method: 'POST', body: JSON.stringify(payload) }),
    cancelRoleRequest: () => request('/auth/role-request', { method: 'DELETE' }),
    debugLogin: (key) =>
      request('/auth/debug-login', { method: 'POST', body: JSON.stringify({ key }) }),
  },
  notifications: {
    list: () => request('/notifications'),
    read: (id) => request(`/notifications/${id}/read`, { method: 'POST' }),
    readAll: () => request('/notifications/read-all', { method: 'POST' }),
  },
  clients: {
    list: (params) => request(`/clients${query(params)}`),
    create: (payload) => request('/clients', { method: 'POST', body: JSON.stringify(payload) }),
    update: (id, payload) =>
      request(`/clients/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    archive: (id) => request(`/clients/${id}/archive`, { method: 'POST' }),
  },
  aircraft: {
    list: (params) => request(`/aircraft${query(params)}`),
    create: (payload) => request('/aircraft', { method: 'POST', body: JSON.stringify(payload) }),
    update: (id, payload) =>
      request(`/aircraft/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    archive: (id) => request(`/aircraft/${id}/archive`, { method: 'POST' }),
  },
  resources: {
    list: (params) => request(`/resources${query(params)}`),
    availability: (params) => request(`/resources/availability${query(params)}`),
    bookings: (id, params) => request(`/resources/${id}/bookings${query(params)}`),
    detail: (id) => request(`/resources/${id}`),
    create: (payload) => request('/resources', { method: 'POST', body: JSON.stringify(payload) }),
    update: (id, payload) =>
      request(`/resources/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    deactivate: (id) => request(`/resources/${id}/deactivate`, { method: 'POST' }),
  },
  parts: {
    list: (params) => request(`/parts${query(params)}`),
    listPage: (params) => request(`/parts${query(params)}`, { raw: true }),
    create: (payload) => request('/parts', { method: 'POST', body: JSON.stringify(payload) }),
    update: (id, payload) =>
      request(`/parts/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    receive: (id, payload) =>
      request(`/parts/${id}/receipts`, { method: 'POST', body: JSON.stringify(payload) }),
    archive: (id) => request(`/parts/${id}/archive`, { method: 'POST' }),
  },
  inventory: {
    demand: () => request('/inventory/demand'),
    movements: (params) => request(`/inventory/movements${query(params)}`),
    issue: (payload) =>
      request('/inventory/issues', { method: 'POST', body: JSON.stringify(payload) }),
    reserve: (payload) =>
      request('/inventory/reservations', { method: 'POST', body: JSON.stringify(payload) }),
    release: (payload) =>
      request('/inventory/reservations/release', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  schedules: {
    list: (params) => request(`/schedules${query(params)}`),
    get: (id) => request(`/schedules/${id}`),
    propose: (payload) =>
      request('/schedules/proposals', { method: 'POST', body: JSON.stringify(payload) }),
    approve: (id, version) =>
      request(`/schedules/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ version }),
      }),
    reject: (id) => request(`/schedules/${id}/reject`, { method: 'POST' }),
    manualPropose: (payload) =>
      request('/schedules/manual-proposals', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    manualAssign: (payload) =>
      request('/schedules/manual-assignments', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    reschedule: (scheduleId, taskId, payload) =>
      request(`/schedules/${scheduleId}/assignments/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    repair: (id, payload) =>
      request(`/schedules/${id}/repair-proposals`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  availability: {
    feasibility: (payload) =>
      request('/availability/feasibility', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  finance: {
    invoices: {
      list: (params) => request(`/invoices${query(params)}`),
      get: (id) => request(`/invoices/${id}`),
      create: (payload) =>
        request('/invoices', { method: 'POST', body: JSON.stringify(payload) }),
      update: (id, payload) =>
        request(`/invoices/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
      issue: (id) => request(`/invoices/${id}/issue`, { method: 'POST' }),
      suggestions: (workOrderId) =>
        request(`/invoices/line-suggestions?workOrderId=${workOrderId}`),
      pay: (id, payload) =>
        request(`/invoices/${id}/payments`, {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
    },
    payments: {
      list: (params) => request(`/payments${query(params)}`),
    },
  },
  reports: {
    dashboard: () => request('/reports/dashboard'),
    maintenance: (params) => request(`/reports/maintenance${query(params)}`),
    inventory: (params) => request(`/reports/inventory${query(params)}`),
    finance: () => request('/reports/finance'),
    workload: (params) => request(`/reports/workload${query(params)}`),
  },
  users: {
    list: (params) => request(`/users${query(params)}`),
    create: (payload) => request('/users', { method: 'POST', body: JSON.stringify(payload) }),
    update: (id, payload) =>
      request(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    resetPassword: (id, newPassword) =>
      request(`/users/${id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword }),
      }),
    disable: (id) => request(`/users/${id}/disable`, { method: 'POST' }),
    approveRoleRequest: (id) =>
      request(`/users/${id}/role-request/approve`, { method: 'POST' }),
    rejectRoleRequest: (id) =>
      request(`/users/${id}/role-request/reject`, { method: 'POST' }),
  },
  auditLogs: (params) => request(`/audit-logs${query(params)}`),
  reference: {
    qualifications: () => request('/reference/qualifications'),
    activityCategories: () => request('/reference/activity-categories'),
    createActivityCategory: (name, qualification) =>
      request('/reference/activity-categories', {
        method: 'POST',
        body: JSON.stringify({ name, ...(qualification ? { qualification } : {}) }),
      }),
  },
  workOrders: {
    list: (params) => request(`/work-orders${query(params)}`),
    listPage: (params) => request(`/work-orders${query(params)}`, { raw: true }),
    get: (id) => request(`/work-orders/${id}`),
    availability: (id) => request(`/work-orders/${id}/availability`),
    availabilityBatch: (ids) =>
      request(`/work-orders/availability?workOrderIds=${encodeURIComponent(ids.join(','))}`),
    create: (payload) =>
      request('/work-orders', { method: 'POST', body: JSON.stringify(payload) }),
    update: (id, payload) =>
      request(`/work-orders/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    transition: (id, status) =>
      request(`/work-orders/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      }),
    rescheduleAll: (id, plan) =>
      request(`/work-orders/${id}/reschedule`, {
        method: 'POST',
        body: JSON.stringify(plan ? { plan } : {}),
      }),
    reschedulePreview: (id) =>
      request(`/work-orders/${id}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({ preview: true }),
      }),
    tasks: (id) => request(`/work-orders/${id}/tasks`),
    addTask: (id, payload) =>
      request(`/work-orders/${id}/tasks`, { method: 'POST', body: JSON.stringify(payload) }),
    activity: (id, { limit, offset } = {}) =>
      request(`/work-orders/${id}/activity${query({ limit, offset })}`, { raw: true }),
  },
  tasks: {
    list: (params) => request(`/tasks${query(params)}`),
    mine: () => request('/tasks/mine'),
    get: (id) => request(`/tasks/${id}`),
    update: (id, payload) =>
      request(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    transition: (id, status, progressPercent) =>
      request(`/tasks/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, progressPercent }),
      }),
    progress: (id, progressPercent) =>
      request(`/tasks/${id}/progress`, {
        method: 'PATCH',
        body: JSON.stringify({ progressPercent }),
      }),
    setPrerequisites: (id, prerequisites) =>
      request(`/tasks/${id}/prerequisites`, {
        method: 'POST',
        body: JSON.stringify({ prerequisites }),
      }),
  },
};

function query(params) {
  if (!params) {
    return '';
  }
  const entries = Object.entries(params).filter(
    ([, value]) => value !== undefined && value !== null && value !== '',
  );
  return entries.length ? `?${new URLSearchParams(entries).toString()}` : '';
}
