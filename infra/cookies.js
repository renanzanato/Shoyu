// Monta o cabeçalho Set-Cookie dos cookies do login. Todos são httpOnly (o
// JavaScript da página não lê, então um script injetado não rouba a
// sessão) e SameSite=Lax (outro site não manda o cookie num POST ou fetch;
// só ao seguir um link, o que a volta do Google precisa). Em produção vão
// só por HTTPS. Para ler, o Next já entrega request.cookies.

function criar(nome, valor, { segundos }) {
  const partes = [
    `${nome}=${encodeURIComponent(valor)}`,
    "Path=/",
    `Max-Age=${segundos}`,
    "HttpOnly",
    "SameSite=Lax",
  ];

  if (process.env.NODE_ENV === "production") partes.push("Secure");

  return partes.join("; ");
}

function apagar(nome) {
  return criar(nome, "", { segundos: 0 });
}

exports.criar = criar;
exports.apagar = apagar;
