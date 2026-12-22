import clsx from 'clsx';
import { Check, Keyboard, LayoutDashboard, Moon, PanelLeft, Palette, RotateCcw, SlidersHorizontal, Sparkles, Star, Sun, Table2 } from 'lucide-react';
import { PageHeader, Segmented } from '../../components/ui/Layout';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Field';
import { Switch } from '../../components/ui/Switch';
import { COLOR_THEMES, useTheme } from '../../context/ThemeContext';
import { DEFAULT_PREFS, usePrefs } from '../../context/PrefsContext';
import { useDestinations, SHORTCUTS } from '../../components/ui/CommandPalette';
import { NAV } from '../../layouts/navigation';
import { useAuth } from '../../context/AuthContext';
import { FingerprintCard } from './FingerprintCard';

const Row = ({ title, hint, children }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3 last:border-0 dark:border-slate-800">
    <div className="min-w-0"><div className="text-sm font-medium text-slate-800 dark:text-slate-100">{title}</div>{hint && <div className="text-xs text-slate-500">{hint}</div>}</div>
    <div className="shrink-0">{children}</div>
  </div>
);

export default function Settings() {
  const { theme, setTheme, colorTheme, setColorTheme } = useTheme();
  const { prefs, setPref, setPrefs, meta } = usePrefs();
  const { can } = useAuth();
  const dest = useDestinations();
  const pages = dest.filter((d) => d.kind === 'page');
  const aiSystemOff = meta.ai?.enabled === false || meta.ai?.askButton === false;
  const togglePin = (to) => { const p = prefs.pinned || []; setPref('pinned', p.includes(to) ? p.filter((x) => x !== to) : [...p, to]); };
  const toggleHidden = (to, show) => { const h = prefs.sidebarHidden || []; setPref('sidebarHidden', show ? h.filter((x) => x !== to) : [...h, to]); };

  return (
    <div className="space-y-5">
      <PageHeader title="Settings" subtitle="Your personal preferences — saved on your account, so they follow you to any computer" icon={Palette}
        actions={<Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => setPrefs({ ...DEFAULT_PREFS })}>Reset my preferences</Button>} />

      <section className="card">
        <div className="card-header"><h2 className="card-title">Colour theme</h2></div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {COLOR_THEMES.map((t) => (
            <button key={t.id} type="button" onClick={() => setColorTheme(t.id)}
              className={clsx('flex items-center gap-3 rounded-xl border p-3 text-left transition', colorTheme === t.id ? 'border-brand-500 ring-3 ring-brand-500/20' : 'border-slate-200 hover:border-slate-300 dark:border-slate-700 dark:hover:border-slate-600')}>
              <span className="flex overflow-hidden rounded-lg ring-1 ring-black/5">
                {t.swatch.map((c) => <span key={c} className="h-10 w-6" style={{ background: c }} />)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">{t.name}</span>
                <span className="block text-xs text-slate-500">{t.note}</span>
              </span>
              {t.id === 'anjali' && <img src="/stickers/bow.svg" alt="" aria-hidden="true" className="sticker h-7 w-auto -rotate-12" />}
              {colorTheme === t.id && <Check className="size-4 text-brand-600 dark:text-brand-400" />}
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Look & feel" icon={SlidersHorizontal}>
          <Row title="Light or dark">
            <div className="flex gap-2">
              {[{ id: 'light', label: 'Light', icon: Sun }, { id: 'dark', label: 'Dark', icon: Moon }].map(({ id, label, icon: Icon }) => (
                <button key={id} type="button" onClick={() => setTheme(id)}
                  className={clsx('flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium', theme === id ? 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-200' : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300')}>
                  <Icon className="size-4" />{label}
                </button>
              ))}
            </div>
          </Row>
          <Row title="Text size" hint="Makes everything larger or smaller">
            <Segmented value={String(prefs.fontScale || 100)} onChange={(v) => setPref('fontScale', Number(v))} options={[{ value: '90', label: 'Small' }, { value: '100', label: 'Normal' }, { value: '110', label: 'Large' }, { value: '120', label: 'Extra large' }]} />
          </Row>
          <Row title="Spacing" hint="Compact fits more rows on the screen">
            <Segmented value={prefs.density} onChange={(v) => setPref('density', v)} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} />
          </Row>
          <Row title="Animations" hint="Turn off for a calmer, faster screen"><Switch checked={prefs.motion !== false} onChange={(v) => setPref('motion', v)} /></Row>
          <Row title="Stickers" hint="Cute stickers of the Anjali Pink theme"><Switch checked={prefs.stickers !== false} onChange={(v) => setPref('stickers', v)} disabled={colorTheme !== 'anjali'} /></Row>
          <Row title="Ask AI button" hint={aiSystemOff ? 'Switched off for everyone by the administrator' : 'The floating assistant button at the bottom right'}>
            <Switch checked={prefs.askAi !== false && !aiSystemOff} disabled={aiSystemOff} onChange={(v) => setPref('askAi', v)} />
          </Row>
        </Card>

        <Card title="Numbers, dates & tables" icon={Table2}>
          <Row title="Number style" hint={prefs.numberStyle === 'international' ? '1,234,567.89' : '12,34,567.89 (lakh / crore)'}>
            <Segmented value={prefs.numberStyle || 'indian'} onChange={(v) => setPref('numberStyle', v)} options={[{ value: 'indian', label: 'Indian' }, { value: 'international', label: 'International' }]} />
          </Row>
          <Row title="Date style">
            <Select className="h-8 w-44" value={prefs.dateFormat || 'DD MMM YYYY'} onChange={(e) => setPref('dateFormat', e.target.value)}
              options={[{ value: 'DD MMM YYYY', label: '15 Dec 2026' }, { value: 'DD/MM/YYYY', label: '15/12/2026' }, { value: 'DD-MM-YYYY', label: '15-12-2026' }, { value: 'YYYY-MM-DD', label: '2026-12-15' }]} />
          </Row>
          <Row title="Rows per page" hint="Default for long lists (each table can still change it)">
            <Select className="h-8 w-28" value={String(prefs.pageSize || 50)} onChange={(e) => setPref('pageSize', Number(e.target.value))} options={['25', '50', '100', '250', '500']} />
          </Row>
          <Row title="Open after sign-in" hint="Your landing page">
            <Select className="h-8 w-56" value={prefs.landing || '/'} onChange={(e) => setPref('landing', e.target.value)} options={pages.map((p) => ({ value: p.to, label: p.label }))} />
          </Row>
          {can('analytics.view') && (
            <Row title="Dashboard sections" hint="Show, hide and reorder from the Customise button on the Overview">
              <span className="inline-flex items-center gap-1 text-xs text-slate-500"><LayoutDashboard className="size-3.5" />{(prefs.dashboardHidden || []).length ? `${prefs.dashboardHidden.length} hidden` : 'All shown'}</span>
            </Row>
          )}
        </Card>

        <FingerprintCard />

        <Card title="Sidebar" subtitle="Pin the pages you use most; hide the ones you never open" icon={PanelLeft} noPad>
          <div className="max-h-[420px] overflow-y-auto">
            {NAV.map((sec) => {
              const items = pages.filter((p) => p.group === sec.section);
              if (!items.length) return null;
              return (
                <div key={sec.section}>
                  <div className="bg-slate-50 px-4 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/40">{sec.section}</div>
                  {items.map((p) => {
                    const Icon = p.icon; const pinned = (prefs.pinned || []).includes(p.to); const shown = !(prefs.sidebarHidden || []).includes(p.to);
                    return (
                      <div key={p.to} className="flex items-center gap-3 border-b border-slate-100 px-4 py-2 dark:border-slate-800">
                        <Icon className="size-4 text-slate-400" /><span className="flex-1 text-sm">{p.label}</span>
                        <button type="button" onClick={() => togglePin(p.to)} title={pinned ? 'Unpin' : 'Pin to top'} className={clsx('rounded p-1', pinned ? 'text-amber-500' : 'text-slate-300 hover:text-amber-500')}><Star className={clsx('size-4', pinned && 'fill-current')} /></button>
                        <Switch checked={shown} onChange={(v) => toggleHidden(p.to, v)} />
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </Card>

        <Card title="Keyboard shortcuts" icon={Keyboard} subtitle="Press Ctrl + K anywhere to jump to any page">
          <table className="w-full text-sm">
            <tbody>
              {SHORTCUTS.map(([k, v]) => (
                <tr key={k} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                  <td className="py-1.5 pr-4"><kbd className="whitespace-nowrap rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold dark:border-slate-700 dark:bg-slate-800">{k}</kbd></td>
                  <td className="py-1.5 text-slate-600 dark:text-slate-300">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 flex items-center gap-1 text-xs text-slate-500"><Sparkles className="size-3" />Tip: in any table, drag across numbers to see their sum — just like Excel.</p>
        </Card>
      </div>
    </div>
  );
}
