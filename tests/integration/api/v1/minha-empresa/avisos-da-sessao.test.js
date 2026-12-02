import database from "infra/database.js";
import avisosModel from "models/avisos.js";
import credencial from "pages/api/v1/minha-empresa/credencial.js";
import sessaoNaPlataforma from "pages/api/v1/minha-empresa/sessao-na-plataforma.js";
import avisos from "pages/api/v1/minha-empresa/avisos/index.js";
import { chamar } from "tests/rota.js";
import { usarSessaoSimulada } from "tests/integration/sessao-simulada.js";

// Parar e chamar a pessoa (issue #98, ADR 0003): quando a tela foge do
// esperado, a Sessão na plataforma para, não repete nada, e o Shoyu manda
// um Aviso no painel e por e-mail. Num Chromium de verdade contra o gov.br e
// o Compras.gov.br de mentira (tests/integration/sessao-simulada.js).
jest.setTimeout(60_000);

const sim = usarSessaoSimulada({
  telefones: ["+5500000000981"],
  rotas: { credencial, sessaoNaPlataforma },
});

async function avisosDaSessao(cookies) {
  const { corpo } = await chamar(avisos, { cookies });

  return corpo.avisos.filter((aviso) => aviso.tipo === "sessao");
}

test("tela desconhecida: para e avisa a pessoa", async () => {
  sim.plataforma.estado.telaEstranha = true;
  const { cookies } = await sim.entrarNoShoyu();

  await sim.entrar(cookies);

  expect(await avisosDaSessao(cookies)).toEqual([
    {
      id: expect.any(String),
      tipo: "sessao",
      criado_em: expect.any(String),
      lido: false,
      estado: "parou",
      motivo: expect.stringMatching(/tela que não conhece/),
    },
  ]);
});

test("captcha: avisa uma vez, por mais que o painel pergunte", async () => {
  sim.plataforma.estado.captcha = true;
  const { cookies } = await sim.entrarNoShoyu();

  await sim.entrar(cookies);
  await sim.entrar(cookies);
  await sim.entrar(cookies);

  const chamados = await avisosDaSessao(cookies);
  expect(chamados).toHaveLength(1);
  expect(chamados[0]).toMatchObject({
    estado: "aguardando_pessoa",
    motivo: expect.stringMatching(/anti-robô/),
  });
  // E o Shoyu não tentou nada enquanto isso.
  expect(sim.plataforma.estado.preenchimentos).toEqual([]);
});

test("o gov.br pede o código de novo no relogin: avisa a pessoa", async () => {
  sim.plataforma.estado.segundoFator = "codigo";
  const { cookies } = await sim.entrarNoShoyu();
  await sim.entrar(cookies);
  await sim.entrar(cookies, { codigo: sim.plataforma.estado.codigo });
  // O gov.br esquece o dispositivo confiável e o login cai.
  sim.plataforma.estado.confiaveis.clear();
  sim.plataforma.derrubarSessoes();

  const relogin = await sim.entrar(cookies);

  expect(relogin.corpo.sessao.estado).toBe("aguardando_codigo");
  // Dois chamados: o código da primeira entrada e o do relogin.
  const chamados = await avisosDaSessao(cookies);
  expect(chamados.map((aviso) => aviso.estado)).toEqual([
    "aguardando_codigo",
    "aguardando_codigo",
  ]);
});

test("a primeira entrada, esperando a aprovação no celular, não avisa", async () => {
  const { cookies } = await sim.entrarNoShoyu();

  await sim.primeiraEntrada(cookies);

  expect(await avisosDaSessao(cookies)).toEqual([]);
});

test("parar de novo depois de tentar avisa de novo", async () => {
  const { cookies } = await sim.entrarNoShoyu();
  sim.plataforma.estado.senha = "outra-senha";

  await sim.entrar(cookies);
  await sim.entrar(cookies);

  expect(await avisosDaSessao(cookies)).toHaveLength(2);
  // Cada tentativa preencheu a senha uma vez só.
  expect(
    sim.plataforma.estado.preenchimentos.filter((campo) => campo === "senha"),
  ).toHaveLength(2);
});

test("o aviso vai por e-mail, com o link do painel", async () => {
  const { conta, cookies } = await sim.entrarNoShoyu();
  await database.query({
    text: "UPDATE usuarios SET email = $2 WHERE id = $1;",
    values: [conta.id, "pessoa-98@exemplo.com.br"],
  });
  sim.plataforma.estado.telaEstranha = true;
  await sim.entrar(cookies);

  const ambiente = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_REMETENTE: process.env.EMAIL_REMETENTE,
    SHOYU_URL: process.env.SHOYU_URL,
  };
  process.env.RESEND_API_KEY = "chave-de-teste";
  process.env.EMAIL_REMETENTE = "Shoyu <avisos@exemplo.com.br>";
  process.env.SHOYU_URL = "https://shoyu.exemplo.com.br";
  const enviados = [];

  try {
    await avisosModel.enviarEmails({
      fetch: async (url, opcoes) => {
        enviados.push(JSON.parse(opcoes.body));

        return new Response("{}", { status: 200 });
      },
    });
  } finally {
    for (const [nome, valor] of Object.entries(ambiente)) {
      if (valor === undefined) delete process.env[nome];
      else process.env[nome] = valor;
    }
  }

  const [aviso] = await avisosDaSessao(cookies);
  const daPessoa = enviados.filter((envio) =>
    envio.to.includes("pessoa-98@exemplo.com.br"),
  );
  expect(daPessoa).toHaveLength(1);
  expect(daPessoa[0].subject).toBe("O Shoyu parou no Compras.gov.br");
  expect(daPessoa[0].text).toMatch(/tela que não conhece/);
  expect(daPessoa[0].text).toContain(
    `https://shoyu.exemplo.com.br/app#aviso-${aviso.id}`,
  );
  // O e-mail não leva a credencial.
  expect(daPessoa[0].text).not.toContain(sim.plataforma.estado.cpf);
  expect(daPessoa[0].text).not.toContain(sim.plataforma.estado.senha);
});
