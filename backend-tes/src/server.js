import { loadConfig } from "./config.js";
import { createApp } from "./app.js";
import { createService } from "./service.js";
import { createAi } from "./ai.js";
import { createMemoryRepo } from "./repo/memory.js";
import { createSupabaseRepo } from "./repo/supabase.js";

const { config, problems } = loadConfig();
if (problems.length) {
  console.error("Server tidak bisa dijalankan:\n- " + problems.join("\n- "));
  process.exit(1);
}

const repo = config.dbMode === "supabase"
  ? createSupabaseRepo({ url: config.supabaseUrl, key: config.supabaseKey })
  : createMemoryRepo();
const ai = createAi({ aiUrl: config.aiUrl, timeoutMs: config.aiTimeoutMs });
const service = createService({ repo, config, ai });
const app = createApp({ service, config });

process.on("unhandledRejection", (e) => console.error("unhandledRejection:", e));

app.listen(config.port, () => {
  console.log(`Graha backend jalan di port ${config.port}`);
  console.log(`Penyimpanan: ${repo.kind}${repo.kind === "memory" ? " (data hilang saat server mati)" : ""}`);
  console.log(`Layanan AI: ${ai.enabled ? config.aiUrl : "tidak dipakai (harga tarif tetap, bukti dicek manual)"}`);
  console.log(`Frontend yang diizinkan: ${config.corsOrigins.join(", ")}`);
  config.warnings.forEach((w) => console.warn("PERHATIAN:", w));
  service.recoverStuck()
    .then((n) => n && console.log(`${n} pesanan yang tersangkut "menghitung" sudah diberi harga.`))
    .catch((e) => console.error("recoverStuck gagal:", e.message));
});
