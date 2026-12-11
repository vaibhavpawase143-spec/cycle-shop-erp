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
import SuperAdminLoginPage from './pages/SuperAdminLoginPage';
import SuperAdminPage from './pages/SuperAdminPage';

function ProtectedRoute({ children }) {
  const { token, authLoading } = useAuth();
  const activeToken = token || getStoredToken();

  if (authLoading) {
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
  return children;
}

function SuperAdminRoute({ children }) {
  const token = localStorage.getItem('super_admin_token');
  if (!token) {
    return <Navigate to="/super-admin/login" replace />;
  }
  return children;
}

function CatchAllRoute() {
  const { token, authLoading } = useAuth();
  const activeToken = token || getStoredToken();
  if (authLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 gap-3 text-slate-600">
        <div className="w-8 h-8 border-2 border-[#0F3D91] border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium">Restoring CyclePro ERP session...</p>
      </div>
    );
  }
  return <Navigate to={activeToken ? '/dashboard' : '/login'} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterWizardPage />} />
      <Route path="/super-admin/login" element={<SuperAdminLoginPage />} />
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
