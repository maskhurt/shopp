import { db, env, toKenyanE164 } from "../../../lib/shop";

const fail = (error: string, status = 400) => Response.json({ error }, { status });

// Only the signed-in owner can save, so no SMS code is needed
export async function POST(req: Request) {
  const s = db();
  const token = req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
  const { data } = await s.auth.getUser(token);
  const owner = env("SHOP_OWNER_ID");
  if (data.user?.id !== owner) return fail("Not allowed. Check SHOP_OWNER_ID in Vercel.", 401);

  const body = await req.json();
  const phone = toKenyanE164(String(body.phone));
  const whatsapp = toKenyanE164(String(body.whatsapp));
  if (!phone || !whatsapp) return fail("Enter Kenyan mobile numbers, such as 0712 345 678");

  const saved = await s.from("owner_contacts")
    .upsert({ owner_id: owner, phone, whatsapp, phone_verified: true, whatsapp_verified: true });
  if (saved.error) return fail("Could not save. Try again.", 500);
  return Response.json({ phone, whatsapp });
}
