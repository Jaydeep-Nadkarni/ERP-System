import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ArrowLeftRight, BarChart3, Boxes, ClipboardCheck, Factory, Share2, ShoppingCart, Target, Truck } from 'lucide-react';
import { LoadingBlock } from '../../components/ui/Feedback';
import { useAuth } from '../../context/AuthContext';
import { PageHeader, NavTabs } from '../../components/ui/Layout';
import { EmptyState } from '../../components/ui/Feedback';
import { ResourcePage } from '../../components/data/ResourcePage';
import { ProductionDashboard } from '../production/Production';
import { QualityDashboard } from '../quality/Quality';
import { DispatchDashboard } from '../dispatch/Dispatch';
import { PurchaseDashboard } from '../purchase/Purchase';
import { InventoryDashboard } from '../inventory/Inventory';
import { todayIso } from '../../utils/format';

const Linkage = lazy(() => import('./Linkage'));
const Compare = lazy(() => import('./Compare'));

export default function Analytics() {
  const { can } = useAuth();
  const any = (p) => can(p, 'analytics.view');
  const tabs = [
    any('production.view') && { to: 'production', label: 'Production', icon: Factory },
    any('quality.view') && { to: 'quality', label: 'Quality', icon: ClipboardCheck },
    any('dispatch.view') && { to: 'dispatch', label: 'Dispatch', icon: Truck },
    any('purchase.view') && { to: 'purchase', label: 'Purchase', icon: ShoppingCart },
    any('inventory.view') && { to: 'inventory', label: 'Inventory', icon: Boxes },
    (any('production.view') || any('quality.view') || any('dispatch.view') || any('purchase.view') || can('finance.view')) && { to: 'compare', label: 'Compare periods', icon: ArrowLeftRight },
    (any('production.view') || any('quality.view') || can('dispatch.view') || can('inventory.view') || can('po.view')) && { to: 'linkage', label: 'Linkage', icon: Share2 },
    can('kpi.manage') && { to: 'kpis', label: 'Management KPIs', icon: Target },
  ].filter(Boolean);
  if (!tabs.length) return <EmptyState title="No analytics available for your role" />;
  return (
    <>
      <PageHeader title="Analytics" subtitle="Interactive departmental analytics — every chart compares with the previous period and can be exported" icon={BarChart3} />
      <NavTabs items={tabs} />
      <Routes>
        <Route index element={<Navigate to={tabs[0].to} replace />} />
        <Route path="production" element={<ProductionDashboard />} />
        <Route path="quality" element={<QualityDashboard />} />
        <Route path="dispatch" element={<DispatchDashboard />} />
        <Route path="purchase" element={<PurchaseDashboard />} />
        <Route path="inventory" element={<InventoryDashboard />} />
        <Route path="compare" element={<Suspense fallback={<LoadingBlock />}><Compare /></Suspense>} />
        <Route path="linkage" element={<Suspense fallback={<LoadingBlock />}><Linkage /></Suspense>} />
        <Route path="kpis" element={<ResourcePage resource="management-kpis" rowLabel="KPI" newRowDefaults={{ periodStart: todayIso(), periodEnd: todayIso(), higherIsBetter: true }} columns={[
          { key: 'name', header: 'KPI', required: true, width: 200 }, { key: 'periodStart', header: 'From', type: 'date', required: true, width: 120 }, { key: 'periodEnd', header: 'To', type: 'date', required: true, width: 120 },
          { key: 'value', header: 'Value', type: 'number', required: true, width: 100 }, { key: 'target', header: 'Target', type: 'number', width: 100 }, { key: 'unit', header: 'Unit', width: 90 },
          { key: 'higherIsBetter', header: 'Higher is better', type: 'bool', width: 120 }, { key: 'notes', header: 'Notes', width: 240 },
        ]} />} />
      </Routes>
    </>
  );
}
