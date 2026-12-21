import {
  ErroDaApi,
  buscarChance,
  buscarChavesMcp,
  criarChaveMcp,
  revogarChaveMcp,
} from "models/cliente.js";

// Issue #140, fatias 3 e 6: o cofre de chaves confere a resposta do
// servidor (erro vira ErroDaApi com a explicação, para a tela mostrar) e a
// chance vem da rota da sessão.
function fetchQueResponde(status, corpo) {
  const chamadas = [];

  async function fetch(url, opcoes = {}) {
    chamadas.push({ url, metodo: opcoes.method ?? "GET", corpo: opcoes.body });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => corpo,
    };
  }

  return { fetch, chamadas };
}

test("buscarChance pede a rota da sessão", async () => {
  const { fetch, chamadas } = fetchQueResponde(200, {
    chance: { estado: "bloqueado_plano_pro", chance: null },
  });

  const corpo = await buscarChance({ fetch });

  expect(chamadas).toEqual([
    { url: "/api/v1/minha-empresa/chance", metodo: "GET", corpo: undefined },
  ]);
  expect(corpo.chance.estado).toBe("bloqueado_plano_pro");
});

test("revogar confere a resposta: erro do servidor lança com a explicação", async () => {
  const { fetch } = fetchQueResponde(500, {
    erro: "Não foi possível revogar agora.",
  });

  await expect(revogarChaveMcp("chave-1", { fetch })).rejects.toThrow(
    ErroDaApi,
  );
  await expect(revogarChaveMcp("chave-1", { fetch })).rejects.toMatchObject({
    explicacao: "Não foi possível revogar agora.",
  });
});

test("criar e listar chaves lançam no erro em vez de fingir sucesso", async () => {
  const { fetch } = fetchQueResponde(409, {
    erro: "Escolha a sua empresa antes.",
  });

  await expect(criarChaveMcp("assistente", { fetch })).rejects.toMatchObject({
    explicacao: "Escolha a sua empresa antes.",
  });
  await expect(buscarChavesMcp({ fetch })).rejects.toThrow(ErroDaApi);
});

test("criar manda o nome e devolve a chave da resposta", async () => {
  const { fetch, chamadas } = fetchQueResponde(201, {
    chave: { id: "1", nome: "assistente", chave: "shoyu_teste" },
  });

  const corpo = await criarChaveMcp("assistente", { fetch });

  expect(JSON.parse(chamadas[0].corpo)).toEqual({ nome: "assistente" });
  expect(corpo.chave.chave).toBe("shoyu_teste");
});
