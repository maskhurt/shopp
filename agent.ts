import { db, env, sendText } from "./shop";
import { deliverAlert } from "./alerts";

const FALLBACK = "Let me confirm with the shop and get back to you.";
const now = () => new Date().toISOString();

export type ChatMessage = { role: "user" | "assistant"; content: string };

const fn = (name: string, description: string, properties: object, required: string[]) => ({
  type: "function", function: { name, description, parameters: { type: "object", properties, required } },
});
const tools = [
  fn("search_products", "Search the shop's stock. Use one or two words, e.g. 'tv' or 'router'.",
    { query: { type: "string" } }, ["query"]),
  fn("create_request", "Save a request and alert the owner, after the customer confirms. For handovers use kind callback.",
    { kind: { type: "string", enum: ["order", "repair", "warranty", "callback", "other"] },
      customer_name: { type: "string" }, details: { type: "string" } }, ["kind", "details"]),
];

async function askModel(messages: object[]) {
  const base = process.env.AI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai";
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("GEMINI_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: process.env.AI_MODEL || "gemini-3.1-flash-lite", messages, tools }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw Object.assign(new Error(`AI ${res.status}: ${(await res.text()).slice(0, 300)}`), { status: res.status });
  return (await res.json()).choices[0].message;
}

export async function isActive(owner: string) {
  const r = await db().from("shop_settings").select("agent_active").eq("owner_id", owner).maybeSingle();
  if (r.error) throw r.error;
  return r.data?.agent_active === true;
}

type Convo = { id: number; owner_id: string; customer_phone: string };

export async function runTool(name: string, input: any, c: Convo): Promise<string> {
  const s = db();
  if (name === "search_products") {
    const q = String(input.query).replace(/[^\p{L}\p{N} -]/gu, "");
    const r = await s.from("products").select("name, price_kes, stock, warranty_months")
      .eq("owner_id", c.owner_id).or(`name.ilike.%${q}%,category.ilike.%${q}%`).limit(8);
    if (r.error) throw r.error;
    return JSON.stringify(r.data);
  }
  if (name !== "create_request") throw new Error(`Unknown tool ${name}`);

  // A retried reply must not save the same request again
  const same = await s.from("requests").select("id").eq("conversation_id", c.id)
    .eq("kind", input.kind).eq("details", input.details)
    .gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString()).limit(1);
  if (same.error) throw same.error;
  if (same.data.length) return "Already saved.";

  const r = await s.from("requests").insert({
    owner_id: c.owner_id, conversation_id: c.id, customer_phone: c.customer_phone,
    kind: input.kind, customer_name: input.customer_name, details: input.details,
  }).select("id").single();
  if (r.error) throw r.error;
  if (c.customer_phone === "TEST") return "Test request saved. It appears in Reports.";
  const n = await s.from("notifications")
    .insert({ request_id: r.data.id, channel: "whatsapp" }).select("id").single();
  if (n.error) throw n.error;
  await deliverAlert(n.data.id).catch(console.error);
  return "Request saved. The shop will follow up.";
}

export async function think(c: Convo, given?: ChatMessage[]): Promise<string> {
  const s = db();
  const shop = await s.from("shop_settings").select("*").eq("owner_id", c.owner_id).single();
  if (shop.error) throw shop.error;
  const past = await s.from("messages").select("sender, body")
    .eq("conversation_id", c.id).order("id", { ascending: false }).limit(20);
  if (past.error) throw past.error;
  const history: ChatMessage[] = given ? [...given] : past.data.reverse().map((m) => ({
    role: m.sender === "customer" ? "user" as const : "assistant" as const, content: m.body }));
  while (history[0]?.role === "assistant") history.shift();

  const { owner_id: _, report_sent_on: __, ...details } = shop.data;
  const system = `You are the AI assistant for an electronics shop in Kenya, chatting on WhatsApp.
Shop details: ${JSON.stringify(details)}
The customer's number is ${c.customer_phone}.
Reply in the customer's language (English, Swahili or a mix). Be brief and ask one question at a time.
Get prices and stock only from search_products. Never guess. If you don't know, offer a callback.
Do not promise discounts, delivery times or repair outcomes. Orders are unconfirmed until the shop says so.
Never ask for M-Pesa PINs or card details.
For orders, repairs and warranty claims, collect the name, item and details, read them back, then use create_request after the customer agrees.
For complaints, refunds, bulk orders, bargaining or requests for a person, create a callback request.
For smoke, fire, a swelling battery or electric shock: stop using the device, unplug only if safe, call 999 if anyone is in danger, then create a callback request.`;

  const messages: any[] = [{ role: "system", content: system }, ...history];
  for (let turn = 0; turn < 4; turn++) {
    const answer = await askModel(messages);
    if (!answer.tool_calls?.length) return answer.content?.trim() || FALLBACK;
    messages.push(answer); // sent back unchanged: Gemini needs its own extra fields
    for (const call of answer.tool_calls) {
      let content: string;
      try {
        content = await runTool(call.function.name, JSON.parse(call.function.arguments || "{}"), c);
      } catch (e) {
        console.error(call.function.name, e);
        content = "Tool failed";
      }
      messages.push({ role: "tool", tool_call_id: call.id, content });
    }
  }
  return FALLBACK;
}

export async function sendStored(messageId: number, to: string, body: string, attempts: number) {
  const s = db();
  try {
    await sendText(to, body);
    await s.from("messages").update({ sent_at: now(), send_attempts: attempts + 1 }).eq("id", messageId);
  } catch (e) {
    console.error(e);
    await s.from("messages").update({ send_attempts: attempts + 1 }).eq("id", messageId);
  }
}

/** One reply at a time per chat, covering every message still waiting. */
export async function processConversation(id: number) {
  const s = db();
  const lock = await s.from("conversations")
    .update({ locked_until: new Date(Date.now() + 90_000).toISOString() })
    .eq("id", id).eq("agent_paused", false)
    .or(`locked_until.is.null,locked_until.lt.${now()}`)
    .select("id, owner_id, customer_phone").maybeSingle();
  if (lock.error) throw lock.error;
  if (!lock.data) return; // busy or paused

  try {
    if (!(await isActive(lock.data.owner_id))) return;
    const waiting = await s.from("messages").select("id, reply_attempts")
      .eq("conversation_id", id).eq("sender", "customer").is("handled_at", null).order("id");
    if (waiting.error) throw waiting.error;
    if (!waiting.data.length) return;
    const ids = waiting.data.map((m) => m.id);
    const tries = Math.max(...waiting.data.map((m) => m.reply_attempts));
    await s.from("messages").update({ reply_attempts: tries + 1 }).in("id", ids);

    const reply = await think(lock.data);
    const out = await s.from("messages")
      .insert({ conversation_id: id, sender: "agent", body: reply }).select("id").single();
    if (out.error) throw out.error;
    await s.from("messages").update({ handled_at: now() }).in("id", ids);
    await sendStored(out.data.id, lock.data.customer_phone, reply, 0);
  } finally {
    await s.from("conversations").update({ locked_until: null }).eq("id", id);
  }
}
