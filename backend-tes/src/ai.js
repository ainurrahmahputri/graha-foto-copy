/* Penghubung ke layanan AI (tim Python). Dua-duanya opsional:
   tanpa AI_URL atau saat AI mati, sistem tetap jalan dengan jalur cadangan. */

const rupiah = (n) => "Rp " + Math.round(n).toLocaleString("id-ID");

async function post(url, form, timeoutMs) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: "POST", body: form, signal: ctl.signal });
    if (!res.ok) throw new Error("AI membalas " + res.status);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

const blob = (buffer, type) => new Blob([buffer], { type: type || "application/octet-stream" });

export function createAi({ aiUrl, timeoutMs = 15000 }) {
  const base = aiUrl.replace(/\/$/, "");

  return {
    enabled: !!base,

    /* Cek bukti bayar. Hasil: { ok: true, ai } atau { ok: false, reasons }.
       Kontrak jawaban AI ada di docs/API.md bagian "Cek bukti bayar dengan AI". */
    async checkProof({ buffer, type, total }) {
      const manual = { manual: true, note: "AI sedang tidak tersedia, jadi admin yang akan cek buktimu." };
      if (!base) return { ok: true, ai: manual };
      let r;
      try {
        const fd = new FormData();
        fd.append("file", blob(buffer, type), "bukti.jpg");
        fd.append("total", String(total));
        r = await post(base + "/check", fd, timeoutMs);
      } catch {
        return { ok: true, ai: manual };
      }
      if (!r || typeof r !== "object") return { ok: true, ai: manual };

      if (r.is_payment_proof === false) return { ok: false, reasons: ["Gambar tidak terbaca sebagai bukti pembayaran."] };
      const reasons = [];
      if (r.successful === false) reasons.push("Status transaksi di bukti tidak terlihat berhasil.");
      const amount = Number(r.amount);
      if (!r.amount || !Number.isFinite(amount)) reasons.push("Nominal di bukti tidak terbaca.");
      else if (Math.round(amount) !== Math.round(total))
        reasons.push(`Nominal di bukti ${rupiah(amount)} tidak sama dengan total pesanan ${rupiah(total)}.`);
      if (r.suspicious === true) reasons.push("Bukti terindikasi diedit atau tidak asli.");
      if (reasons.length) return { ok: false, reasons };

      return {
        ok: true,
        ai: {
          manual: false, match: true, amount, method: r.method ?? null,
          datetime: r.datetime ?? null, note: typeof r.note === "string" ? r.note : "",
        },
      };
    },

    /* Tentukan harga dari analisis dokumen. Hasil: angka rupiah, atau null kalau AI tidak bisa.
       ASUMSI kontrak (sepakati dengan tim AI): POST {AI_URL}/price, multipart:
         data  = JSON { color, size, sides, copies, bind, files: [{ name, pages }] }
         files = berkas pesanan (urutan sama)
       Jawaban: JSON { "total": <angka rupiah, bulat> } */
    async priceOrder({ order, files }) {
      if (!base) return null;
      try {
        const fd = new FormData();
        const { color, size, sides, copies, bind } = order;
        fd.append("data", JSON.stringify({
          color, size, sides, copies, bind,
          files: order.files.map((f) => ({ name: f.name, pages: f.pages })),
        }));
        files.forEach((f) => fd.append("files", blob(f.buffer, f.type), f.name));
        const r = await post(base + "/price", fd, timeoutMs);
        const total = typeof r?.total === "number" ? Math.round(r.total) : NaN; // harus angka, null/teks jangan jadi Rp 0
        return Number.isFinite(total) && total >= 0 && total <= 100_000_000 ? total : null;
      } catch {
        return null;
      }
    },
  };
}
