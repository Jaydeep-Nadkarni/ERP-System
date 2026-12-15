import clsx from 'clsx';
import { Check, Moon, Palette, Sun } from 'lucide-react';
import { PageHeader } from '../../components/ui/Layout';
import { COLOR_THEMES, useTheme } from '../../context/ThemeContext';

export default function Settings() {
  const { theme, setTheme, colorTheme, setColorTheme } = useTheme();
  return (
    <div className="space-y-5">
      <PageHeader title="Settings" subtitle="Personal display preferences — saved on this device" icon={Palette} />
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
      <section className="card">
        <div className="card-header"><h2 className="card-title">Appearance</h2></div>
        <div className="flex gap-3 p-4">
          {[{ id: 'light', label: 'Light', icon: Sun }, { id: 'dark', label: 'Dark', icon: Moon }].map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => setTheme(id)}
              className={clsx('flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium', theme === id ? 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-200' : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300')}>
              <Icon className="size-4" />{label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
