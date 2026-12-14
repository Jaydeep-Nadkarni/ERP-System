import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ShieldOff } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { AppLayout } from './layouts/AppLayout';
import { EmptyState, LoadingBlock, Spinner } from './components/ui/Feedback';
import Login from './pages/auth/Login';

const Overview = lazy(() => import('./pages/dashboard/Overview'));
const Sqpdcm = lazy(() => import('./pages/dashboard/Sqpdcm'));
const Production = lazy(() => import('./pages/production/Production'));
const Quality = lazy(() => import('./pages/quality/Quality'));
const Dispatch = lazy(() => import('./pages/dispatch/Dispatch'));
const Purchase = lazy(() => import('./pages/purchase/Purchase'));
const Hr = lazy(() => import('./pages/hr/Hr'));
const Store = lazy(() => import('./pages/store/Store'));
const AiAssistant = lazy(() => import('./pages/ai/AiAssistant'));
const Settings = lazy(() => import('./pages/settings/Settings'));
const It = lazy(() => import('./pages/it/It'));
const MasterData = lazy(() => import('./pages/masterData/MasterData'));
const Inventory = lazy(() => import('./pages/inventory/Inventory'));
const PurchaseOrders = lazy(() => import('./pages/purchaseOrders/PurchaseOrders'));
const Analytics = lazy(() => import('./pages/analytics/Analytics'));
const Notifications = lazy(() => import('./pages/notifications/Notifications'));
const Reports = lazy(() => import('./pages/reports/Reports'));
const Admin = lazy(() => import('./pages/administration/Admin'));

/** Hides a page the user lacks permission for. The API enforces the same rule. */
function Guard({ perms = [], children }) {
  const { can } = useAuth();
  if (perms.length && !can(...perms)) return <EmptyState icon={ShieldOff} title="You don't have access to this area" message="Ask your administrator if you need access." />;
  return children;
}

function Protected({ children }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="flex h-full items-center justify-center"><Spinner label="Loading…" /></div>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  return children;
}

const page = (el, perms) => <Guard perms={perms}><Suspense fallback={<LoadingBlock rows={8} />}>{el}</Suspense></Guard>;

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Protected><AppLayout /></Protected>}>
        <Route index element={page(<Overview />, ['dashboard.view'])} />
        <Route path="sqpdcm" element={page(<Sqpdcm />, ['analytics.view', 'production.view', 'quality.view'])} />
        <Route path="production/*" element={page(<Production />, ['production.view'])} />
        <Route path="quality/*" element={page(<Quality />, ['quality.view'])} />
        <Route path="dispatch/*" element={page(<Dispatch />, ['dispatch.view'])} />
        <Route path="purchase/*" element={page(<Purchase />, ['purchase.view', 'prices.view'])} />
        <Route path="hr/*" element={page(<Hr />, ['hr.view'])} />
        <Route path="store/*" element={page(<Store />, ['inventory.inward.create', 'inventory.consumption.create', 'inventory.view'])} />
        <Route path="it/*" element={page(<It />, ['it.view'])} />
        <Route path="master-data/*" element={page(<MasterData />, ['masters.view'])} />
        <Route path="inventory/*" element={page(<Inventory />, ['inventory.view'])} />
        <Route path="purchase-orders/*" element={page(<PurchaseOrders />, ['po.view'])} />
        <Route path="analytics/*" element={page(<Analytics />, [])} />
        <Route path="notifications" element={page(<Notifications />, [])} />
        <Route path="settings" element={page(<Settings />, [])} />
        <Route path="ai" element={page(<AiAssistant />, [])} />
        <Route path="reports" element={page(<Reports />, ['reports.view'])} />
        <Route path="admin/*" element={page(<Admin />, ['admin.users', 'admin.roles', 'admin.settings', 'audit.view', 'import.run'])} />
        <Route path="*" element={<EmptyState title="Page not found" message="The page you are looking for does not exist." />} />
      </Route>
    </Routes>
  );
}
