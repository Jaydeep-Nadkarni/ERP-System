import {
  Activity, BarChart3, Bell, Boxes, ClipboardCheck, Database, Factory, FileSpreadsheet, LayoutDashboard, Server, Settings, ShoppingCart, Truck, Users, Warehouse, ScrollText, ShieldCheck, Sparkles, Share2,
} from 'lucide-react';

/** Sidebar definition. `perms` = any-of; items without permission are hidden (the API still enforces). */
export const NAV = [
  { section: 'Overview', items: [
    { to: '/', label: 'Overview', icon: LayoutDashboard, end: true, perms: ['dashboard.view'] },
    { to: '/sqpdcm', label: 'SQPDCM Board', icon: ShieldCheck, perms: ['analytics.view', 'production.view', 'quality.view'] },
  ] },
  { section: 'Departments', items: [
    { to: '/production', label: 'Production', icon: Factory, perms: ['production.view'] },
    { to: '/quality', label: 'Quality', icon: ClipboardCheck, perms: ['quality.view'] },
    { to: '/dispatch', label: 'Dispatch', icon: Truck, perms: ['dispatch.view'] },
    { to: '/purchase', label: 'Purchase', icon: ShoppingCart, perms: ['purchase.view', 'prices.view'] },
    { to: '/hr', label: 'HR', icon: Users, perms: ['hr.view'] },
    { to: '/store', label: 'Store', icon: Warehouse, perms: ['inventory.inward.create', 'inventory.consumption.create', 'inventory.view'] },
    { to: '/it', label: 'IT', icon: Server, perms: ['it.view'] },
  ] },
  { section: 'Operations', items: [
    { to: '/master-data', label: 'Master Data', icon: Database, perms: ['masters.view'] },
    { to: '/inventory', label: 'Inventory', icon: Boxes, perms: ['inventory.view'] },
    { to: '/purchase-orders', label: 'Purchase Orders', icon: ScrollText, perms: ['po.view'] },
  ] },
  { section: 'Insights', items: [
    { to: '/ai', label: 'AI Assistant', icon: Sparkles, perms: [] },
    { to: '/analytics', label: 'Analytics', icon: BarChart3, perms: ['analytics.view', 'production.view', 'quality.view', 'dispatch.view', 'purchase.view', 'inventory.view'] },
    { to: '/analytics/linkage', label: 'Linkage', icon: Share2, perms: ['analytics.view', 'production.view', 'quality.view', 'dispatch.view', 'inventory.view', 'po.view'] },
    { to: '/notifications', label: 'Notifications', icon: Bell, perms: [] },
    { to: '/reports', label: 'Reports', icon: FileSpreadsheet, perms: ['reports.view'] },
  ] },
  { section: 'System', items: [
    { to: '/admin', label: 'Administration', icon: Settings, perms: ['admin.users', 'admin.roles', 'admin.settings', 'audit.view', 'import.run'] },
  ] },
];

export const ActivityIcon = Activity;
