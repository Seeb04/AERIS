export const HOME_BY_ROLE = {
  manager: '/',
  admin: '/',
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

export const GROUPS_BY_ROLE = {
  admin: [
    { label: 'Maintenance', items: MAINTENANCE },
    { label: 'Management', items: MANAGEMENT },
    { label: 'Finance & Insights', items: FINANCE },
  ],
  manager: [
    { label: 'Maintenance', items: MAINTENANCE },
    { label: 'Management', items: MANAGEMENT },
    { label: 'Finance & Insights', items: FINANCE },
  ],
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
  return role === 'manager' || role === 'admin';
}

export function canSeeAdministration(role) {
  return role === 'admin';
}

const ALL_ROLES = ['manager', 'admin', 'technician', 'inventory_finance'];

export const ROUTE_ROLES = {
  dashboard: ['manager', 'admin'],
  queue: ['manager', 'admin'],
  account: ALL_ROLES,
  workOrders: ALL_ROLES,
  myTasks: ['technician'],
  scheduling: ['manager', 'admin'],
  clients: ALL_ROLES,
  resources: ALL_ROLES,
  inventory: ALL_ROLES,
  finance: ['manager', 'inventory_finance', 'admin'],
  reports: ['manager', 'inventory_finance', 'admin'],
  administration: ['admin'],
};
