import { db, env } from "../../../lib/shop";
import { processConversation, sendStored } from "../../../lib/agent";
import { deliverAlert } from "../../../lib/alerts";
import { sendDailyReport } from "../../../lib/calls";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: Request) {
  if (req.headers.get("authorization") !== `Bearer ${env("CRON_SECRET")}`)
    return new Response("Forbidden", { status: 401 });
  const s = db();
  const started = Date.now();
  const hasTime = () => Date.now() - started < 30_000;
  const old = new Date(Date.now() - 60_000).toISOString();

  await sendDailyReport().catch(console.error);

  // 1. Customer messages that never got a reply
  const waiting = await s.from("messages").select("conversation_id")
    .eq("sender", "customer").is("handled_at", null).lt("reply_attempts", 3)
    .lt("created_at", old).limit(20);
  if (waiting.error) throw waiting.error;
  for (const id of new Set(waiting.data.map((m) => m.conversation_id))) {
    if (!hasTime()) break;
    await processConversation(id).catch(console.error);
  }

  // 2. Replies WhatsApp did not accept
  const unsent = await s.from("messages")
    .select("id, body, send_attempts, conversations(customer_phone)")
    .in("sender", ["agent", "owner"]).is("sent_at", null).lt("send_attempts", 3)
    .lt("created_at", old).limit(10);
  if (unsent.error) throw unsent.error;
  for (const m of unsent.data as any[]) {
    if (!hasTime()) break;
    await sendStored(m.id, m.conversations.customer_phone, m.body, m.send_attempts);
  }

  // 3. Owner alerts still not sent
  const alerts = await s.from("notifications").select("id")
    .in("status", ["pending", "failed"]).lt("attempts", 5)
    .lte("next_attempt_at", new Date().toISOString()).lt("created_at", old).limit(10);
  if (alerts.error) throw alerts.error;
  for (const a of alerts.data) {
    if (!hasTime()) break;
    await deliverAlert(a.id).catch(console.error);
  }
  return new Response("OK");
}
