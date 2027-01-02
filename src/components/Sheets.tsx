import type { ReactNode } from 'react';

interface SheetProps {
  title: string;
  /** Id-ul titlului, pentru cititoarele de ecran. */
  id: string;
  children: ReactNode;
}

/** Fereastra care urcă din josul ecranului, peste joc. */
export function Sheet({ title, id, children }: SheetProps) {
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby={id}>
      <div className="sheet">
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </div>
  );
}

interface ConfirmProps {
  title: string;
  text: string;
  confirm: string;
  cancel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Întrebare înaintea unei acțiuni care nu se poate întoarce. Butonul sigur e cel evidențiat. */
export function ConfirmSheet({ title, text, confirm, cancel, onConfirm, onCancel }: ConfirmProps) {
  return (
    <Sheet title={title} id="confirm-title">
      <p className="sheet-note">{text}</p>
      <button className="primary-btn" onClick={onCancel}>
        {cancel}
      </button>
      <button className="secondary-btn is-danger" onClick={onConfirm}>
        {confirm}
      </button>
    </Sheet>
  );
}

/** Trei căsuțe care sar pe rând: semnul că se încarcă ceva. */
export function Loader({ label }: { label: string }) {
  return (
    <div className="loader" role="status">
      <span className="loader-tiles" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {label}
    </div>
  );
}

const CONFETTI = Array.from({ length: 28 }, (_, i) => i);

/** Confetti la victorie. Pur decorativ; cu animațiile reduse nu apare deloc. */
export function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {CONFETTI.map((i) => (
        <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 7) * 90}ms`, animationDuration: `${1400 + ((i * 53) % 900)}ms` }} />
      ))}
    </div>
  );
}

/** Regulile duelului, pe scurt. Apar din ecranul de start și din meniul meciului. */
export function RulesSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Cum se joacă" id="rules-title">
      <ul className="rules">
        <li>Fiecare jucător are grila lui. Atingi o căsuță cu săgeată ca să vezi definiția, apoi tastezi cuvântul.</li>
        <li>
          Un cuvânt rezolvat pe <strong>grila ta</strong> aduce 10 puncte.
        </li>
        <li>
          Un cuvânt rezolvat pe <strong>grila altcuiva</strong> aduce 15 puncte și i se blochează: nu-l mai poate lua și nu-i vede literele.
        </li>
        <li>Atingi o grilă micșorată ca să treci pe ea. Cea pe care lucrezi e mereu cea mare.</li>
        <li>
          Cuvintele și timpul îți dau energie pentru puteri: <strong>Îngheț</strong> oprește tastarea adversarului, <strong>Ceață</strong> îi ascunde definițiile,{' '}
          <strong>Scut</strong> îți apără grila, <strong>Fur</strong> îi ia un cuvânt rezolvat.
        </li>
        <li>Câștigă cine are mai multe puncte când expiră timpul sau când s-au terminat cuvintele.</li>
      </ul>
      <button className="primary-btn" onClick={onClose}>
        Am înțeles
      </button>
    </Sheet>
  );
}
