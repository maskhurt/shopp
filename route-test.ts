import { db, env } from "../../../lib/shop";
import { think } from "../../../lib/agent";

export const runtime = "nodejs";
export const maxDuration = 60;

const reply = (body: object, status = 200) => Response.json(body, { status });

export async function POST(req: Request) {
  try {
    const s = db();
    const token = req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
    const { data } = await s.auth.getUser(token);
    const owner = env("SHOP_OWNER_ID");
    if (data.user?.id !== owner) return reply({ error: "Not allowed. Check SHOP_OWNER_ID in Vercel." }, 401);
    env("GEMINI_API_KEY");

    const { messages } = await req.json();
    const history = (Array.isArray(messages) ? messages : []).slice(-20).map((m: any) => ({
      role: m.role === "assistant" ? "assistant" as const : "user" as const,
      content: String(m.content).slice(0, 1000),
    }));
    if (!history.length) return reply({ error: "Type a message first." }, 400);

    const convo = await s.from("conversations")
      .upsert({ owner_id: owner, customer_phone: "TEST", channel: "test" },
        { onConflict: "owner_id,customer_phone,channel" })
      .select("id, owner_id, customer_phone").single();
    if (convo.error) throw convo.error;
    return reply({ reply: await think(convo.data, history) });
  } catch (e: any) {
    console.error(e);
    // Only the signed-in owner reaches the detailed cases
    const text = String(e?.message ?? e);
    return reply({ error: text.startsWith("Missing env var") ? `${text}. Add it in Vercel and redeploy.`
      : e?.status === 429 ? "The free limit is used up for now. Wait a minute and try again."
      : [400, 401, 403].includes(e?.status) ? `The AI service refused the request. Check GEMINI_API_KEY. ${text.slice(0, 150)}`
      : `The agent could not reply: ${text.slice(0, 200)}` }, 500);
  }
}
