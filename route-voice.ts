import { db, env, toKenyanE164 } from "../../../lib/shop";
import { isActive, runTool } from "../../../lib/agent";
import { logCall } from "../../../lib/calls";

export const runtime = "nodejs";
export const maxDuration = 30;

const fn = (name: string, description: string, properties: object, required: string[]) => ({
  type: "function", function: { name, description, parameters: { type: "object", properties, required } },
});

export async function POST(req: Request) {
  if (req.headers.get("x-vapi-secret") !== env("VAPI_SECRET"))
    return new Response("Forbidden", { status: 401 });
  const { message } = await req.json();
  const owner = env("SHOP_OWNER_ID");

  if (message.type === "assistant-request") {
    if (!(await isActive(owner))) {
      await logCall(message, "missed").catch(console.error);
      return Response.json({ error: "The shop assistant is not available right now. Please call again later." });
    }
    const s = db();
    const [shop, contact] = await Promise.all([
      s.from("shop_settings").select("*").eq("owner_id", owner).single(),
      s.from("owner_contacts").select("phone").eq("owner_id", owner).single(),
    ]);
    if (shop.error || contact.error) throw shop.error ?? contact.error;
    const { owner_id: _, agent_active: __, report_sent_on: ___, ...details } = shop.data;
    const server = { url: `${env("APP_URL")}/api/voice`, headers: { "x-vapi-secret": env("VAPI_SECRET") } };

    return Response.json({ assistant: {
      firstMessage: `Hello, ${shop.data.shop_name}. This is the shop's AI assistant. How can I help?`,
      model: {
        provider: env("VAPI_MODEL_PROVIDER"), model: env("VAPI_MODEL"),
        messages: [{ role: "system", content:
          `You answer phone calls for an electronics shop in Kenya. Shop details: ${JSON.stringify(details)}
Reply in the caller's language. Keep sentences short and offer at most three options.
Get prices and stock only from search_products. Never guess.
For orders, repairs or warranty claims, collect the name, item and details, read them back, then use create_request after the caller agrees.
Do not promise discounts or delivery times. Never ask for M-Pesa PINs or card details.
For complaints, refunds, bargaining or a request for a person, use transferCall. If that fails, create a callback request.
For smoke, fire or electric shock, tell the caller to get to safety and call 999.` }],
        tools: [
          fn("search_products", "Search stock with one or two words", { query: { type: "string" } }, ["query"]),
          fn("create_request", "Save a request and alert the owner", {
            kind: { type: "string", enum: ["order", "repair", "warranty", "callback", "other"] },
            customer_name: { type: "string" }, details: { type: "string" } }, ["kind", "details"]),
          { type: "transferCall", destinations: [{ type: "number", number: contact.data.phone }] },
        ],
      },
      server,
      serverMessages: ["tool-calls", "end-of-call-report"],
    } });
  }

  if (message.type === "tool-calls") {
    const number = message.call?.customer?.number ?? "";
    const phone = toKenyanE164(number) ?? (number || "unknown");
    const convo = await db().from("conversations")
      .upsert({ owner_id: owner, customer_phone: phone, channel: "call" },
        { onConflict: "owner_id,customer_phone,channel" })
      .select("id, owner_id, customer_phone").single();
    if (convo.error) throw convo.error;

    const results = [];
    for (const call of message.toolCallList ?? []) {
      const name = call.name ?? call.function?.name;
      const args = call.arguments ?? call.parameters ?? call.function?.arguments ?? {};
      try {
        const result = await runTool(name, typeof args === "string" ? JSON.parse(args) : args, convo.data);
        results.push({ name, toolCallId: call.id, result });
      } catch (e) {
        console.error(name, e);
        results.push({ name, toolCallId: call.id, error: "Tool failed" });
      }
    }
    return Response.json({ results });
  }
  if (message.type === "end-of-call-report") {
    // Missed means the caller never spoke
    const spoke = (message.artifact?.messages ?? []).some((m: any) => m.role === "user");
    const status = message.endedReason === "assistant-forwarded-call" ? "transferred"
      : spoke ? "answered" : "missed";
    await logCall(message, status, message.analysis?.summary ?? message.summary);
  }
  return new Response("OK");
}
