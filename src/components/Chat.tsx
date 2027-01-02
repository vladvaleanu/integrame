import { type FormEvent, useEffect, useRef, useState } from 'react';
import { type ChatMsg, QUICK_CHAT } from '../game/live';

interface Props {
  messages: ChatMsg[];
  /** Indexul tău în cameră, ca mesajele tale să apară pe partea ta. */
  you: number;
  /** Clasa de culoare a fiecărui jucător (aceeași ca în arenă). */
  toneOf: (player: number) => string;
  onSend: (text: string) => void;
  /** Mesaj de la server, de exemplu când scrii prea des. */
  note?: string;
}

const MAX = 80;

/** Chatul camerei: mesajele de până acum, replici rapide și un câmp pentru text liber. */
export function ChatPanel({ messages, you, toneOf, onSend, note }: Props) {
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);

  // La fiecare mesaj nou, lista coboară la ultimul.
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages.length]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    onSend(clean);
    setText('');
  };

  return (
    <div className="chat">
      <div className="chat-list" ref={list} role="log" aria-live="polite" aria-label="Mesaje">
        {messages.length === 0 && <p className="chat-empty">Niciun mesaj încă. Spune ceva.</p>}
        {messages.map((m, i) => (
          <p key={`${m.at}-${i}`} className={`chat-msg tone-${toneOf(m.from)}${m.from === you ? ' is-mine' : ''}`}>
            {m.from !== you && <strong>{m.name}</strong>}
            <span>{m.text}</span>
          </p>
        ))}
      </div>

      <div className="chat-quick" role="group" aria-label="Replici rapide">
        {QUICK_CHAT.map((q) => (
          <button key={q} type="button" className="chip" onClick={() => onSend(q)}>
            {q}
          </button>
        ))}
      </div>

      <form className="code-row" onSubmit={submit}>
        <input aria-label="Mesajul tău" value={text} maxLength={MAX} autoComplete="off" placeholder="scrie un mesaj" onChange={(e) => setText(e.target.value)} />
        <button className="secondary-btn" disabled={!text.trim()}>
          Trimite
        </button>
      </form>
      {note && (
        <p className="share-note" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
