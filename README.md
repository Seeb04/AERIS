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
backend/ Express API, domain modules, seed scripts
frontend/ React application and browser tests
solver/ Python CSP / A* scheduler and pytest suite
scripts/ Local MongoDB start/stop helpers
```

Detailed planning, UI inventory and design documents are kept in the workspace
`Documentation/` folder outside this repository.

## Roles

| Role | Home | Access |
| --- | --- | --- |
| Administrator | `/` | Full workspace, staff accounts and reference data |
| Viewer (read-only) | `/` | Reads everything an administrator sees; cannot make any change |
| MRO Manager | `/` | Operations, scheduling, finance and reports |
| Technician | `/my-tasks` | Assigned tasks and read-only operational records |
| Inventory/Finance | `/finance` | Inventory, finance and reports |

Navigation and mutation controls follow the same role matrix, while the API remains the
authority for access.

## Core workflows

- Client and aircraft directory with maintenance activity derived from work orders.
- Work orders, independently tracked tasks, prerequisites and resource-conflict warnings; new work orders can include optional inline tasks and open straight to their detail page.
- Resource availability, bookings, manual technician assignment and route-addressable records.
- Inventory receipts, issues, reservations, releases and movement history.
- Per-part purchase pricing: receipts reuse the part's stored price with an automatic quantity total, and issued parts are supplied to work orders at a 15% markup.
- CSP schedule proposals with approval revalidation and A* repair proposals.
- Task-first Assign staff flow with grouped pending tasks, manual scheduling and drag-to-reschedule on the calendar with confirmation, technician selection, bay selection and backend revalidation; Generate proposal stays available for bulk auto-scheduling.
- Itemized invoices, issue snapshots, partial payments, balances and PDF downloads.
- Maintenance, inventory, finance, workload and historical stock reporting.
- Staff administration with technician links, audit history and self-lockout protection.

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
