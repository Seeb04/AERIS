# AERIS

Aircraft maintenance, repair and overhaul administration prototype. AERIS combines a React
operations frontend, a Node/Express API, MongoDB, and a Python scheduling solver for CSP
allocation and A* repair planning.

The system is a fictional administrative prototype. It does not perform, certify or authorize
real aircraft maintenance.

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite, React Router, Livery design system |
| Backend | Node.js, Express, Mongoose, Zod, Argon2id |
| Database | MongoDB replica set or MongoDB Atlas |
| Solver | Python 3.11+ standard library, CSP and A* |
| Tests | Vitest, Supertest, pytest, Playwright |

## Repository layout

```
backend/                 Express API, domain modules, seed scripts
frontend/                React application and browser tests
solver/                  Python CSP / A* scheduler and pytest suite
design-system/           Earlier visual variant
design-system-livery/    Current AERIS visual reference
scripts/                 Local MongoDB start/stop helpers
```

Detailed planning, UI inventory and design documents are kept in the workspace
`Documentation/` folder outside this repository.

## Quick start

MongoDB must support multi-document transactions. Atlas replica sets do; a standalone local
MongoDB does not.

```powershell
cd backend
npm install
copy .env.example .env
# set MONGODB_URI and MONGODB_DB_NAME in .env
npm run seed:admin
npm run dev
```

The API listens on `http://localhost:4000/api/v1/health`.

```powershell
cd frontend
npm install
npm run dev
```

The frontend runs on `http://localhost:5173` and proxies `/api` to the backend.

### Demo data

```powershell
cd backend
npm run seed:demo -- --reset
```

### Local replica-set fallback

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start-local-mongo.ps1
```

Point `backend/.env` at `mongodb://127.0.0.1:27018/aeris_demo?replicaSet=rs0`, then run the
backend normally.

## Roles

| Role | Home | Access |
| --- | --- | --- |
| Administrator | `/` | Full workspace, staff accounts and reference data |
| MRO Manager | `/` | Operations, scheduling, finance and reports |
| Technician | `/my-tasks` | Assigned tasks and read-only operational records |
| Inventory/Finance | `/finance` | Inventory, finance and reports |

Navigation and mutation controls follow the same role matrix, while the API remains the
authority for access.

## Core workflows

- Client and aircraft directory with maintenance activity derived from work orders.
- Work orders, independently tracked tasks, prerequisites and resource-conflict warnings.
- Resource availability, bookings, manual technician assignment and route-addressable records.
- Inventory receipts, issues, reservations, releases and movement history.
- Per-part purchase pricing: receipts reuse the part's stored price with an automatic quantity total, and issued parts are supplied to work orders at a 15% markup.
- CSP schedule proposals with approval revalidation and A* repair proposals.
- Manual scheduling and drag-to-reschedule on the calendar with confirmation, technician selection, bay selection and backend revalidation.
- Itemized invoices, issue snapshots, partial payments, balances and PDF downloads.
- Maintenance, inventory, finance, workload and historical stock reporting.
- Staff administration with technician links, audit history and self-lockout protection.

## Testing

```powershell
cd solver
.\.venv\Scripts\python -m pytest

cd ..\backend
npm test

cd ..\frontend
npm test
npm run build
npm run test:e2e
```

Current verified totals:

- Solver: 34 passed
- Backend: 95 passed
- Frontend: 64 passed
- Playwright: 10 workflows passed

## Design

The frontend follows the AERIS Livery System: white and hangar-gray surfaces, a navy sidebar,
brass accents used sparingly, tabular numerals, and IBM Plex Mono for identifiers. The current
UI adds Archivo display type, a larger readability scale, a persistent light/dark theme toggle,
softer radii, layered depth and restrained interaction motion.

## Security

- Argon2id password hashing
- MongoDB-backed sessions
- CSRF double-submit tokens
- Role and record-level authorization
- Audit records for administrative and operational actions
- Server-side validation of all mutations
