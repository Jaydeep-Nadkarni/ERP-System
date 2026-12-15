import {
  ArrowLeftRight, Briefcase, CalendarCheck, ClipboardList, IndianRupee, PackagePlus, Target, FlaskConical, PlusCircle, Flame,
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
    { to: '/analytics/compare', label: 'Compare periods', icon: ArrowLeftRight, perms: ['analytics.view', 'production.view', 'quality.view', 'dispatch.view', 'purchase.view', 'finance.view'] },
    { to: '/analytics/linkage', label: 'Linkage', icon: Share2, perms: ['analytics.view', 'production.view', 'quality.view', 'dispatch.view', 'inventory.view', 'po.view'] },
    { to: '/notifications', label: 'Notifications', icon: Bell, perms: [] },
    { to: '/reports', label: 'Reports', icon: FileSpreadsheet, perms: ['reports.view'] },
  ] },
  { section: 'System', items: [
    { to: '/admin', label: 'Administration', icon: Settings, perms: ['admin.users', 'admin.roles', 'admin.settings', 'audit.view', 'import.run'] },
  ] },
];

/** Shortcuts shown in the command palette (Ctrl+K). Same any-of permission rule as the sidebar. */
export const QUICK_ACTIONS = [
  { to: '/production/entries', label: 'Production entries — add a heat', icon: Flame, perms: ['production.view'], keywords: 'new entry pour heat' },
  { to: '/production/targets', label: 'Monthly production targets', icon: Target, perms: ['production.view'] },
  { to: '/production/pending', label: 'Pending production (to make)', icon: Factory, perms: ['production.view'] },
  { to: '/quality/inspections', label: 'Quality inspection — record rejection', icon: FlaskConical, perms: ['quality.view'], keywords: 'new inspection reject defect' },
  { to: '/quality/analytics', label: 'Rejection analysis', icon: ClipboardCheck, perms: ['quality.view'] },
  { to: '/dispatch/new', label: 'New dispatch', icon: PlusCircle, perms: ['dispatch.view'], keywords: 'invoice send' },
  { to: '/store/inward', label: 'Material inward (GRN)', icon: PackagePlus, perms: ['inventory.inward.create', 'inventory.view'], keywords: 'grn receive bill' },
  { to: '/store/consumption', label: 'Heat-wise consumption', icon: Warehouse, perms: ['inventory.consumption.create', 'inventory.view'] },
  { to: '/inventory/closing-stock', label: 'Month-end closing stock', icon: Boxes, perms: ['inventory.view'] },
  { to: '/hr/attendance', label: 'Daily attendance', icon: CalendarCheck, perms: ['hr.attendance.manage'] },
  { to: '/hr/muster', label: 'Monthly muster', icon: ClipboardList, perms: ['hr.attendance.manage', 'hr.salary.view'] },
  { to: '/hr/staff', label: 'Office staff (white collar)', icon: Briefcase, perms: ['hr.view'], keywords: 'salary employee' },
  { to: '/hr/labour-cost', label: 'Labour cost', icon: IndianRupee, perms: ['hr.salary.view'], keywords: 'wages salary payroll' },
  { to: '/settings', label: 'My settings & theme', icon: Settings, perms: [], keywords: 'preferences customise theme' },
];

export const ActivityIcon = Activity;
