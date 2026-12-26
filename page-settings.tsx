"use client";
import { useState } from "react";
import { supabase } from "../shell";

const box = { display: "block", width: "100%", padding: 10, margin: "6px 0" } as const;

export default function Settings() {
  const [f, setF] = useState({ phone: "", whatsapp: "", code: "" });
  const [note, setNote] = useState("");
  const field = (name: keyof typeof f, label: string, type = "text") => (
    <label>{label}
      <input style={box} type={type} value={f[name]} onChange={(e) => setF({ ...f, [name]: e.target.value })} />
    </label>
  );

  async function call(body: object) {
    const { data } = await supabase.auth.getSession();
    const res = await fetch("/api/contacts", {
      method: "POST",
      headers: { Authorization: `Bearer ${data.session?.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const r = await res.json().catch(() => ({ error: "Something went wrong" }));
    setNote(r.error ?? (r.send ? `From your WhatsApp, send “${r.send}” to the shop number within 10 minutes.`
      : r.verified ? "Phone verified." : "Code sent by SMS."));
  }

  return (
    <main>
      <h1>Owner settings</h1>
        {field("phone", "Phone for SMS and calls", "tel")}
        <button style={box} onClick={() => call({ action: "start", channel: "phone", number: f.phone })}>Send code</button>
        {field("code", "Code from SMS")}
        <button style={box} onClick={() => call({ action: "confirm", channel: "phone", code: f.code })}>Verify phone</button>
        {field("whatsapp", "WhatsApp number", "tel")}
        <button style={box} onClick={() => call({ action: "start", channel: "whatsapp", number: f.whatsapp })}>Verify WhatsApp</button>
      <p role="status">{note}</p>
    </main>
  );
}
