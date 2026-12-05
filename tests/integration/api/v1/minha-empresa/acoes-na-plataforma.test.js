import sharp from "sharp";
import database from "infra/database.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import credencial from "pages/api/v1/minha-empresa/credencial.js";
import sessaoNaPlataforma from "pages/api/v1/minha-empresa/sessao-na-plataforma.js";
import historico from "pages/api/v1/minha-empresa/acoes-na-plataforma/index.js";
import tela from "pages/api/v1/minha-empresa/acoes-na-plataforma/[acao_id].js";
import { chamar } from "tests/rota.js";
import { usarSessaoSimulada } from "tests/integration/sessao-simulada.js";

// O histórico das ações do Shoyu na plataforma, com a tela (issue #97, ADR
// 0003, "Tudo fica gravado"). Num Chromium de verdade contra o gov.br e o
// Compras.gov.br de mentira (tests/integration/sessao-simulada.js).
jest.setTimeout(60_000);

const TELEFONES = ["+5500000000971", "+5500000000972"];

const sim = usarSessaoSimulada({
  telefones: TELEFONES,
  rotas: { credencial, sessaoNaPlataforma },
});

function listar(cookies) {
  return chamar(historico, { cookies });
}

function verTela(cookies, acaoId) {
  return chamar(tela, { cookies, query: { acao_id: acaoId } });
}

// A ação mais nova com esse nome.
async function acao(cookies, nome) {
  const { corpo } = await listar(cookies);

  return corpo.acoes.find((cada) => cada.acao === nome);
}

// Quantos pixels da foto têm a cor (a foto é JPEG: cor aproximada).
async function pixelsDaCor(imagem, [r, g, b]) {
  const { data, info } = await sharp(imagem)
    .raw()
    .toBuffer({ resolveWithObject: true });
  let total = 0;

  for (let i = 0; i < data.length; i += info.channels) {
    const perto =
      Math.abs(data[i] - r) < 60 &&
      Math.abs(data[i + 1] - g) < 60 &&
      Math.abs(data[i + 2] - b) < 60;
    if (perto) total++;
  }

  return total;
}

const VERDE = [0, 255, 0];
const AZUL = [0, 0, 255];

test("sem entrar no Shoyu, nada feito", async () => {
  expect((await listar()).status).toBe(401);
});

test("antes de o Shoyu entrar, o histórico vem vazio", async () => {
  const { cookies } = await sim.entrarNoShoyu();

  expect((await listar(cookies)).corpo).toEqual({ acoes: [] });
});

test("cada passo da primeira entrada aparece no histórico, com a tela", async () => {
  const { cookies } = await sim.entrarNoShoyu();
  await sim.primeiraEntrada(cookies);

  const { corpo } = await listar(cookies);

  // Da mais nova para a mais velha; esperar a aprovação não se repete a
  // cada pergunta do painel.
  expect(corpo.acoes.map((cada) => cada.acao)).toEqual([
    "entrou_como_empresa",
    "pediu_aprovacao",
    "preencheu_a_senha",
    "preencheu_o_cpf",
    "entrou_com_govbr",
    "abriu_o_perfil_do_fornecedor",
    "abriu_a_entrada",
  ]);
  expect(corpo.acoes[0]).toEqual({
    id: expect.any(String),
    acao: "entrou_como_empresa",
    descricao: "Entrou no Compras.gov.br como a sua empresa",
    detalhe: null,
    endereco: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/area$/),
    tem_tela: true,
    feita_em: expect.any(String),
  });
  expect(corpo.acoes.every((cada) => cada.tem_tela)).toBe(true);

  const foto = await verTela(cookies, corpo.acoes[0].id);
  expect(foto.status).toBe(200);
  expect(foto.cabecalhos["content-type"]).toBe("image/jpeg");
  expect(foto.bruto.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
});

test("a tela da senha sai com a senha e o CPF cobertos", async () => {
  const { cookies } = await sim.entrarNoShoyu();
  await sim.entrar(cookies);

  for (const nome of ["preencheu_a_senha", "preencheu_o_cpf"]) {
    const { bruto } = await verTela(cookies, (await acao(cookies, nome)).id);

    // O bloco de controle aparece: a foto é da tela de verdade.
    expect(await pixelsDaCor(bruto, AZUL)).toBeGreaterThan(1000);
    // Os campos e o CPF escrito são verdes na plataforma simulada: nada
    // verde sobra na foto.
    expect(await pixelsDaCor(bruto, VERDE)).toBe(0);
  }
});

test("a área do fornecedor sai com o CPF coberto, mesmo dentro dos frames", async () => {
  const { cookies } = await sim.entrarNoShoyu();
  await sim.primeiraEntrada(cookies);

  const { bruto } = await verTela(
    cookies,
    (await acao(cookies, "entrou_como_empresa")).id,
  );

  // O cabeçalho da área (um frame) mostra "Usuário: <CPF> - <nome>", verde
  // na plataforma simulada.
  expect(await pixelsDaCor(bruto, AZUL)).toBeGreaterThan(1000);
  expect(await pixelsDaCor(bruto, VERDE)).toBe(0);
});

test("o código do app sai coberto na tela", async () => {
  sim.plataforma.estado.segundoFator = "codigo";
  const { cookies } = await sim.entrarNoShoyu();
  await sim.entrar(cookies);
  await sim.entrar(cookies, { codigo: sim.plataforma.estado.codigo });

  const { bruto } = await verTela(
    cookies,
    (await acao(cookies, "digitou_o_codigo")).id,
  );

  expect(await pixelsDaCor(bruto, AZUL)).toBeGreaterThan(1000);
  expect(await pixelsDaCor(bruto, VERDE)).toBe(0);
});

test("chamou a pessoa: o histórico diz o motivo, com a tela", async () => {
  sim.plataforma.estado.captcha = true;
  const { cookies } = await sim.entrarNoShoyu();
  await sim.entrar(cookies);

  const chamou = await acao(cookies, "chamou_voce");

  expect(chamou.descricao).toBe(
    "Parou e chamou você para resolver na tela ao vivo",
  );
  expect(chamou.detalhe).toMatch(/anti-robô/);
  expect(chamou.tem_tela).toBe(true);
});

test("parou: o histórico diz o motivo", async () => {
  const { cookies } = await sim.entrarNoShoyu();
  sim.plataforma.estado.senha = "outra-senha";
  await sim.entrar(cookies);

  const parou = await acao(cookies, "parou");

  expect(parou.descricao).toBe("Parou e chamou você");
  expect(parou.detalhe).toMatch(/CPF ou a senha/);
});

test("o endereço da tela vai sem a consulta (tíquetes do login)", async () => {
  const { cookies } = await sim.entrarNoShoyu();
  await sim.primeiraEntrada(cookies);

  const { corpo } = await listar(cookies);

  expect(corpo.acoes.every((cada) => !cada.endereco.includes("?"))).toBe(true);
});

describe("só o Usuário que entregou a credencial vê", () => {
  test("outro Usuário da mesma empresa não vê a lista nem a tela", async () => {
    const dono = await sim.entrarNoShoyu();
    await sim.entrar(dono.cookies);
    const primeira = (await listar(dono.cookies)).corpo.acoes[0];

    const outro = await sim.entrarNoShoyu({
      telefone: TELEFONES[1],
      guardarCredencial: false,
    });

    expect((await listar(outro.cookies)).corpo).toEqual({ acoes: [] });
    expect((await verTela(outro.cookies, primeira.id)).status).toBe(404);
  });

  test("id que não é de ação nenhuma: 404", async () => {
    const { cookies } = await sim.entrarNoShoyu();

    expect((await verTela(cookies, "nao-e-um-id")).status).toBe(404);
    expect(
      (await verTela(cookies, "00000000-0000-0000-0000-000000000000")).status,
    ).toBe(404);
  });
});

describe("quando o histórico sai", () => {
  test("apagar a credencial mantém o histórico: é o registro do que o Shoyu fez", async () => {
    const { cookies } = await sim.entrarNoShoyu();
    await sim.primeiraEntrada(cookies);

    await chamar(credencial, { metodo: "DELETE", cookies });

    expect((await listar(cookies)).corpo.acoes).toHaveLength(7);
  });

  test("deixar de acompanhar a empresa apaga o histórico dela", async () => {
    const { conta, cookies } = await sim.entrarNoShoyu();
    await sim.entrar(cookies);

    await empresaDoUsuario.sair(conta.id);

    const restantes = await database.query({
      text: "SELECT count(*)::int AS total FROM acoes_na_plataforma WHERE usuario_id = $1;",
      values: [conta.id],
    });
    expect(restantes.rows[0].total).toBe(0);
  });
});
