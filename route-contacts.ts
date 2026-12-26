import crypto from "node:crypto";
import { db, env, hashCode, sendSms, toKenyanE164 } from "../../../lib/shop";

const fail = (error: string, status = 400) => Response.json({ error }, { status });

export async function POST(req: Request) {
  const s = db();
  const token = req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
  const { data } = await s.auth.getUser(token);
  const owner = env("SHOP_OWNER_ID");
  if (data.user?.id !== owner) return fail("Not allowed", 401);

  const { action, channel, number, code } = await req.json();
  if (channel !== "phone" && channel !== "whatsapp") return fail("Unknown channel");
  const current = await s.from("verification_codes").select("*")
    .eq("owner_id", owner).eq("channel", channel).maybeSingle();
  if (current.error) return fail("Server error", 500);
  const v = current.data;

  if (action === "start") {
    const e164 = toKenyanE164(String(number));
    if (!e164) return fail("Enter a Kenyan mobile number");
    if (v && Date.now() - Date.parse(v.sent_at) < 60_000) return fail("Wait a minute, then try again", 429);
    const fresh = String(crypto.randomInt(100000, 1000000));
    const saved = await s.from("verification_codes").upsert({
      owner_id: owner, channel, number: e164, code_hash: hashCode(fresh), attempts: 0,
      sent_at: new Date().toISOString(), expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    if (saved.error) return fail("Server error", 500);
    // WhatsApp: the owner sends the code TO the shop, which proves the number is theirs
    if (channel === "whatsapp") return Response.json({ send: `VERIFY ${fresh}` });
    try { await sendSms(e164, `Your verification code is ${fresh}`); }
    catch (e) { console.error(e); return fail("Could not send the SMS", 502); }
    return Response.json({ sent: true });
  }

  if (action === "confirm" && channel === "phone") {
    if (!v || Date.parse(v.expires_at) < Date.now()) return fail("Code expired. Request a new one");
    if (v.attempts >= 5) return fail("Too many tries. Request a new code", 429);
    // Count the try atomically so parallel guesses cannot dodge the limit
    const counted = await s.from("verification_codes").update({ attempts: v.attempts + 1 })
      .eq("owner_id", owner).eq("channel", channel).eq("attempts", v.attempts).select("attempts");
    if (!counted.data?.length) return fail("Try again", 409);
    if (v.code_hash !== hashCode(String(code))) return fail("Wrong code");
    const saved = await s.from("owner_contacts")
      .upsert({ owner_id: owner, phone: v.number, phone_verified: true });
    if (saved.error) return fail("Server error", 500);
    await s.from("verification_codes").delete().eq("owner_id", owner).eq("channel", channel);
    return Response.json({ verified: true });
  }
  return fail("Unknown action");
}
