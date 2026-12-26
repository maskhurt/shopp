"use client";
import { useEffect, useState } from "react";
import { supabase } from "../shell";

const box = { display: "block", width: "100%", margin: "6px 0 14px" } as const;

export default function Settings() {
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    supabase.from("owner_contacts").select("phone, whatsapp").maybeSingle().then(({ data }) => {
      if (!data) return;
      setPhone(data.phone ?? "");
      setWhatsapp(data.whatsapp ?? "");
    });
  }, []);

  async function save() {
    setNote("Saving…");
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch("/api/contacts", {
        method: "POST",
        headers: { Authorization: `Bearer ${data.session?.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ phone, whatsapp }),
      });
      const r = await res.json();
      if (r.error) return setNote(r.error);
      setPhone(r.phone);
      setWhatsapp(r.whatsapp);
      setNote("Saved. Check both numbers are yours.");
    } catch {
      setNote("Could not save. Try again.");
    }
  }

  return (
    <main>
      <h1>Owner settings</h1>
      <label>Phone for calls and alerts
        <input style={box} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <label>WhatsApp number
        <input style={box} type="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
      </label>
      <button className="primary" style={box} onClick={save}>Save numbers</button>
      <p role="status">{note}</p>
    </main>
  );
}
