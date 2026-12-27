export const HOME_BY_ROLE = {
  manager: '/',
  admin: '/',
  viewer: '/',
  technician: '/my-tasks',
  inventory_finance: '/finance',
};

const MANAGEMENT = [
  { to: '/clients', label: 'Clients & Aircraft' },
  { to: '/resources', label: 'Resources' },
  { to: '/inventory', label: 'Inventory' },
];

const MAINTENANCE = [
  { to: '/queue', label: 'Queue' },
  { to: '/work-orders', label: 'Work Orders' },
  { to: '/scheduling', label: 'Scheduling' },
];

const FINANCE = [
  { to: '/finance', label: 'Finance' },
  { to: '/reports', label: 'Reports' },
];

const FULL_GROUPS = [
  { label: 'Maintenance', items: MAINTENANCE },
  { label: 'Management', items: MANAGEMENT },
  { label: 'Finance & Insights', items: FINANCE },
];

export const GROUPS_BY_ROLE = {
  admin: FULL_GROUPS,
  manager: FULL_GROUPS,
  viewer: FULL_GROUPS,
  technician: [
    {
      label: 'Maintenance',
      items: [
        { to: '/my-tasks', label: 'My Tasks' },
        { to: '/work-orders', label: 'Work Orders' },
      ],
    },
    { label: 'Management', items: MANAGEMENT },
  ],
  inventory_finance: [
    {
      label: 'Management',
      items: [{ to: '/inventory', label: 'Inventory' }],
    },
    { label: 'Finance & Insights', items: FINANCE },
  ],
};

export function groupsForRole(role) {
  return GROUPS_BY_ROLE[role] ?? GROUPS_BY_ROLE.manager;
}

export function canSeeDashboard(role) {
  return role === 'manager' || role === 'admin' || role === 'viewer';
}

export function canSeeAdministration(role) {
  return role === 'admin' || role === 'viewer';
}

const ALL_ROLES = ['manager', 'admin', 'viewer', 'technician', 'inventory_finance'];

export const ROUTE_ROLES = {
  dashboard: ['manager', 'admin', 'viewer'],
  queue: ['manager', 'admin', 'viewer'],
  account: ALL_ROLES,
  workOrders: ALL_ROLES,
  myTasks: ['technician'],
  scheduling: ['manager', 'admin', 'viewer'],
  clients: ALL_ROLES,
  resources: ALL_ROLES,
  inventory: ALL_ROLES,
  finance: ['manager', 'inventory_finance', 'admin', 'viewer'],
  reports: ['manager', 'inventory_finance', 'admin', 'viewer'],
  administration: ['admin', 'viewer'],
};
