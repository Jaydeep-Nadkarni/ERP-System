import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { CornerDownLeft, Keyboard, Search, Star } from 'lucide-react';
import { NAV, QUICK_ACTIONS } from '../../layouts/navigation';
import { useAuth } from '../../context/AuthContext';
import { usePrefs } from '../../context/PrefsContext';

/** Every page / action the user may open — the single source for the palette, pins and landing page. */
export function useDestinations() {
  const { can } = useAuth();
  const { meta } = usePrefs();
  return useMemo(() => {
    const pages = NAV.flatMap((s) => s.items.filter((i) => (!i.perms.length || can(...i.perms)) && !(meta.ai?.enabled === false && i.to === '/ai')).map((i) => ({ ...i, kind: 'page', group: s.section })));
    const actions = QUICK_ACTIONS.filter((a) => !a.perms.length || can(...a.perms)).map((a) => ({ ...a, kind: 'action', group: 'Quick actions' }));
    return [...pages, ...actions];
  }, [can, meta.ai?.enabled]);
}

const RECENT = 'erp.recent';
export function useRecentTracker() {
  const loc = useLocation();
  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem(RECENT) || '[]').filter((p) => p !== loc.pathname);
      localStorage.setItem(RECENT, JSON.stringify([loc.pathname, ...list].slice(0, 8)));
    } catch { /* ignore */ }
  }, [loc.pathname]);
}

const score = (text, q) => {
  const t = text.toLowerCase();
  if (t.startsWith(q)) return 3;
  if (t.split(/\s+/).some((w) => w.startsWith(q))) return 2;
  if (t.includes(q)) return 1;
  // initials: "po" → Purchase Orders
  const initials = t.split(/\s+/).map((w) => w[0]).join('');
  return initials.startsWith(q) ? 1 : 0;
};

export function CommandPalette({ open, onClose }) {
  const navigate = useNavigate();
  const all = useDestinations();
  const { prefs, setPref } = usePrefs();
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const input = useRef(null);
  const list = useRef(null);

  useEffect(() => { if (open) { setQ(''); setI(0); setTimeout(() => input.current?.focus(), 10); } }, [open]);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) {
      let recent = [];
      try { recent = JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { /* ignore */ }
      const pins = (prefs.pinned || []).map((to) => all.find((d) => d.to === to)).filter(Boolean).map((d) => ({ ...d, group: 'Pinned' }));
      const rec = recent.map((to) => all.find((d) => d.to === to && d.kind === 'page')).filter((d) => d && !pins.some((p) => p.to === d.to)).slice(0, 5).map((d) => ({ ...d, group: 'Recent' }));
      return [...pins, ...rec, ...all.filter((d) => d.kind === 'action')];
    }
    return all.map((d) => ({ d, s: Math.max(score(d.label, s) * 2, score(`${d.group} ${d.keywords || ''}`, s)) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.d);
  }, [q, all, prefs.pinned]);

  useEffect(() => { setI(0); }, [q]);
  useEffect(() => { list.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' }); }, [i]);

  const go = (d) => { onClose(); navigate(d.to); };
  const togglePin = (to) => { const p = prefs.pinned || []; setPref('pinned', p.includes(to) ? p.filter((x) => x !== to) : [...p, to]); };

  if (!open) return null;
  let lastGroup = null;
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-950/40 p-4 pt-[12vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 dark:border-slate-800">
          <Search className="size-4 text-slate-400" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Go to a page or do something…  (e.g. 'labour', 'new inspection')"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(x + 1, results.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
              else if (e.key === 'Enter' && results[i]) go(results[i]);
              else if (e.key === 'Escape') onClose();
            }} />
          <kbd className="rounded border border-slate-200 px-1.5 text-[10px] text-slate-400 dark:border-slate-700">Esc</kbd>
        </div>
        <ul ref={list} className="scroll-quiet max-h-[55vh] overflow-y-auto p-2">
          {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">Nothing matches “{q}”.</li>}
          {results.map((d, idx) => {
            const head = d.group !== lastGroup ? d.group : null;
            lastGroup = d.group;
            const Icon = d.icon;
            const pinned = (prefs.pinned || []).includes(d.to);
            return [
              head && <li key={`h-${head}-${idx}`} className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{head}</li>,
              <li key={`${d.kind}-${d.to}-${idx}`} data-i={idx}>
                <div role="button" tabIndex={-1} onMouseEnter={() => setI(idx)} onClick={() => go(d)}
                  className={clsx('group flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm', idx === i ? 'bg-brand-50 text-brand-900 dark:bg-brand-950/60 dark:text-brand-100' : 'text-slate-700 dark:text-slate-200')}>
                  {Icon && <Icon className="size-4 shrink-0 text-slate-400" />}
                  <span className="flex-1 truncate">{d.label}{d.kind === 'page' && d.group !== 'Pinned' && d.group !== 'Recent' ? '' : ''}</span>
                  {d.kind === 'page' && (
                    <button type="button" title={pinned ? 'Unpin from sidebar' : 'Pin to sidebar'} onClick={(e) => { e.stopPropagation(); togglePin(d.to); }}
                      className={clsx('rounded p-1', pinned ? 'text-amber-500' : 'text-slate-300 opacity-0 hover:text-amber-500 group-hover:opacity-100')}>
                      <Star className={clsx('size-3.5', pinned && 'fill-current')} />
                    </button>
                  )}
                  {idx === i && <CornerDownLeft className="size-3.5 text-slate-400" />}
                </div>
              </li>,
            ];
          })}
        </ul>
        <div className="flex items-center gap-4 border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400 dark:border-slate-800">
          <span>↑↓ move · Enter open · ★ pin to sidebar</span>
          <span className="ml-auto inline-flex items-center gap-1"><Keyboard className="size-3" />Press <b>?</b> for all shortcuts</span>
        </div>
      </div>
    </div>
  );
}

export const SHORTCUTS = [
  ['Ctrl + K', 'Open the command palette (go anywhere)'],
  ['/', 'Open the command palette'],
  ['?', 'Show this list'],
  ['g then d', 'Go to Dashboard'],
  ['g then p', 'Go to Production'],
  ['g then q', 'Go to Quality'],
  ['g then h', 'Go to HR'],
  ['g then c', 'Go to Compare periods'],
  ['g then s', 'Go to Settings'],
  ['In tables: drag / Shift / Ctrl + click', 'Select cells — sum, average, count, min, max appear below'],
  ['In tables: Ctrl + C', 'Copy the selected cells (pastes into Excel)'],
  ['In tables: Ctrl + A', 'Select every cell'],
  ['In tables: Shift + click a header', 'Add a second sort level'],
  ['Esc', 'Close a dialog / clear the selection'],
];

export function ShortcutsHelp({ open, onClose }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="mb-3 flex items-center gap-2 text-base font-semibold"><Keyboard className="size-4" />Keyboard shortcuts</h2>
        <table className="w-full text-sm">
          <tbody>
            {SHORTCUTS.map(([k, v]) => (
              <tr key={k} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                <td className="py-1.5 pr-4"><kbd className="whitespace-nowrap rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">{k}</kbd></td>
                <td className="py-1.5 text-slate-600 dark:text-slate-300">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const GO = { d: '/', p: '/production', q: '/quality', h: '/hr', c: '/analytics/compare', s: '/settings', i: '/inventory', a: '/analytics' };

/** Global keyboard shortcuts: Ctrl+K / "/" palette, "?" help, "g x" go-to. Ignored while typing. */
export function useGlobalShortcuts({ openPalette, openHelp }) {
  const navigate = useNavigate();
  useEffect(() => {
    let g = 0;
    const onKey = (e) => {
      const t = e.target;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); openPalette(); return; }
      if (e.key === '?') { e.preventDefault(); openHelp(); return; }
      if (e.key === 'g') { g = Date.now(); return; }
      if (g && Date.now() - g < 1200 && GO[e.key]) { e.preventDefault(); navigate(GO[e.key]); }
      g = 0;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, openPalette, openHelp]);
}
