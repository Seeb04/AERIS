export const dashboardMetrics = [
  {
    label: 'Open work orders',
    value: '12',
    hint: '+3 this week',
    series: [4, 6, 5, 8, 7, 10, 12],
  },
  {
    label: 'Tasks awaiting slot',
    value: '7',
    hint: '2 with conflicts',
    series: [3, 4, 6, 5, 7, 6, 7],
  },
  {
    label: 'Unpaid invoices',
    value: '5',
    hint: 'Rs 486,000 outstanding',
    series: [2, 2, 3, 4, 4, 5, 5],
  },
  {
    label: 'Low-stock parts',
    value: '3',
    hint: 'Below reorder point',
    series: [1, 1, 2, 2, 3, 3, 3],
  },
];

export const upcomingWork = [
  {
    code: 'WO-1042',
    title: 'Routine inspection package',
    meta: 'PK-ABC · Northstar Aviation',
    time: 'Today 09:00–11:00',
    status: 'Approved',
    tone: 'approved',
  },
  {
    code: 'WO-1038',
    title: 'Electrical systems check',
    meta: 'AP-BQF · Indus Charter',
    time: 'Today 11:30–14:00',
    status: 'Approved',
    tone: 'approved',
  },
  {
    code: 'WO-1051',
    title: 'Cabin interior survey',
    meta: 'PK-NVA · Northstar Aviation',
    time: 'Tomorrow 08:00–10:30',
    status: 'Proposed',
    tone: 'proposed',
  },
  {
    code: 'WO-1044',
    title: 'Landing gear inspection',
    meta: 'AP-BQF · Indus Charter',
    time: 'Tomorrow 13:00–17:00',
    status: 'Requested',
    tone: 'requested',
  },
];

export const attentionItems = [
  {
    tone: 'conflict',
    title: 'Electrical technician unavailable',
    body: 'WO-1042 / T-02 needs an electrical-qualified technician. The only match is booked on WO-1038 at the requested time.',
    link: 'Open WO-1042',
  },
  {
    tone: 'conflict',
    title: 'Bay 2 occupied',
    body: 'WO-1044 / T-04 requests Bay 2 on 15 December. WO-1041 holds the bay until 12:00.',
    link: 'Review conflict',
  },
  {
    tone: 'info',
    title: 'Low stock: Seal Kit B',
    body: 'On hand 4, reserved 3. Two open tasks still need the part, so a shortage is likely.',
    link: 'Open inventory',
  },
];

export const workOrders = [
  {
    id: 'WO-1042',
    title: 'Routine inspection package',
    aircraft: 'PK-ABC',
    client: 'Northstar Aviation',
    status: 'Scheduled',
    tone: 'progress',
    alerts: 2,
    tasks: [
      {
        id: 'T-01',
        title: 'Initial assessment',
        status: 'Completed',
        tone: 'approved',
        note: 'No flagged conflict',
        window: '14 Dec, 08:00–09:00',
        staffing: '1 general',
        bay: 'Not required',
        prerequisite: 'None',
        parts: 'None',
        resource: [
          ['Technician team', 'Assigned: Bilal Ahmed'],
          ['Maintenance bay', 'Not required'],
          ['Parts', 'No requirement'],
        ],
        conflict: null,
      },
      {
        id: 'T-02',
        title: 'Electrical inspection',
        status: 'Awaiting slot',
        tone: 'conflict',
        note: 'Electrical technician booked on WO-1038',
        window: '14 Dec, 09:00–11:00',
        staffing: '1 electrical + 1 general',
        bay: 'Bay 1',
        prerequisite: 'T-01',
        parts: 'Seal Kit B ×3',
        resource: [
          ['Technician team', 'Electrical requirement unavailable'],
          ['Maintenance bay', 'Bay 1 available'],
          ['Parts', 'Check pending'],
        ],
        conflict:
          'The only electrical-qualified technician is booked by WO-1038 at the requested time.',
      },
      {
        id: 'T-03',
        title: 'Final review',
        status: 'Pending',
        tone: 'requested',
        note: 'Prerequisite T-02 pending',
        window: '14 Dec, 13:00–14:00',
        staffing: '1 general',
        bay: 'Not required',
        prerequisite: 'T-02',
        parts: 'None',
        resource: [
          ['Technician team', 'Available'],
          ['Maintenance bay', 'Not required'],
          ['Parts', 'No requirement'],
        ],
        conflict: null,
      },
      {
        id: 'T-04',
        title: 'Cabin inspection',
        status: 'Awaiting slot',
        tone: 'conflict',
        note: 'Bay 2 occupied by WO-1041',
        window: '15 Dec, 08:00–12:00',
        staffing: '2 general',
        bay: 'Bay 2',
        prerequisite: 'None',
        parts: 'None',
        resource: [
          ['Technician team', 'Available'],
          ['Maintenance bay', 'Bay 2 occupied until 12:00'],
          ['Parts', 'No requirement'],
        ],
        conflict: 'Bay 2 is held by WO-1041 until 12:00 on 15 December.',
      },
    ],
  },
  {
    id: 'WO-1038',
    title: 'Electrical systems check',
    aircraft: 'AP-BQF',
    client: 'Indus Charter',
    status: 'In progress',
    tone: 'progress',
    alerts: 0,
    tasks: [],
  },
  {
    id: 'WO-1051',
    title: 'Cabin interior survey',
    aircraft: 'PK-NVA',
    client: 'Northstar Aviation',
    status: 'Open',
    tone: 'requested',
    alerts: 0,
    tasks: [],
  },
  {
    id: 'WO-1044',
    title: 'Landing gear inspection',
    aircraft: 'AP-BQF',
    client: 'Indus Charter',
    status: 'Open',
    tone: 'requested',
    alerts: 1,
    tasks: [],
  },
];

export const clients = [
  {
    name: 'Northstar Aviation',
    type: 'Organization',
    contact: 'ops@northstar.example',
    aircraft: 3,
    work: 'WO-1042',
    status: 'Active',
    tone: 'approved',
  },
  {
    name: 'Indus Charter',
    type: 'Organization',
    contact: 'maintenance@indus.example',
    aircraft: 2,
    work: 'WO-1038',
    status: 'Active',
    tone: 'approved',
  },
  {
    name: 'Hamza Iqbal',
    type: 'Individual',
    contact: 'hamza.iqbal@example.com',
    aircraft: 1,
    work: '—',
    status: 'Active',
    tone: 'approved',
  },
];

export const aircraft = [
  { registration: 'PK-ABC', model: 'ATR 72-600', client: 'Northstar Aviation', status: 'In maintenance', tone: 'progress' },
  { registration: 'PK-NVA', model: 'Airbus A320-200', client: 'Northstar Aviation', status: 'Scheduled', tone: 'proposed' },
  { registration: 'AP-BQF', model: 'Boeing 737-800', client: 'Indus Charter', status: 'In maintenance', tone: 'progress' },
  { registration: 'AP-BSH', model: 'ATR 42-600', client: 'Indus Charter', status: 'Available', tone: 'approved' },
];

export const technicians = [
  { name: 'Ayesha Khan', code: 'TEC-01', qualifications: 'Electrical, General', availability: 'Booked until 14:00', tone: 'conflict', booking: 'WO-1038' },
  { name: 'Bilal Ahmed', code: 'TEC-02', qualifications: 'General, Structures', availability: 'Available', tone: 'approved', booking: '—' },
  { name: 'Sana Malik', code: 'TEC-03', qualifications: 'Avionics', availability: 'Off duty', tone: 'requested', booking: '—' },
  { name: 'Usman Raza', code: 'TEC-04', qualifications: 'General', availability: 'Available', tone: 'approved', booking: '—' },
];

export const bays = [
  { name: 'Bay 1', code: 'BAY-01', location: 'Hangar A', availability: 'Available', tone: 'approved', booking: '—' },
  { name: 'Bay 2', code: 'BAY-02', location: 'Hangar A', availability: 'Occupied until 12:00', tone: 'conflict', booking: 'WO-1041' },
  { name: 'Bay 3', code: 'BAY-03', location: 'Hangar B', availability: 'Available', tone: 'approved', booking: '—' },
];

export const parts = [
  { sku: 'P-205', name: 'Seal Kit B', location: 'Shelf B-01', onHand: 4, reserved: 3, available: 1, condition: 'Low stock', tone: 'conflict', demand: 'WO-1042 / T-02' },
  { sku: 'P-118', name: 'Hydraulic Filter', location: 'Shelf A-03', onHand: 12, reserved: 2, available: 10, condition: 'In stock', tone: 'approved', demand: '—' },
  { sku: 'P-402', name: 'Brake Assembly', location: 'Cage C-02', onHand: 0, reserved: 0, available: 0, condition: 'Out of stock', tone: 'overdue', demand: 'WO-1044 / T-03' },
  { sku: 'P-331', name: 'Cabin Panel Clip', location: 'Bin D-07', onHand: 48, reserved: 6, available: 42, condition: 'In stock', tone: 'approved', demand: '—' },
];

export const demand = [
  { workOrder: 'WO-1042', task: 'T-02', part: 'Seal Kit B', required: 3, reserved: 1, unresolved: 2, shortage: 'Potential shortage', tone: 'conflict' },
  { workOrder: 'WO-1044', task: 'T-03', part: 'Brake Assembly', required: 2, reserved: 0, unresolved: 2, shortage: 'Shortage', tone: 'overdue' },
  { workOrder: 'WO-1051', task: 'T-01', part: 'Cabin Panel Clip', required: 6, reserved: 6, unresolved: 0, shortage: 'Covered', tone: 'approved' },
];

export const invoices = [
  { number: 'INV-1001', client: 'Northstar Aviation', workOrder: 'WO-1032', due: '18 Dec 2026', total: 'Rs 48,000', outstanding: 'Rs 30,000', status: 'Partially paid', tone: 'partial' },
  { number: 'INV-1002', client: 'Indus Charter', workOrder: 'WO-1031', due: '10 Dec 2026', total: 'Rs 96,000', outstanding: 'Rs 96,000', status: 'Overdue', tone: 'overdue' },
  { number: 'INV-1003', client: 'Hamza Iqbal', workOrder: 'WO-1029', due: '22 Dec 2026', total: 'Rs 24,000', outstanding: 'Rs 0', status: 'Paid', tone: 'paid' },
  { number: 'INV-1004', client: 'Northstar Aviation', workOrder: 'WO-1038', due: '28 Dec 2026', total: 'Rs 62,000', outstanding: 'Rs 62,000', status: 'Unpaid', tone: 'unpaid' },
];

export const financeCounters = [
  { label: 'Paid', value: 8, tone: 'paid' },
  { label: 'Unpaid', value: 4, tone: 'unpaid' },
  { label: 'Partially paid', value: 3, tone: 'partial' },
  { label: 'Overdue', value: 2, tone: 'overdue' },
];

export const schedulingCapsules = [
  { day: 0, code: 'WO-1038', title: 'Electrical check', time: '09:00–11:00', tone: 'approved' },
  { day: 0, code: 'WO-1042', title: 'Initial assessment', time: '08:00–09:00', tone: 'approved' },
  { day: 1, code: 'WO-1051', title: 'Cabin survey', time: '08:00–10:30', tone: 'proposed' },
  { day: 1, code: 'WO-1044', title: 'Landing gear', time: '13:00–17:00', tone: 'requested' },
  { day: 2, code: 'WO-1042', title: 'Final review', time: '13:00–14:00', tone: 'requested' },
  { day: 3, code: 'WO-1038', title: 'Follow-up check', time: '10:00–12:00', tone: 'proposed' },
];

export const proposals = [
  { id: 'PROP-018', kind: 'Initial', tasks: 4, scheduled: 4, conflicts: 0, status: 'Proposed', tone: 'proposed', created: '12 Dec 10:14' },
  { id: 'PROP-017', kind: 'Repair', tasks: 2, scheduled: 2, conflicts: 0, status: 'Proposed', tone: 'proposed', created: '11 Dec 16:40' },
  { id: 'PROP-016', kind: 'Initial', tasks: 6, scheduled: 5, conflicts: 1, status: 'Rejected', tone: 'draft', created: '10 Dec 09:05' },
];

export const conflicts = [
  { task: 'WO-1042 / T-02', reason: 'Electrical technician booked by WO-1038', severity: 'Confirmed', tone: 'conflict' },
  { task: 'WO-1044 / T-04', reason: 'Bay 2 occupied by WO-1041 until 12:00', severity: 'Confirmed', tone: 'conflict' },
  { task: 'WO-1051 / T-02', reason: 'Prerequisite T-01 is not scheduled', severity: 'Dependency', tone: 'requested' },
];

export const reportRows = [
  { label: 'Northstar Aviation', invoiced: 'Rs 412,000', paid: 'Rs 336,000', outstanding: 'Rs 76,000', tone: 'approved' },
  { label: 'Indus Charter', invoiced: 'Rs 288,000', paid: 'Rs 192,000', outstanding: 'Rs 96,000', tone: 'overdue' },
  { label: 'Hamza Iqbal', invoiced: 'Rs 24,000', paid: 'Rs 24,000', outstanding: 'Rs 0', tone: 'approved' },
];

export const staff = [
  { name: 'Mariam Siddiqui', email: 'mariam@aeris.example', role: 'Administrator', status: 'Active', tone: 'approved', last: 'Today 08:12' },
  { name: 'Danish Qureshi', email: 'danish@aeris.example', role: 'MRO Manager', status: 'Active', tone: 'approved', last: 'Today 07:58' },
  { name: 'Ayesha Khan', email: 'ayesha@aeris.example', role: 'Technician', status: 'Active', tone: 'approved', last: 'Yesterday 17:20' },
  { name: 'Faisal Rauf', email: 'faisal@aeris.example', role: 'Inventory/Finance', status: 'Disabled', tone: 'draft', last: '4 Dec 11:02' },
];
