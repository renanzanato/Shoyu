const janelas = new Map();
function permitido(chave, limite, janelaMs, agora = Date.now()) {
  const atual = janelas.get(chave);
  if (!atual || agora - atual.inicio >= janelaMs) {
    janelas.set(chave, { inicio: agora, total: 1 });
    return true;
  }
  if (atual.total >= limite) return false;
  atual.total += 1;
  return true;
}
function ipDaRequisicao(request) {
  const encaminhado = request.headers["x-forwarded-for"];
  return String(encaminhado || request.socket?.remoteAddress || "sem-ip")
    .split(",")[0]
    .trim();
}
module.exports = { permitido, ipDaRequisicao };
