"use client";
import { useEffect, useState } from "react";
import { supabase } from "../shell";

const box = { padding: 9, margin: "4px 4px 4px 0", maxWidth: "100%" } as const;
type Product = { id: number; name: string; price_kes: number; stock: number };

export default function Stock() {
  const [items, setItems] = useState<Product[] | null>(null);
  const [active, setActive] = useState(false);
  const [shop, setShop] = useState("");
  const [note, setNote] = useState("");
  const [f, setF] = useState({ name: "", price: "", stock: "" });
  const field = (k: keyof typeof f, label: string, type = "text") => (
    <input style={box} type={type} min={0} placeholder={label} aria-label={label}
      value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
  );

  async function load() {
    const p = await supabase.from("products").select("id, name, price_kes, stock").order("name");
    const s = await supabase.from("shop_settings").select("shop_name, agent_active").maybeSingle();
    if (p.error || s.error) return setNote((p.error ?? s.error)!.message);
    setItems(p.data);
    setShop(s.data?.shop_name ?? "");
    setActive(s.data?.agent_active ?? false);
  }
  async function run(q: PromiseLike<{ error: { message: string } | null }>, done = "Saved.") {
    const { error } = await q;
    setNote(error ? error.message : done);
    await load();
  }
  useEffect(() => { load(); }, []);
  const edit = (id: number, key: "price_kes" | "stock", value: string) => {
    const n = Number(value);
    if (value === "" || n < 0) return setNote("Enter a number, zero or more.");
    run(supabase.from("products").update({ [key]: n }).eq("id", id));
  };

  return (
    <main>
      <h1>Shop stock</h1>
      {!items ? <p>Loading…</p> : (<>
        <input style={box} aria-label="Shop name" placeholder="Shop name" value={shop} onChange={(e) => setShop(e.target.value)} />
        <button style={box} disabled={!shop.trim()} onClick={() =>
          run(supabase.from("shop_settings").upsert({ shop_name: shop.trim() }))}>Save name</button>
        <p>The agent is <strong>{active ? "on" : "off"}</strong>.{" "}
          <button style={box} disabled={!shop.trim()} onClick={() =>
            run(supabase.from("shop_settings").upsert({ shop_name: shop.trim(), agent_active: !active }),
              active ? "Agent switched off." : "Agent switched on.")}>
            {active ? "Switch off" : "Switch on"}</button></p>

        <h2>Add a product</h2>
        {field("name", "Product name")}{field("price", "Price (KES)", "number")}{field("stock", "In stock", "number")}
        <button style={box} disabled={!f.name.trim() || f.price === "" || f.stock === ""} onClick={async () => {
          await run(supabase.from("products").insert(
            { name: f.name.trim(), price_kes: Number(f.price), stock: Number(f.stock) }), "Product added.");
          setF({ ...f, name: "", price: "", stock: "" });
        }}>Add product</button>

        <h2>Products</h2>
        {items.length === 0 && <p>No products yet. Add your first one.</p>}
        {items.map((p) => (
          <div key={`${p.id}-${p.name}-${p.price_kes}-${p.stock}`} style={{ borderTop: "1px solid #ccc", padding: "8px 0" }}>
            <input style={box} aria-label="Product name" defaultValue={p.name}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (!name) { e.target.value = p.name; return setNote("A product needs a name."); }
                if (name !== p.name) run(supabase.from("products").update({ name }).eq("id", p.id));
              }} /><br />
            <label>KES <input style={{ ...box, width: 100 }} type="number" min={0} defaultValue={p.price_kes}
              onBlur={(e) => Number(e.target.value) !== p.price_kes && edit(p.id, "price_kes", e.target.value)} /></label>
            <label>Stock <input style={{ ...box, width: 70 }} type="number" min={0} defaultValue={p.stock}
              onBlur={(e) => Number(e.target.value) !== p.stock && edit(p.id, "stock", e.target.value)} /></label>
            <button style={box} onClick={() => confirm(`Remove ${p.name}?`) && run(supabase.from("products").delete().eq("id", p.id), "Removed.")}>Remove</button>
          </div>
        ))}
      </>)}
      <p role="status">{note}</p>
    </main>
  );
}
