// Precisa do banco (npm run services:up) e do servidor (npm run dev) no ar.
test("GET /api/v1/status mostra a versão do Postgres e as conexões abertas", async () => {
  const resposta = await fetch("http://localhost:3000/api/v1/status");

  expect(resposta.status).toBe(200);

  const corpo = await resposta.json();

  const atualizadoEm = new Date(corpo.atualizadoEm).toISOString();
  expect(corpo.atualizadoEm).toBe(atualizadoEm);

  expect(corpo.dependencias.banco.versao).toBe("17.6");
  expect(corpo.dependencias.banco.conexoesMaximas).toBe(100);
  // Só a conexão da própria consulta: nenhuma ficou aberta para trás.
  expect(corpo.dependencias.banco.conexoesAbertas).toBe(1);
});
