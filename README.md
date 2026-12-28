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

## Workflow rules

- **Work orders follow the work.** `draft → open` is manual. After that the status is derived from the tasks: any task in progress means `in_progress`; otherwise `scheduled` once every active task has a live approved booking; otherwise `open` (an order already `in_progress` never drops back to `open` when an unbooked task is added). `Complete work order` is manual and requires every task to be completed or cancelled. Draft and closed work orders cannot be scheduled.
- **One live booking per task.** An assignment is live only when its schedule and its assignment are both `approved` and the task is not completed or cancelled. Approving a new schedule supersedes only the replaced tasks; superseded, cancelled and completed assignments no longer block availability, workload, My Tasks or the calendar.
- **Tasks carry a window and structured qualification slots.** `windowStart`/`windowEnd` are optional but must be a pair, with the end after the start and at least as long as the task duration. At least one qualification slot is required. The task form shows a live assignment check (earliest feasible slot, eligible technicians and bays, part sufficiency) before saving; an infeasible check is a warning, not a block.
- **Timing is enforced server-side.** Every booking must last exactly the task duration, sit inside the requested window and start in the future. Rescheduling rejects tasks that are in progress. Availability is evaluated slot-by-slot over the task duration inside its window.
- **Bookings lock task requirements.** While a task has a live approved booking its timing, staffing, parts and new prerequisites are locked until the booking is rescheduled or cancelled.
- **Work starts only when booked.** Starting a task requires a live approved booking for it and is refused once the booked slot has ended; technicians can only start or progress their own assigned tasks. Progress is recorded with `PATCH /api/v1/tasks/:id/progress` (1–99%).
- **Parts follow active work.** Parts are reserved on schedule approval, issued only against active tasks and open work orders and never beyond the required quantity, and remaining reservations are released when a task completes or is cancelled.
- **Schedule task deep links.** `/scheduling?task=<id>&assign=1` opens the manual schedule dialog for that task (prefilled inside its window and exact duration); `&reschedule=1` opens the reschedule dialog for its live booking. A work order's `Generate proposal` link preselects that order.
- **Work-order activity.** Every work order has an activity feed (created, opened, tasks, schedules, parts, completion) served from the audit log, and technicians receive notifications when their bookings are assigned, moved or removed.
- **Viewer stays read-only.** The viewer role can read every screen and preview assignment feasibility, but every write is rejected by the API.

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
