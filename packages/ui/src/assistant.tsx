import { Send, Sparkles, X } from 'lucide-react';
import { KIU_LOGO_URL } from './theme';
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';

export interface AssistantTurn { role: 'user' | 'model'; text: string }
export interface AssistantIntro { enabled: boolean; greeting: string; suggestions: string[] }
export interface AssistantReply { reply: string; mode: 'ai' | 'basic' }

/** Bold (**x**), italic (_x_) and inline code (`x`) as React elements: model output is never injected as HTML. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\b_[^_]+_\b)/g).map((part, i) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(part)) return <code key={i}>{part.slice(1, -1)}</code>;
    if (/^_[^_]+_$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/** Paragraphs, bullet and numbered lists: enough for short help answers. */
export function MiniMarkdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i}>{inline(it)}</li>);
    blocks.push(list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
    list = null;
  };
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const ordered = !!numbered;
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]!);
      continue;
    }
    flush();
    const heading = /^#{1,4}\s+(.*)$/.exec(line);
    if (heading) blocks.push(<p key={blocks.length}><strong>{inline(heading[1]!)}</strong></p>);
    else if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line)}</p>);
  }
  flush();
  return <>{blocks}</>;
}

/**
 * The floating "Ask KIU Assistant" button and chat panel, shared by the console, the wallet and the reader.
 * The conversation lives only in this component (never in browser storage), so it is gone after sign-out or reload.
 */
export function AssistantPanel({ intro, send, askName = false, lift = false }: {
  intro: (name?: string) => Promise<AssistantIntro>;
  send: (messages: AssistantTurn[], name?: string) => Promise<AssistantReply>;
  /** Reader devices have no personal sign-in: ask the operator's name first (used only to greet them). */
  askName?: boolean;
  /** Sit above a bottom tab bar on phones. */
  lift?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState<string | null>(askName ? null : '');
  const [hello, setHello] = useState<AssistantIntro | null>(null);
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [mode, setMode] = useState<'ai' | 'basic' | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open || name === null || hello) return;
    intro(name || undefined).then((r) => { setHello(r); setMode(r.enabled ? 'ai' : 'basic'); }).catch((e: Error) => setError(e.message));
  }, [open, name, hello, intro]);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [turns, busy, hello]);
  useEffect(() => { if (open) (name === null ? nameRef : inputRef).current?.focus(); }, [open, name]);
  // on close, keyboard focus goes back to the button (it only exists again after this render)
  const wasOpen = useRef(false);
  useEffect(() => { if (wasOpen.current && !open) fabRef.current?.focus(); wasOpen.current = open; }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const ask = async (q: string) => {
    const text = q.trim().slice(0, 2000);
    if (!text || busy) return;
    // the greeting is shown first, so the model sees it as its own opening line
    const history: AssistantTurn[] = [...(hello ? [{ role: 'model' as const, text: hello.greeting }] : []), ...turns, { role: 'user', text }];
    setTurns((t) => [...t, { role: 'user', text }]);
    setDraft('');
    setError(null);
    setBusy(true);
    try {
      const r = await send(history.slice(-20), name || undefined);
      setMode(r.mode);
      setTurns((t) => [...t, { role: 'model', text: r.reply }]);
    } catch (e) {
      setError((e as Error).message || 'The assistant could not answer. Try again.');
      setTurns((t) => t.slice(0, -1));
      setDraft(text);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => { e.preventDefault(); void ask(draft); };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(draft); } };

  return (
    <>
      {!open && (
        <button ref={fabRef} type="button" className="kiu-ai-fab" data-lift={lift} onClick={() => setOpen(true)} data-testid="assistant-open">
          <Sparkles size={20} aria-hidden /><span>Ask KIU Assistant</span>
        </button>
      )}
      {open && (
        <section className="kiu-ai" role="dialog" aria-modal="false" aria-labelledby="kiu-ai-title" data-lift={lift} data-testid="assistant">
          <header className="kiu-ai-head">
            <span className="kiu-ai-avatar" aria-hidden><img src={KIU_LOGO_URL} alt="" width={36} height={36} /></span>
            <div style={{ minWidth: 0 }}>
              <h2 id="kiu-ai-title">KIU Assistant</h2>
              <span className="kiu-ai-sub">{mode === 'basic' ? 'Basic answers from your records' : 'AI help, based on your own records'}</span>
            </div>
            <button type="button" className="kiu-iconbtn" aria-label="Close assistant" onClick={() => setOpen(false)}><X size={18} aria-hidden /></button>
          </header>

          {name === null ? (
            <form className="kiu-ai-name" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get('name') ?? '').trim(); setName(v.slice(0, 60)); }}>
              <p><strong>Hello! Before we start, what is your name?</strong></p>
              <p className="kiu-hint">It is only used to greet you. This device cannot show student records here.</p>
              <label className="kiu-ai-label" htmlFor="kiu-ai-name">Your name</label>
              <input ref={nameRef} id="kiu-ai-name" name="name" className="kiu-input" autoComplete="given-name" maxLength={60} />
              <div className="kiu-row"><button type="submit" className="kiu-btn">Start</button><button type="button" className="kiu-btn secondary" onClick={() => setName('')}>Skip</button></div>
            </form>
          ) : (
            <>
              <div className="kiu-ai-log" ref={logRef} role="log" aria-live="polite" aria-busy={busy} data-testid="assistant-log">
                {hello ? <div className="kiu-ai-msg model"><MiniMarkdown text={hello.greeting} /></div> : !error && <div className="kiu-ai-msg model kiu-ai-typing" aria-label="Loading"><i /><i /><i /></div>}
                {hello && turns.length === 0 && (
                  <div className="kiu-ai-chips" aria-label="Suggested questions">
                    {hello.suggestions.map((s) => <button key={s} type="button" onClick={() => void ask(s)}>{s}</button>)}
                  </div>
                )}
                {turns.map((t, i) => <div key={i} className={`kiu-ai-msg ${t.role}`}>{t.role === 'model' ? <MiniMarkdown text={t.text} /> : t.text}</div>)}
                {busy && <div className="kiu-ai-msg model kiu-ai-typing" aria-label="The assistant is typing"><i /><i /><i /></div>}
                {error && <div className="kiu-banner deny" role="alert"><div>{error}</div></div>}
              </div>
              <form className="kiu-ai-input" onSubmit={submit}>
                <label htmlFor="kiu-ai-q" className="sr-only">Your question</label>
                <textarea ref={inputRef} id="kiu-ai-q" rows={1} maxLength={2000} placeholder="Type your question…" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown} data-testid="assistant-input" />
                <button type="submit" className="kiu-btn" aria-label="Send" disabled={busy || !draft.trim()}><Send size={18} aria-hidden /></button>
              </form>
              <p className="kiu-ai-foot">The assistant can make mistakes. It cannot change your records. For decisions, visit the office it names.</p>
            </>
          )}
        </section>
      )}
    </>
  );
}
