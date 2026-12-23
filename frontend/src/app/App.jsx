import { Route, Routes } from 'react-router-dom';

import AppShell from './AppShell.jsx';
import RequireRole from './RequireRole.jsx';
import { ROUTE_ROLES } from './navigation.js';
import AdministrationPage from '../features/administration/AdministrationPage.jsx';
import AccountPage from '../features/account/AccountPage.jsx';
import {
  ForgotPasswordPage,
  ResetPasswordPage,
  SignupPage,
  VerifyEmailPage,
} from '../features/auth/AuthPages.jsx';
import ClientsPage from '../features/clients/ClientsPage.jsx';
import DashboardPage from '../features/dashboard/DashboardPage.jsx';
import FinancePage from '../features/finance/FinancePage.jsx';
import InventoryPage from '../features/inventory/InventoryPage.jsx';
import LoginPage from '../features/auth/LoginPage.jsx';
import QueuePage from '../features/queue/QueuePage.jsx';
import ReportsPage from '../features/reports/ReportsPage.jsx';
import ResourcesPage from '../features/resources/ResourcesPage.jsx';
import SchedulingPage from '../features/scheduling/SchedulingPage.jsx';
import MyTasksPage from '../features/technician/MyTasksPage.jsx';
import WorkOrdersPage from '../features/work-orders/WorkOrdersPage.jsx';

function guard(roles, element) {
  return <RequireRole roles={roles}>{element}</RequireRole>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route element={<AppShell />}>
        <Route index element={guard(ROUTE_ROLES.dashboard, <DashboardPage />)} />
        <Route path="/queue" element={guard(ROUTE_ROLES.queue, <QueuePage />)} />
        <Route
          path="/account"
          element={guard(ROUTE_ROLES.account, <AccountPage />)}
        />
        <Route
          path="/work-orders"
          element={guard(ROUTE_ROLES.workOrders, <WorkOrdersPage />)}
        />
        <Route
          path="/work-orders/:workOrderId"
          element={guard(ROUTE_ROLES.workOrders, <WorkOrdersPage />)}
        />
        <Route
          path="/work-orders/:workOrderId/tasks/:taskId"
          element={guard(ROUTE_ROLES.workOrders, <WorkOrdersPage />)}
        />
        <Route path="/my-tasks" element={guard(ROUTE_ROLES.myTasks, <MyTasksPage />)} />
        <Route
          path="/scheduling"
          element={guard(ROUTE_ROLES.scheduling, <SchedulingPage />)}
        />
        <Route path="/clients" element={guard(ROUTE_ROLES.clients, <ClientsPage />)} />
        <Route path="/resources" element={guard(ROUTE_ROLES.resources, <ResourcesPage />)} />
        <Route
          path="/resources/:resourceId"
          element={guard(ROUTE_ROLES.resources, <ResourcesPage />)}
        />
        <Route path="/inventory" element={guard(ROUTE_ROLES.inventory, <InventoryPage />)} />
        <Route path="/finance" element={guard(ROUTE_ROLES.finance, <FinancePage />)} />
        <Route
          path="/finance/invoices/:invoiceId"
          element={guard(ROUTE_ROLES.finance, <FinancePage />)}
        />
        <Route path="/reports" element={guard(ROUTE_ROLES.reports, <ReportsPage />)} />
        <Route
          path="/administration"
          element={guard(ROUTE_ROLES.administration, <AdministrationPage />)}
        />
        <Route
          path="/administration/users/:userId"
          element={guard(ROUTE_ROLES.administration, <AdministrationPage />)}
        />
      </Route>
    </Routes>
  );
}
