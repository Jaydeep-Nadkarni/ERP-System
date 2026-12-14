import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlertTriangle, BookOpen, Bot, ChevronDown, Database, Loader2, RotateCcw, SendHorizontal, ShieldCheck } from 'lucide-react';
import { get, post, errorMessage } from '../../services/api';
import { Markdown } from './Markdown';

const STORE = 'erp.ai.chat';

function Evidence({ items, sources }) {
  const [open, setOpen] = useState(false);
  if (!items?.length && !sources?.length) return null;
  return (
    <div className="mt-2">
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-brand-700 dark:hover:text-brand-300">
        <Database className="size-3" />{items.length ? `${items.length} database ${items.length === 1 ? 'query' : 'queries'}` : ''}{items.length && sources.length ? ' · ' : ''}{sources.length ? `${sources.length} document${sources.length > 1 ? 's' : ''}` : ''}
        <ChevronDown className={clsx('size-3 transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          {items.map((e, i) => (
            <div key={i} className="rounded-lg border border-slate-200 bg-slate-50/60 p-2 dark:border-slate-700 dark:bg-slate-900/60">
              {e.purpose && <div className="mb-1 text-[11px] font-medium text-slate-600 dark:text-slate-400">{e.purpose}</div>}
              <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[10.5px] text-slate-600 dark:text-slate-400">{e.sql}</pre>
              {e.error ? <div className="mt-1 text-[11px] text-rose-600">Failed: {e.error}</div> : (
                <div className="mt-1.5 max-h-48 overflow-auto rounded border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950">
                  <table className="w-full text-[11px]">
                    <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800"><tr>{e.columns.map((c) => <th key={c} className="px-2 py-1 text-left font-semibold">{c}</th>)}</tr></thead>
                    <tbody>{e.rows.slice(0, 50).map((r, ri) => <tr key={ri} className="border-t border-slate-100 dark:border-slate-800">{r.map((v, j) => <td key={j} className="whitespace-nowrap px-2 py-0.5 tabular">{v === null ? '—' : String(v)}</td>)}</tr>)}</tbody>
                  </table>
                  <div className="px-2 py-1 text-[10px] text-slate-400">{e.rowCount} row{e.rowCount === 1 ? '' : 's'}{e.truncated ? ' (limited to 200)' : ''}{e.rows.length > 50 ? ' · first 50 shown' : ''}</div>
                </div>
              )}
            </div>
          ))}
          {sources.map((s, i) => <div key={i} className="flex items-center gap-1 text-[11px] text-slate-500"><BookOpen className="size-3" />{s.source} › {s.heading}</div>)}
        </div>
      )}
    </div>
  );
}

function Message({ m }) {
  if (m.role === 'user') {
    return <div className="flex justify-end"><div className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-700 px-3.5 py-2 text-sm text-white dark:bg-brand-600">{m.content}</div></div>;
  }
  return (
    <div className="flex gap-2.5">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300"><Bot className="size-4" /></span>
      <div className="min-w-0 flex-1">
        {m.error ? <div className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{m.content}</div> : <Markdown text={m.content} />}
        {m.verification && !m.verification.ok && (
          <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            <AlertTriangle className="mt-px size-3.5 shrink-0" />Some figures ({m.verification.unverified.join(', ')}) could not be matched to the query results. Check them against the data below.
          </div>
        )}
        {m.verification?.ok && m.evidence?.some((e) => !e.error) && m.verification.checked > 0 && (
          <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400"><ShieldCheck className="size-3" />All {m.verification.checked} figures match the database results</div>
        )}
        <Evidence items={m.evidence || []} sources={m.sources || []} />
      </div>
    </div>
  );
}

export function ChatPanel({ compact = false }) {
  const [messages, setMessages] = useState(() => { try { return JSON.parse(sessionStorage.getItem(STORE)) || []; } catch { return []; } });
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);
  const status = useQuery({ queryKey: ['ai', 'status'], queryFn: () => get('/ai/status'), staleTime: 300000 });
  const suggestions = useQuery({ queryKey: ['ai', 'suggestions'], queryFn: () => get('/ai/suggestions'), staleTime: 300000 });

  useEffect(() => { sessionStorage.setItem(STORE, JSON.stringify(messages.slice(-30))); endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);

  const send = async (text) => {
    const q = (text ?? input).trim();
    if (!q || busy) return;
    setInput('');
    const history = messages.filter((m) => !m.error).slice(-8).map((m) => ({ role: m.role, content: m.content }));
    setMessages((ms) => [...ms, { role: 'user', content: q }]);
    setBusy(true);
    try {
      const r = await post('/ai/chat', { question: q, history });
      setMessages((ms) => [...ms, { role: 'assistant', content: r.answer, evidence: r.evidence, sources: r.sources, verification: r.verification }]);
    } catch (e) {
      setMessages((ms) => [...ms, { role: 'assistant', content: errorMessage(e), error: true }]);
    } finally { setBusy(false); }
  };

  const disabled = status.data && !status.data.enabled;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={clsx('min-h-0 flex-1 space-y-5 overflow-y-auto', compact ? 'p-4' : 'p-5')}>
        {!messages.length && (
          <div className="py-6 text-center">
            <span className="mx-auto flex size-11 items-center justify-center rounded-2xl bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300"><Bot className="size-6" /></span>
            <div className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">Ask about your plant data</div>
            <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">Answers come from live database queries limited to what your role can see. Every answer shows the exact queries and rows it used.</p>
            {disabled && <p className="mx-auto mt-3 max-w-sm rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">The AI assistant is not configured on the server.</p>}
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {(suggestions.data || []).map((s) => (
                <button key={s} type="button" disabled={disabled} onClick={() => send(s)} className="rounded-full border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-brand-950">{s}</button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => <Message key={i} m={m} />)}
        {busy && <div className="flex items-center gap-2 pl-9 text-xs text-slate-500"><Loader2 className="size-3.5 animate-spin" />Querying the database…</div>}
        <div ref={endRef} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="border-t border-slate-200 p-3 dark:border-slate-800">
        <div className="flex items-end gap-2">
          {messages.length > 0 && <button type="button" title="New conversation" onClick={() => setMessages([])} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"><RotateCcw className="size-4" /></button>}
          <textarea
            value={input} onChange={(e) => setInput(e.target.value)} rows={1} disabled={disabled}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
            placeholder="e.g. Pending dispatch by customer for overdue POs"
            className="input max-h-32 min-h-9 flex-1 resize-none py-2"
          />
          <button type="submit" disabled={busy || !input.trim() || disabled} className="flex size-9 items-center justify-center rounded-lg bg-brand-700 text-white hover:bg-brand-800 disabled:opacity-50 dark:bg-brand-500"><SendHorizontal className="size-4" /></button>
        </div>
        <div className="mt-1.5 text-center text-[10px] text-slate-400">AI can make mistakes — expand the queries to verify. Questions are logged in the audit trail.</div>
      </form>
    </div>
  );
}
