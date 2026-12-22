import { useCallback, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import clsx from 'clsx';
import { Bell, CheckCheck, ChevronsLeft, ChevronsRight, KeyRound, LogOut, Menu, Maximize2, Moon, Palette, Search, Sparkles, Star, Sun, Wifi, WifiOff, X } from 'lucide-react';
import { CommandPalette, ShortcutsHelp, useDestinations, useGlobalShortcuts, useRecentTracker } from '../components/ui/CommandPalette';
import { NAV } from './navigation';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSocketStatus } from '../context/SocketContext';
import { get, post } from '../services/api';
import { Modal } from '../components/ui/Modal';
import { PasskeyOffer } from '../components/ui/PasskeyOffer';
import { SeverityBadge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/Feedback';
import { ago } from '../utils/format';
import { ChangePasswordForm } from '../pages/auth/ChangePassword';
import { ChatPanel } from '../components/ai/ChatPanel';
import { usePrefs, useAskAiVisible } from '../context/PrefsContext';
import { Sticker, useStickers } from '../components/ui/Stickers';

function Brand({ collapsed }) {
  const cute = useStickers();
  return (
    <Link to="/" className={clsx('relative flex h-16 items-center', collapsed ? 'justify-center px-2' : 'px-4')} title="Mangesh Alloys ERP">
      {cute && <Sticker name="bow" size={collapsed ? 22 : 30} rotate={-18} className={clsx('absolute z-10', collapsed ? 'left-1 top-2' : 'left-2 top-1.5')} />}
      {collapsed
        ? <img src="/logo-mark-light.png" alt="Mangesh Alloys" className="h-9 w-auto" />
        : <img src="/logo-light.png" alt="Mangesh Alloys" className="h-11 w-auto" />}
    </Link>
  );
}

function SidebarStickers({ collapsed }) {
  if (!useStickers()) return null;
  if (collapsed) return <div className="flex justify-center py-2"><Sticker name="heart" size={26} motion="float" /></div>;
  return (
    <div className="relative mx-3 mb-2 h-24 overflow-hidden rounded-2xl bg-white/10 ring-1 ring-white/10" aria-hidden="true">
      <Sticker name="cloud" size={58} rotate={-4} motion="float" className="absolute left-2 top-2" />
      <Sticker name="sparkle" size={20} rotate={10} motion="float" className="absolute left-24 top-3" style={{ animationDelay: '0.8s' }} />
      <Sticker name="heart" size={22} rotate={-14} motion="float" className="absolute bottom-3 left-20" style={{ animationDelay: '1.6s' }} />
      <Sticker name="bunny" size={66} rotate={6} motion="wiggle" className="absolute -bottom-2 right-2" />
    </div>
  );
}

function Sidebar({ collapsed, onNavigate }) {
  const { can } = useAuth();
  const { meta } = usePrefs();
  const { prefs } = usePrefs();
  const dest = useDestinations();
  const aiOff = meta.ai?.enabled === false;
  const hidden = prefs.sidebarHidden || [];
  const pinned = (prefs.pinned || []).map((to) => dest.find((d) => d.to === to)).filter(Boolean);
  const sections = [...(pinned.length ? [{ section: 'Pinned', items: pinned.map((p) => ({ ...p, end: true, perms: [] })) }] : []), ...NAV];
  return (
    <nav className="scroll-quiet sidebar-scroll flex-1 overflow-y-auto px-2 pb-4">
      {sections.map((sec) => {
        const items = sec.items.filter((i) => (!i.perms.length || can(...i.perms)) && !(aiOff && i.to === '/ai') && (sec.section === 'Pinned' || !hidden.includes(i.to)));
        if (!items.length) return null;
        return (
          <div key={sec.section} className="mt-4">
            {!collapsed && <div className="mb-1 flex items-center gap-1 px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-brand-300/60">{sec.section === 'Pinned' && <Star className="size-3 fill-current" />}{sec.section}</div>}
            {items.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} onClick={onNavigate} title={collapsed ? label : undefined}
                className={({ isActive }) => clsx('group mb-0.5 flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition',
                  isActive ? 'bg-white/10 text-white shadow-[inset_2px_0_0_var(--color-molten-500)]' : 'text-brand-100/75 hover:bg-white/5 hover:text-white', collapsed && 'justify-center px-0')}>
                <Icon className="size-4 shrink-0" />
                {!collapsed && <span className="truncate">{label}</span>}
              </NavLink>
            ))}
          </div>
        );
      })}
    </nav>
  );
}

function NotificationPanel({ open, onClose }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['notifications', 'panel'], queryFn: () => get('/notifications', { pageSize: 25 }), enabled: open });
  const readAll = useMutation({ mutationFn: () => post('/notifications/read-all'), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const read = useMutation({ mutationFn: (ids) => post('/notifications/read', { ids }), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  return (
    <Modal open={open} onClose={onClose} side size="sm" title="Notifications" subtitle={q.data ? `${q.data.unread} unread` : undefined}>
      <div className="-mx-5 -my-4">
        <div className="flex justify-between border-b border-slate-100 px-5 py-2 dark:border-slate-800">
          <button type="button" className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-300" onClick={() => { onClose(); navigate('/notifications'); }}>Open alert centre</button>
          <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300" onClick={() => readAll.mutate()}><CheckCheck className="size-3.5" />Mark all read</button>
        </div>
        {q.data?.data?.length === 0 && <EmptyState icon={Bell} title="You're all caught up" />}
        <ul className="divide-soft">
          {q.data?.data?.map((n) => (
            <li key={n.id} className={clsx('cursor-pointer px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50', !n.readAt && 'bg-brand-50/40 dark:bg-brand-950/20')}
              onClick={() => { if (!n.readAt) read.mutate([n.id]); if (n.link) { onClose(); navigate(n.link); } }}>
              <div className="flex items-start justify-between gap-2">
                <p className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">{n.title}</p>
                <SeverityBadge severity={n.severity} />
              </div>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{n.message}</p>
              <p className="mt-1 text-[11px] text-slate-400">{n.category} · {ago(n.createdAt)}</p>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const { connected } = useSocketStatus();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('erp.nav') === 'collapsed');
  const [mobile, setMobile] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const unread = useQuery({ queryKey: ['notifications', 'count'], queryFn: () => get('/notifications', { pageSize: 1, unread: 'true' }), refetchInterval: 120000 });
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  useRecentTracker();
  useGlobalShortcuts({ openPalette: useCallback(() => setPalette(true), []), openHelp: useCallback(() => setHelp(true), []) });
  const toggleCollapsed = () => { localStorage.setItem('erp.nav', collapsed ? 'open' : 'collapsed'); setCollapsed(!collapsed); };

  return (
    <div className="flex h-full">
      {/* desktop sidebar */}
      <aside className={clsx('hidden shrink-0 flex-col bg-[var(--sidebar)] transition-[width] duration-200 lg:flex dark:bg-[var(--sidebar-dark)]', collapsed ? 'w-16' : 'w-60')}>
        <Brand collapsed={collapsed} />
        <Sidebar collapsed={collapsed} />
        <SidebarStickers collapsed={collapsed} />
        <button type="button" onClick={toggleCollapsed} className="flex h-10 items-center justify-center gap-2 border-t border-white/5 text-xs text-brand-200/60 hover:text-white">
          {collapsed ? <ChevronsRight className="size-4" /> : <><ChevronsLeft className="size-4" />Collapse</>}
        </button>
      </aside>
      {/* mobile sidebar */}
      {mobile && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/50" onClick={() => setMobile(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-[var(--sidebar)] dark:bg-[var(--sidebar-dark)]">
            <div className="flex items-center justify-between pr-2"><Brand /><button type="button" onClick={() => setMobile(false)} className="p-2 text-brand-200"><X className="size-5" /></button></div>
            <Sidebar onNavigate={() => setMobile(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative z-30 flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 bg-white/80 px-4 backdrop-blur dark:border-slate-800 dark:bg-slate-900/80">
          <button type="button" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setMobile(true)}><Menu className="size-5" /></button>
          <div className="hidden min-w-0 items-center gap-2 text-xs text-slate-500 sm:flex">
            <span className="font-medium text-slate-700 dark:text-slate-300">{user?.department?.name || 'All departments'}</span>
            <span className="text-slate-300">·</span>
            <span>{user?.role?.name}</span>
          </div>
          <button type="button" onClick={() => setPalette(true)} className="ml-auto hidden h-8 w-64 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-400 hover:border-slate-300 md:flex dark:border-slate-700 dark:bg-slate-800/60">
            <Search className="size-3.5" /><span className="flex-1 text-left">Go to…</span><kbd className="rounded border border-slate-200 bg-white px-1 text-[10px] dark:border-slate-600 dark:bg-slate-900">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-1 md:ml-0">
            <span title={connected ? 'Live updates connected' : 'Live updates disconnected — data refreshes on navigation'} className={clsx('mr-1 hidden items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium sm:inline-flex', connected ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400' : 'bg-slate-100 text-slate-500 dark:bg-slate-800')}>
              {connected ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}{connected ? 'Live' : 'Offline'}
            </span>
            <button type="button" onClick={toggle} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white" title="Toggle dark mode">
              {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
            <button type="button" onClick={() => setNotifOpen(true)} className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white" title="Notifications">
              <Bell className="size-4" />
              {unread.data?.unread > 0 && <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">{unread.data.unread > 99 ? '99+' : unread.data.unread}</span>}
            </button>
            <div className="relative ml-1">
              <button type="button" onClick={() => setMenu((m) => !m)} className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-2 hover:bg-slate-100 dark:hover:bg-slate-800">
                <span className="flex size-7 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-800 dark:bg-brand-900 dark:text-brand-200">{user?.fullName?.split(' ').map((s) => s[0]).slice(0, 2).join('')}</span>
                <span className="hidden text-left text-xs leading-tight md:block"><span className="block font-semibold text-slate-800 dark:text-slate-100">{user?.fullName}</span><span className="text-slate-500">{user?.username}</span></span>
              </button>
              {menu && (
                <div className="absolute right-0 z-30 mt-1 w-52 rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-slate-900" onMouseLeave={() => setMenu(false)}>
                  <button type="button" onClick={() => { setMenu(false); setPwOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"><KeyRound className="size-4" />Change password</button>
                  <button type="button" onClick={() => { setMenu(false); navigate('/settings'); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"><Palette className="size-4" />Settings &amp; theme</button>
                  <button type="button" onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"><LogOut className="size-4" />Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <DemoBanner />
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1600px] px-4 py-5 sm:px-6">
            <Outlet />
          </div>
        </main>
      </div>
      <NotificationPanel open={notifOpen} onClose={() => setNotifOpen(false)} />
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      <ShortcutsHelp open={help} onClose={() => setHelp(false)} />
      <AiLauncher />
      <PasskeyOffer />
      <Modal open={pwOpen || !!user?.mustChangePassword} onClose={() => !user?.mustChangePassword && setPwOpen(false)} title="Change password" size="sm" subtitle={user?.mustChangePassword ? 'Your password must be changed before continuing.' : undefined}>
        <ChangePasswordForm onDone={() => setPwOpen(false)} />
      </Modal>
    </div>
  );
}

function DemoBanner() {
  const q = useQuery({ queryKey: ['meta', 'info'], queryFn: () => get('/meta'), staleTime: 600000, retry: false });
  if (!q.data?.demoData) return null;
  return <div className="shrink-0 bg-molten-50 px-4 py-1 text-center text-[11px] font-medium text-molten-700 dark:bg-molten-700/20 dark:text-molten-400">Development / demo data — all customers, vendors, items and employees shown are fictional.</div>;
}

/** Floating AI assistant available on every page (hidden on the full AI page). */
function AiLauncher() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const visible = useAskAiVisible();
  if (pathname.startsWith('/ai') || !visible) return null;
  return (
    <>
      {!open && (
        <button type="button" onClick={() => setOpen(true)} title="Ask the AI assistant"
          className="fixed bottom-5 right-5 z-30 flex items-center gap-2 rounded-full bg-brand-700 py-2.5 pl-3 pr-4 text-sm font-medium text-white shadow-lg shadow-brand-900/25 ring-1 ring-white/10 transition hover:bg-brand-800 dark:bg-brand-600">
          <Sparkles className="size-4 text-molten-400" />Ask AI
        </button>
      )}
      {open && (
        <div className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><Sparkles className="size-4 text-brand-600 dark:text-brand-400" />AI Assistant</div>
            <div className="flex items-center gap-1">
              <button type="button" title="Open full page" onClick={() => { setOpen(false); navigate('/ai'); }} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><Maximize2 className="size-4" /></button>
              <button type="button" title="Close" onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="size-4" /></button>
            </div>
          </div>
          <div className="min-h-0 flex-1"><ChatPanel compact /></div>
        </div>
      )}
    </>
  );
}
