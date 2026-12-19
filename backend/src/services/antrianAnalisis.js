/*
  Antrian analisis di memori dengan batas jumlah yang berjalan bersamaan.
  - Satu kode pesanan tidak pernah masuk antrian dua kali.
  - Error satu pesanan tidak menghentikan antrian.
  Cukup untuk satu server (Railway, 1 instance). Pesanan yang tertinggal karena server
  restart dipulihkan oleh pulihkanAnalisis() saat start dan oleh penyapu berkala.
*/
export function buatAntrian({ proses, konkurensi = 2, log = console }) {
  const menunggu = [];
  const terdaftar = new Set();
  let berjalan = 0;
  let penunggu = [];

  const kosong = () => berjalan === 0 && menunggu.length === 0;

  function pompa() {
    while (berjalan < konkurensi && menunggu.length) {
      const code = menunggu.shift();
      berjalan++;
      Promise.resolve()
        .then(() => proses(code))
        .catch((err) => log.error?.(`[analisis] ${code} error tak terduga:`, err))
        .finally(() => {
          berjalan--;
          terdaftar.delete(code);
          pompa();
          if (kosong()) {
            penunggu.forEach((r) => r());
            penunggu = [];
          }
        });
    }
  }

  return {
    /** Memasukkan pesanan ke antrian. false bila sudah ada di antrian. */
    jadwalkan(code) {
      if (terdaftar.has(code)) return false;
      terdaftar.add(code);
      menunggu.push(code);
      pompa();
      return true;
    },
    adaDiAntrian: (code) => terdaftar.has(code),
    /** Promise yang selesai saat antrian kosong (dipakai pengujian dan saat server berhenti). */
    tunggu: () => (kosong() ? Promise.resolve() : new Promise((r) => penunggu.push(r))),
    get status() {
      return { berjalan, menunggu: menunggu.length, konkurensi };
    },
  };
}
