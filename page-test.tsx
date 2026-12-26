"use client";
import { useState } from "react";
import { supabase } from "../shell";

type Message = { role: "user" | "assistant"; content: string };

export default function TestChat() {
  const [chat, setChat] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send() {
    if (!text.trim() || busy) return;
    const next: Message[] = [...chat, { role: "user", content: text.trim() }];
    setChat(next); setText(""); setBusy(true); setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch("/api/test", {
        method: "POST",
        headers: { Authorization: `Bearer ${data.session?.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next }),
      });
      const r = await res.json();
      if (r.error) setError(r.error);
      else setChat([...next, { role: "assistant", content: r.reply }]);
    } catch {
      setError("No answer from the server. Try again.");
    }
    setBusy(false);
  }

  return (
    <main>
      <h1>Test chat</h1>
      <p><small>Type as a customer. Answers use your real stock. Orders show in Reports.</small></p>
      {chat.map((m, i) => (
        <article key={i} style={{ marginLeft: m.role === "user" ? 40 : 0, marginRight: m.role === "user" ? 0 : 40,
          whiteSpace: "pre-wrap" }}>
          <small>{m.role === "user" ? "Customer" : "Agent"}</small><br />{m.content}
        </article>
      ))}
      {busy && <p>Agent is typing…</p>}
      <p role="alert">{error}</p>
      <input style={{ width: "100%" }} aria-label="Customer message" placeholder="Do you have a TV?" value={text}
        onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} />
      <button className="primary" disabled={busy} onClick={send}>Send</button>
      <button onClick={() => { setChat([]); setError(""); }}>Clear</button>
    </main>
  );
}
