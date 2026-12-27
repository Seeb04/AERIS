const MANAGER_ROLES = ['manager', 'admin'];
const INVENTORY_ROLES = ['manager', 'inventory_finance', 'admin'];

export function canManageRecords(role) {
  return MANAGER_ROLES.includes(role);
}

export function canManageInventory(role) {
  return INVENTORY_ROLES.includes(role);
}

export function canManageFinance(role) {
  return INVENTORY_ROLES.includes(role);
}

export function canAdvanceTask(role) {
  return role === 'technician' || MANAGER_ROLES.includes(role);
}

export function isReadOnly(role) {
  return role === 'viewer';
}
