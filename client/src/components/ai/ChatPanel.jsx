import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { AlertTriangle, BookOpen, Bot, Check, ChevronDown, Copy, Database, Download, History, Loader2, MessageSquarePlus, Pencil, RefreshCw, Search, SendHorizontal, ShieldCheck, Square, Trash2, X } from 'lucide-react';
import { api, get, errorMessage } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { Markdown } from './Markdown';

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

/* ───────────── saved conversations (per user, on this device) ───────────── */
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const titleOf = (msgs) => { const f = msgs.find((m) => m.role === 'user'); return f ? (f.content.length > 48 ? `${f.content.slice(0, 48)}…` : f.content) : 'New chat'; };

function useChats() {
  const { user } = useAuth();
  const key = `erp.ai.chats.${user?.id || 'anon'}`;
  const [state, setState] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved?.chats?.length) return saved;
      const old = JSON.parse(sessionStorage.getItem('erp.ai.chat') || '[]'); // earlier single-chat storage
      const c = { id: newId(), title: titleOf(old), messages: old, updatedAt: Date.now() };
      return { chats: [c], activeId: c.id };
    } catch { const c = { id: newId(), title: 'New chat', messages: [], updatedAt: Date.now() }; return { chats: [c], activeId: c.id }; }
  });
  useEffect(() => {
    const trimmed = { ...state, chats: state.chats.slice(0, 40).map((c) => ({ ...c, messages: c.messages.slice(-60) })) };
    try { localStorage.setItem(key, JSON.stringify(trimmed)); } catch { /* storage full — keep in memory */ }
  }, [state, key]);
  const active = state.chats.find((c) => c.id === state.activeId) || state.chats[0];
  const setMessages = useCallback((fn) => setState((st) => ({
    ...st,
    chats: st.chats.map((c) => {
      if (c.id !== st.activeId) return c;
      const messages = typeof fn === 'function' ? fn(c.messages) : fn;
      return { ...c, messages, title: c.renamed ? c.title : titleOf(messages), updatedAt: Date.now() };
    }).sort((a, b) => b.updatedAt - a.updatedAt),
  })), []);
  const newChat = () => setState((st) => {
    const cur = st.chats.find((c) => c.id === st.activeId);
    if (cur && !cur.messages.length) return st; // already on an empty chat
    const c = { id: newId(), title: 'New chat', messages: [], updatedAt: Date.now() };
    return { chats: [c, ...st.chats], activeId: c.id };
  });
  const open = (id) => setState((st) => ({ ...st, activeId: id }));
  const rename = (id, title) => setState((st) => ({ ...st, chats: st.chats.map((c) => (c.id === id ? { ...c, title: title.trim() || c.title, renamed: true } : c)) }));
  const remove = (id) => setState((st) => {
    const chats = st.chats.filter((c) => c.id !== id);
    if (!chats.length) { const c = { id: newId(), title: 'New chat', messages: [], updatedAt: Date.now() }; return { chats: [c], activeId: c.id }; }
    return { chats, activeId: st.activeId === id ? chats[0].id : st.activeId };
  });
  const clearAll = () => { const c = { id: newId(), title: 'New chat', messages: [], updatedAt: Date.now() }; setState({ chats: [c], activeId: c.id }); };
  return { chats: state.chats, active, messages: active.messages, setMessages, newChat, open, rename, remove, clearAll };
}

/* ───────────── one message ───────────── */
const ActBtn = ({ title, onClick, icon: Icon, danger, disabled }) => (
  <button type="button" title={title} aria-label={title} disabled={disabled} onClick={onClick}
    className={clsx('rounded-md p-1 text-slate-400 transition hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800', danger ? 'hover:text-rose-600' : 'hover:text-slate-700 dark:hover:text-slate-200')}>
    <Icon className="size-3.5" />
  </button>
);

function useCopy() {
  const [done, setDone] = useState(false);
  return [done, (text) => { navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }); }];
}

function Message({ m, busy, onEdit, onResend, onDelete, onRegenerate, editing, setEditing }) {
  const [copied, copy] = useCopy();
  const [draft, setDraft] = useState(m.content);
  useEffect(() => { if (editing) setDraft(m.content); }, [editing, m.content]);
  const time = m.at ? dayjs(m.at).format('DD MMM, HH:mm') : '';

  if (m.role === 'user') {
    if (editing) {
      return (
        <div className="flex justify-end">
          <div className="w-full max-w-[85%] rounded-2xl border border-brand-300 bg-white p-2 dark:border-brand-700 dark:bg-slate-900">
            <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} rows={Math.min(8, Math.max(2, draft.split('\n').length))}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (draft.trim()) onEdit(draft.trim()); } if (e.key === 'Escape') setEditing(false); }}
              className="w-full resize-none bg-transparent px-1.5 py-1 text-sm outline-none" />
            <div className="flex items-center justify-end gap-2 pt-1">
              <span className="mr-auto pl-1 text-[10px] text-slate-400">Answers after this question will be replaced</span>
              <button type="button" onClick={() => setEditing(false)} className="rounded-lg px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">Cancel</button>
              <button type="button" disabled={!draft.trim() || busy} onClick={() => onEdit(draft.trim())} className="rounded-lg bg-brand-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50 dark:bg-brand-500">Save &amp; send</button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="group flex flex-col items-end">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-brand-700 px-3.5 py-2 text-sm text-white dark:bg-brand-600">{m.content}</div>
        <div className="mt-0.5 flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
          {time && <span className="mr-1 text-[10px] text-slate-400">{time}{m.edited ? ' · edited' : ''}</span>}
          <ActBtn title={copied ? 'Copied' : 'Copy'} icon={copied ? Check : Copy} onClick={() => copy(m.content)} />
          <ActBtn title="Edit" icon={Pencil} disabled={busy} onClick={() => setEditing(true)} />
          <ActBtn title="Send again" icon={RefreshCw} disabled={busy} onClick={onResend} />
          <ActBtn title="Delete question and its answer" icon={Trash2} danger disabled={busy} onClick={onDelete} />
        </div>
      </div>
    );
  }
  return (
    <div className="group flex gap-2.5">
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
        <div className="mt-1 flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
          <ActBtn title={copied ? 'Copied' : 'Copy answer'} icon={copied ? Check : Copy} onClick={() => copy(m.content)} />
          <ActBtn title="Regenerate this answer" icon={RefreshCw} disabled={busy} onClick={onRegenerate} />
          <ActBtn title="Delete this answer" icon={Trash2} danger disabled={busy} onClick={onDelete} />
          {time && <span className="ml-1 text-[10px] text-slate-400">{time}{m.regenerated ? ' · regenerated' : ''}</span>}
        </div>
      </div>
    </div>
  );
}

/* ───────────── conversation list ───────────── */
function ChatList({ chats, activeId, onOpen, onNew, onRename, onDelete, onClose, className }) {
  const [q, setQ] = useState('');
  const [editId, setEditId] = useState(null);
  const [name, setName] = useState('');
  const [confirmId, setConfirmId] = useState(null);
  const list = chats.filter((c) => !q || c.title.toLowerCase().includes(q.toLowerCase()) || c.messages.some((m) => m.content.toLowerCase().includes(q.toLowerCase())));
  const groupOf = (t) => { const d = dayjs(t); if (d.isSame(dayjs(), 'day')) return 'Today'; if (d.isSame(dayjs().subtract(1, 'day'), 'day')) return 'Yesterday'; if (d.isAfter(dayjs().subtract(7, 'day'))) return 'Last 7 days'; return 'Older'; };
  let last = null;
  return (
    <div className={clsx('flex min-h-0 flex-col', className)}>
      <div className="flex items-center gap-2 p-3">
        <button type="button" onClick={onNew} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand-700 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-800 dark:bg-brand-500"><MessageSquarePlus className="size-4" />New chat</button>
        {onClose && <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="size-4" /></button>}
      </div>
      <div className="relative px-3 pb-2">
        <Search className="pointer-events-none absolute left-5 top-2 size-3.5 text-slate-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" className="input h-8 pl-7 text-xs" />
      </div>
      <ul className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {list.map((c) => {
          const g = groupOf(c.updatedAt); const head = g !== last ? g : null; last = g;
          return [
            head && <li key={`g-${g}`} className="px-2 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{g}</li>,
            <li key={c.id} className={clsx('group relative mb-0.5 rounded-lg', c.id === activeId ? 'bg-brand-50 dark:bg-brand-950/60' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60')}>
              {editId === c.id ? (
                <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={() => { onRename(c.id, name); setEditId(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { onRename(c.id, name); setEditId(null); } if (e.key === 'Escape') setEditId(null); }} className="input h-8 text-xs" />
              ) : confirmId === c.id ? (
                <div className="flex items-center gap-1 px-2 py-1.5 text-xs">
                  <span className="flex-1 text-rose-600">Delete this chat?</span>
                  <button type="button" onClick={() => { onDelete(c.id); setConfirmId(null); }} className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white">Delete</button>
                  <button type="button" onClick={() => setConfirmId(null)} className="rounded px-2 py-0.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">Keep</button>
                </div>
              ) : (
                <>
                  <button type="button" onClick={() => onOpen(c.id)} className="block w-full truncate px-2.5 py-2 pr-14 text-left text-[13px] text-slate-700 dark:text-slate-200">{c.title}</button>
                  <div className="absolute right-1 top-1 hidden gap-0.5 group-hover:flex">
                    <ActBtn title="Rename" icon={Pencil} onClick={() => { setEditId(c.id); setName(c.title); }} />
                    <ActBtn title="Delete chat" icon={Trash2} danger onClick={() => setConfirmId(c.id)} />
                  </div>
                </>
              )}
            </li>,
          ];
        })}
        {!list.length && <li className="px-3 py-6 text-center text-xs text-slate-400">No chats match.</li>}
      </ul>
    </div>
  );
}

function exportChat(chat) {
  const lines = [`# ${chat.title}`, '', `_Exported ${dayjs().format('DD MMM YYYY HH:mm')} from Mangesh Alloys ERP_`, ''];
  chat.messages.forEach((m) => { lines.push(m.role === 'user' ? `**You:** ${m.content}` : `**Assistant:**\n\n${m.content}`, ''); });
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `${chat.title.replace(/[^\w\- ]+/g, '').slice(0, 40) || 'chat'}.md`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ───────────── panel ───────────── */
export function ChatPanel({ compact = false }) {
  const { chats, active, messages, setMessages, newChat, open, rename, remove } = useChats();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null); // index of the user message being edited
  const [showList, setShowList] = useState(false);
  const abort = useRef(null);
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const status = useQuery({ queryKey: ['ai', 'status'], queryFn: () => get('/ai/status'), staleTime: 300000 });
  const suggestions = useQuery({ queryKey: ['ai', 'suggestions'], queryFn: () => get('/ai/suggestions'), staleTime: 300000 });

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length, busy]);
  useEffect(() => { setEditing(null); }, [active.id]);
  useEffect(() => { // auto-grow the question box
    const el = inputRef.current; if (!el) return;
    el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  /** Ask `question` after the messages in `before` (everything later is dropped). */
  const ask = async (before, question, extra = {}) => {
    if (busy) return;
    const history = before.filter((m) => !m.error).slice(-8).map((m) => ({ role: m.role, content: m.content }));
    setMessages([...before, { role: 'user', content: question, at: Date.now(), ...extra.user }]);
    setBusy(true);
    const ctrl = new AbortController(); abort.current = ctrl;
    try {
      const r = await api.post('/ai/chat', { question, history }, { signal: ctrl.signal }).then((x) => x.data);
      setMessages((ms) => [...ms, { role: 'assistant', content: r.answer, evidence: r.evidence, sources: r.sources, verification: r.verification, at: Date.now(), ...extra.answer }]);
    } catch (e) {
      const stopped = ctrl.signal.aborted;
      setMessages((ms) => [...ms, { role: 'assistant', content: stopped ? 'Stopped. Edit the question or send it again.' : errorMessage(e), error: true, at: Date.now() }]);
    } finally { setBusy(false); abort.current = null; }
  };

  const send = (text) => {
    const q = (text ?? input).trim();
    if (!q || busy) return;
    setInput('');
    ask(messages, q);
  };
  const userIndexFor = (i) => { for (let j = i; j >= 0; j -= 1) if (messages[j].role === 'user') return j; return -1; };
  const editAt = (i, text) => { setEditing(null); ask(messages.slice(0, i), text, { user: { edited: text !== messages[i].content } }); };
  const resendAt = (i) => ask(messages.slice(0, i), messages[i].content);
  const regenerateAt = (i) => { const u = userIndexFor(i); if (u >= 0) ask(messages.slice(0, u), messages[u].content, { answer: { regenerated: true } }); };
  const deleteAt = (i) => {
    const m = messages[i];
    if (m.role === 'user') { const next = messages[i + 1]?.role === 'assistant' ? 2 : 1; setMessages(messages.filter((_, j) => j < i || j >= i + next)); }
    else setMessages(messages.filter((_, j) => j !== i));
  };

  const disabled = status.data && !status.data.enabled;
  const list = (
    <ChatList chats={chats} activeId={active.id} onOpen={(id) => { open(id); setShowList(false); }} onNew={() => { newChat(); setShowList(false); }}
      onRename={rename} onDelete={remove} onClose={compact ? () => setShowList(false) : undefined}
      className={compact ? 'absolute inset-0 z-10 bg-white dark:bg-slate-900' : 'hidden w-64 shrink-0 border-r border-slate-200 md:flex dark:border-slate-800'} />
  );

  return (
    <div className="relative flex h-full min-h-0">
      {(!compact || showList) && list}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-1 border-b border-slate-100 px-3 py-1.5 dark:border-slate-800">
          <button type="button" title="Your chats" onClick={() => setShowList(true)} className={clsx('rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800', !compact && 'md:hidden')}><History className="size-4" /></button>
          <span className="min-w-0 flex-1 truncate px-1 text-xs font-medium text-slate-600 dark:text-slate-300">{active.title}</span>
          <ActBtn title="Download this chat" icon={Download} disabled={!messages.length} onClick={() => exportChat(active)} />
          <ActBtn title="New chat" icon={MessageSquarePlus} disabled={!messages.length || busy} onClick={newChat} />
        </div>
        <div className={clsx('scroll-quiet min-h-0 flex-1 space-y-5 overflow-y-auto', compact ? 'p-4' : 'p-5')}>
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
          {messages.map((m, i) => (
            <Message key={`${active.id}-${i}-${m.at || ''}`} m={m} busy={busy}
              editing={editing === i} setEditing={(v) => setEditing(v ? i : null)}
              onEdit={(t) => editAt(i, t)} onResend={() => resendAt(i)} onRegenerate={() => regenerateAt(i)} onDelete={() => deleteAt(i)} />
          ))}
          {busy && <div className="flex items-center gap-2 pl-9 text-xs text-slate-500"><Loader2 className="size-3.5 animate-spin" />Querying the database…</div>}
          <div ref={endRef} />
        </div>
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="border-t border-slate-200 p-3 dark:border-slate-800">
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} rows={1} disabled={disabled}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
                if (e.key === 'ArrowUp' && !input && !busy) { const last = messages.map((m, i) => [m, i]).filter(([m]) => m.role === 'user').pop(); if (last) { e.preventDefault(); setEditing(last[1]); } }
              }}
              placeholder="Ask a question…  (Enter to send · Shift+Enter new line · ↑ edit last)"
              className="input max-h-40 min-h-9 flex-1 resize-none py-2"
            />
            {busy
              ? <button type="button" title="Stop" onClick={() => abort.current?.abort()} className="flex size-9 items-center justify-center rounded-lg bg-slate-800 text-white hover:bg-slate-900 dark:bg-slate-200 dark:text-slate-900"><Square className="size-3.5 fill-current" /></button>
              : <button type="submit" title="Send" disabled={!input.trim() || disabled} className="flex size-9 items-center justify-center rounded-lg bg-brand-700 text-white hover:bg-brand-800 disabled:opacity-50 dark:bg-brand-500"><SendHorizontal className="size-4" /></button>}
          </div>
          <div className="mt-1.5 text-center text-[10px] text-slate-400">AI can make mistakes — expand the queries to verify. Hover a message to copy, edit, resend or delete it.</div>
        </form>
      </div>
    </div>
  );
}
