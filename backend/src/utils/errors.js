// Error dengan status < 500 ditampilkan apa adanya oleh middleware/error.js.

export class ValidasiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "ValidasiError";
    this.status = status;
  }
}

export class TidakDitemukanError extends Error {
  constructor(message = "Pesanan tidak ditemukan.") {
    super(message);
    this.name = "TidakDitemukanError";
    this.status = 404;
  }
}
