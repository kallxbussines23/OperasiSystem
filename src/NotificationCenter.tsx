import { useEffect, useMemo, useState } from "react";
import { Archive, CheckCheck, Inbox, Mail, MailOpen, Trash2, X } from "lucide-react";

type MailItem = { id: string; title: string; message: string; kind: "info" | "success" | "error"; createdAt: number; read: boolean };
const STORAGE_KEY = "nexos.notification-mailbox.v1";

function loadMail(): MailItem[] {
  try { const raw = localStorage.getItem(STORAGE_KEY); return raw ? JSON.parse(raw) as MailItem[] : []; }
  catch { return []; }
}

export function sendSystemNotification(title: string, message: string, kind: MailItem["kind"] = "info") {
  window.dispatchEvent(new CustomEvent("nexos:notification", { detail: { title, message, kind } }));
}

export default function NotificationCenter() {
  const [items, setItems] = useState<MailItem[]>(loadMail);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const unread = items.filter(item => !item.read).length;

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 100))); } catch { /* storage can be disabled */ }
  }, [items]);

  useEffect(() => {
    const receive = (event: Event) => {
      const detail = (event as CustomEvent<{ title?: string; message?: string; kind?: MailItem["kind"] }>).detail;
      if (!detail?.title || !detail.message) return;
      setItems(current => [{ id: crypto.randomUUID(), title: detail.title!, message: detail.message!, kind: detail.kind ?? "info", createdAt: Date.now(), read: false }, ...current].slice(0, 100));
    };
    window.addEventListener("nexos:notification", receive);
    return () => window.removeEventListener("nexos:notification", receive);
  }, []);

  const active = useMemo(() => items.find(item => item.id === selected) ?? null, [items, selected]);
  function openItem(item: MailItem) {
    setSelected(item.id);
    setItems(current => current.map(entry => entry.id === item.id ? { ...entry, read: true } : entry));
  }
  function removeItem(id: string) {
    setItems(current => current.filter(item => item.id !== id));
    if (selected === id) setSelected(null);
  }

  return <>
    <button className="mailbox-trigger" onClick={() => { setOpen(value => !value); setSelected(null); }} aria-label={`Open notification mailbox, ${unread} unread`} aria-expanded={open}>
      <Mail size={18}/>{unread > 0 && <span className="mailbox-unread">{unread > 99 ? "99+" : unread}</span>}
    </button>
    {open && <aside className="mailbox-panel" aria-label="Notification mailbox">
      <div className="mailbox-header"><div><span className="section-kicker">NEXOS SYSTEM / INBOX</span><h2>MAIL <b>BOX</b></h2><small>{unread} UNREAD · {items.length} TOTAL</small></div><button className="icon-button" onClick={() => setOpen(false)} aria-label="Close mailbox"><X size={18}/></button></div>
      {active ? <div className="mailbox-detail">
        <button className="mailbox-back" onClick={() => setSelected(null)}><Inbox size={14}/> BACK TO INBOX</button>
        <span className={`mailbox-kind kind-${active.kind}`}>{active.kind.toUpperCase()} / SYSTEM MESSAGE</span>
        <h3>{active.title}</h3><p>{active.message}</p><time>{new Date(active.createdAt).toLocaleString()}</time>
        <button className="mailbox-delete" onClick={() => removeItem(active.id)}><Trash2 size={15}/> DELETE MESSAGE</button>
      </div> : <>
        <div className="mailbox-tools"><span><Inbox size={14}/> INBOX</span><button onClick={() => setItems(current => current.map(item => ({ ...item, read: true })))} disabled={!unread}><CheckCheck size={14}/> MARK ALL READ</button></div>
        {items.length ? <div className="mailbox-list">{items.map(item => <article className={`mail-item ${item.read ? "is-read" : "is-unread"}`} key={item.id}>
          <button className="mail-item-open" onClick={() => openItem(item)}><span className={`mail-item-icon kind-${item.kind}`}>{item.read ? <MailOpen size={17}/> : <Mail size={17}/>}</span><span className="mail-item-copy"><strong>{item.title}</strong><span>{item.message}</span><time>{new Date(item.createdAt).toLocaleString()}</time></span><span className="mail-item-status">{item.read ? "READ" : "NEW"}</span></button>
          <button className="mail-item-delete" onClick={() => removeItem(item.id)} aria-label={`Delete ${item.title}`}><Trash2 size={14}/></button>
        </article>)}</div> : <div className="mailbox-empty"><Archive size={30}/><strong>YOUR INBOX IS CLEAR</strong><span>System updates and app activity will appear here.</span></div>}
      </>}
    </aside>}
  </>;
}
