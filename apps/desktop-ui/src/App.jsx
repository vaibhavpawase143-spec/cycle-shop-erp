import { Component } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { getStoredToken } from './utils/authStorage';
import LoginPage from './pages/LoginPage';
import RegisterWizardPage from './pages/RegisterWizardPage';
import DashboardPage from './pages/DashboardPage';
import FirmManagementPage from './pages/FirmManagementPage';
import StaffManagementPage from './pages/StaffManagementPage';
import MastersPage from './pages/MastersPage';
import PurchasesPage from './pages/PurchasesPage';
import StockPage from './pages/StockPage';
import SparePartsPage from './pages/SparePartsPage';
import SuppliersPage from './pages/SuppliersPage';
import CustomersPage from './pages/CustomersPage';
import SalesRegisterPage from './pages/SalesRegisterPage';
import PosBillingPage from './pages/PosBillingPage';
import QuotationsPage from './pages/QuotationsPage';
import InvoiceTemplatesPage from './pages/InvoiceTemplatesPage';
import LedgerPage from './pages/LedgerPage';
import GstAccountingPage from './pages/GstAccountingPage';
import ReportsPage from './pages/ReportsPage';
import SecurityBackupPage from './pages/SecurityBackupPage';
import SyncCenterPage from './pages/SyncCenterPage';
import LicensePage from './pages/LicensePage';
import SettingsPage from './pages/SettingsPage';
import ProfilePage from './pages/ProfilePage';
import HelpAndGuidePage from './pages/HelpAndGuidePage';
import SuperAdminPage from './pages/SuperAdminPage';
import NotFoundPage from './pages/NotFoundPage';

class WorkspaceErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || '' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-md w-full text-center space-y-3 shadow-lg">
            <h2 className="text-base font-bold text-slate-900">
              Something went wrong / काहीतरी चूक झाली
            </h2>
            <p className="text-xs text-slate-600">
              {this.state.message || 'An unexpected UI error occurred. Your session and data are safe.'}
            </p>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Retry / पुन्हा प्रयत्न करा
              </button>
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.history.pushState({}, '', '/dashboard');
                  window.dispatchEvent(new PopStateEvent('popstate'));
                }}
                className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                Go to Dashboard / डॅशबोर्डवर जा
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ProtectedRoute({ children }) {
  const { token, authUser, authLoading } = useAuth();
  const activeToken = token || getStoredToken();

  if (authLoading && !authUser) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 gap-3 text-slate-600">
        <div className="w-8 h-8 border-2 border-[#0F3D91] border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium">Restoring CyclePro ERP session...</p>
      </div>
    );
  }

  if (!activeToken) {
    return <Navigate to="/login" replace />;
  }
  return <WorkspaceErrorBoundary>{children}</WorkspaceErrorBoundary>;
}

function SuperAdminRoute({ children }) {
  const token = localStorage.getItem('super_admin_token');
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

function HomeRedirect() {
  const { token, authUser, authLoading } = useAuth();
  const activeToken = token || getStoredToken();

  if (authLoading && !authUser) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 gap-3 text-slate-600">
        <div className="w-8 h-8 border-2 border-[#0F3D91] border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium">Restoring CyclePro ERP session...</p>
      </div>
    );
  }

  return <Navigate to={activeToken ? '/dashboard' : '/login'} replace />;
}

function CatchAllRoute() {
  const { authLoading } = useAuth();
  if (authLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 gap-3 text-slate-600">
        <div className="w-8 h-8 border-2 border-[#0F3D91] border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium">Restoring CyclePro ERP session...</p>
      </div>
    );
  }
  return <NotFoundPage />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterWizardPage />} />
      <Route path="/super-admin/login" element={<Navigate to="/login" replace />} />
      <Route
        path="/super-admin"
        element={
          <SuperAdminRoute>
            <SuperAdminPage />
          </SuperAdminRoute>
        }
      />
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/firms"
        element={
          <ProtectedRoute>
            <FirmManagementPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/firms"
        element={
          <ProtectedRoute>
            <FirmManagementPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/staff"
        element={
          <ProtectedRoute>
            <StaffManagementPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/masters"
        element={
          <ProtectedRoute>
            <MastersPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/purchases"
        element={
          <ProtectedRoute>
            <PurchasesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/stock"
        element={
          <ProtectedRoute>
            <StockPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/suppliers"
        element={
          <ProtectedRoute>
            <SuppliersPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/customers"
        element={
          <ProtectedRoute>
            <CustomersPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/spare-parts"
        element={
          <ProtectedRoute>
            <SparePartsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/sales"
        element={
          <ProtectedRoute>
            <SalesRegisterPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/sales/new"
        element={
          <ProtectedRoute>
            <PosBillingPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/sales/edit/:id"
        element={
          <ProtectedRoute>
            <PosBillingPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/sales/quotations"
        element={
          <ProtectedRoute>
            <QuotationsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/sales/templates"
        element={
          <ProtectedRoute>
            <InvoiceTemplatesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/ledger"
        element={
          <ProtectedRoute>
            <LedgerPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/gst"
        element={
          <ProtectedRoute>
            <GstAccountingPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/reports"
        element={
          <ProtectedRoute>
            <ReportsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/security"
        element={
          <ProtectedRoute>
            <SecurityBackupPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/sync"
        element={
          <ProtectedRoute>
            <SyncCenterPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/license"
        element={
          <ProtectedRoute>
            <LicensePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute>
            <SettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <ProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/help"
        element={
          <ProtectedRoute>
            <HelpAndGuidePage />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<CatchAllRoute />} />
    </Routes>
  );
}
