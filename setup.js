// Vercel runs this before the build. It copies each file into the folder Next.js expects.
const fs = require("fs");
const path = require("path");

const files = {
  "page-test.tsx": "app/test/page.tsx",
  "route-test.ts": "app/api/test/route.ts",
  "page-reports.tsx": "app/page.tsx",
  "page-stock.tsx": "app/stock/page.tsx",
  "page-settings.tsx": "app/settings/page.tsx",
  "page-offline.tsx": "app/offline/page.tsx",
  "route-whatsapp.ts": "app/api/whatsapp/route.ts",
  "route-voice.ts": "app/api/voice/route.ts",
  "route-contacts.ts": "app/api/contacts/route.ts",
  "route-cron.ts": "app/api/cron/route.ts",
  "layout.tsx": "app/layout.tsx",
  "shell.tsx": "app/shell.tsx",
  "manifest.ts": "app/manifest.ts",
  "globals.css": "app/globals.css",
  "css.d.ts": "app/css.d.ts",
  "agent.ts": "lib/agent.ts",
  "alerts.ts": "lib/alerts.ts",
  "calls.ts": "lib/calls.ts",
  "shop.ts": "lib/shop.ts",
  "sw.js": "public/sw.js",
  "icon-192.png": "public/icon-192.png",
  "icon-512.png": "public/icon-512.png",
  "apple-icon.png": "public/apple-icon.png",
};

for (const [from, to] of Object.entries(files)) {
  if (!fs.existsSync(from)) throw new Error(`Missing file: ${from}. Upload it to the repo.`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}
