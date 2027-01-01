import { createBrowserRouter, Navigate } from 'react-router';
import { AppShell } from './layouts/AppShell.jsx';
import { RequireAuth, RequireRole, RequireApproved, PublicOnly, HomeRedirect } from './guards.jsx';
import { NotFound } from './pages.jsx';
import { RouteError } from './RouteError.jsx';
import { homeFor } from './navigation.js';
import {
  AuthLayout,
  LoginPage,
  RegisterPage,
  ForgotPasswordPage,
  ResetPasswordPage,
  AccountStatusPage,
  ConfirmEmailPage,
  PrivacyPage,
} from '../features/auth/index.js';
import {
  TenantBoxesPage,
  TenantAgendaPage,
  AdminBoxesPage,
  AdminAgendaPage,
} from '../features/agenda/index.js';
import { MyReservationsPage } from '../features/reservations/index.js';
import { MachinesPage } from '../features/machines/index.js';
import { RulesPage } from '../features/rules/index.js';
import { PaymentResultPage, SimulatedPaymentPage, AdminPaymentsPage } from '../features/payments/index.js';
import { TenantsPage } from '../features/tenants/index.js';
import { SummaryPage } from '../features/stats/index.js';
import { SettingsPage } from '../features/settings/index.js';
import { InvoicesPage } from '../features/invoices/index.js';

/*
 * Rutas.
 * /pago/resultado y /pago/simulado son las que usa la API en los links de Mercado Pago;
 * /restablecer es la del mail para cambiar la contraseña.
 */
export const routes = [
  {
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <HomeRedirect /> },
      {
        element: <AuthLayout />,
        children: [
          {
            element: <PublicOnly />,
            children: [
              { path: '/ingresar', element: <LoginPage /> },
              { path: '/registro', element: <RegisterPage /> },
              { path: '/recuperar', element: <ForgotPasswordPage /> },
            ],
          },
          { path: '/restablecer', element: <ResetPasswordPage homeFor={homeFor} /> },
          { path: '/confirmar', element: <ConfirmEmailPage homeFor={homeFor} /> },
          { path: '/privacidad', element: <PrivacyPage /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: '/cuenta', element: <AccountStatusPage homeFor={homeFor} /> },
              {
                element: <RequireRole role="tenant" />,
                children: [
                  {
                    element: <RequireApproved orSuspended />,
                    children: [
                      { path: '/mis-reservas', element: <MyReservationsPage /> },
                      { path: '/pago/resultado', element: <PaymentResultPage /> },
                      { path: '/pago/simulado', element: <SimulatedPaymentPage /> },
                    ],
                  },
                  {
                    element: <RequireApproved />,
                    children: [
                      { path: '/agenda', element: <TenantBoxesPage /> },
                      { path: '/agenda/:boxId', element: <TenantAgendaPage /> },
                      { path: '/equipos', element: <MachinesPage /> },
                      // Antes se llamaban máquinas: los enlaces viejos siguen andando.
                      { path: '/maquinas', element: <Navigate to="/equipos" replace /> },
                      { path: '/reglamento', element: <RulesPage /> },
                    ],
                  },
                ],
              },
              {
                path: '/admin',
                element: <RequireRole role="admin" />,
                children: [
                  { index: true, element: <Navigate to="/admin/agenda" replace /> },
                  { path: 'agenda', element: <AdminBoxesPage /> },
                  { path: 'agenda/:boxId', element: <AdminAgendaPage /> },
                  { path: 'pagos', element: <AdminPaymentsPage /> },
                  { path: 'profesionales', element: <TenantsPage /> },
                  // Antes se llamaba Inquilinos: los enlaces viejos siguen andando.
                  { path: 'inquilinos', element: <Navigate to="/admin/profesionales" replace /> },
                  { path: 'resumen', element: <SummaryPage /> },
                  { path: 'ajustes', element: <SettingsPage /> },
                  { path: 'facturacion', element: <InvoicesPage /> },
                ],
              },
            ],
          },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
