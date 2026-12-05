import database from "infra/database.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import empresaModel from "models/empresa.js";
import credencial from "pages/api/v1/minha-empresa/credencial.js";
import sessaoNaPlataforma from "pages/api/v1/minha-empresa/sessao-na-plataforma.js";
import cron from "pages/api/v1/cron/index.js";
import { chamar } from "tests/rota.js";
import { usarSessaoSimulada } from "tests/integration/sessao-simulada.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";
import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";

// A Sessão na plataforma (issue #96, ADR 0003), num Chromium de verdade
// contra um gov.br e um Compras.gov.br de mentira
// (tests/integration/sessao-simulada.js).
jest.setTimeout(60_000);

const sim = usarSessaoSimulada({
  telefones: ["+5500000000961", "+5500000000962"],
  rotas: { credencial, sessaoNaPlataforma },
});
const { CNPJ, OUTRO_CNPJ, entrarNoShoyu, guardar, entrar, perfis, linha } = sim;
const { primeiraEntrada } = sim;

describe("antes de entrar", () => {
  test("sem entrar no Shoyu, nada feito", async () => {
    expect((await chamar(sessaoNaPlataforma)).status).toBe(401);
  });

  test("sem credencial no cofre, não entra", async () => {
    const { cookies } = await entrarNoShoyu({ guardarCredencial: false });

    const resposta = await entrar(cookies);

    expect(resposta.status).toBe(400);
    expect(resposta.corpo.erro).toMatch(/credencial/i);
    expect(perfis()).toEqual([]);
  });

  test("sem navegador configurado, responde 503 com texto neutro", async () => {
    const { cookies } = await entrarNoShoyu();
    delete process.env.NAVEGADOR_PROVEDOR;

    const resposta = await entrar(cookies);

    expect(resposta.status).toBe(503);
    expect(resposta.corpo.erro).not.toMatch(/NAVEGADOR_PROVEDOR/);
  });

  test("antes da primeira entrada, a sessão vem vazia", async () => {
    const { cookies } = await entrarNoShoyu();

    const resposta = await chamar(sessaoNaPlataforma, { cookies });

    expect(resposta.corpo).toEqual({ sessao: null });
  });
});

describe("primeira entrada", () => {
  test("espera a aprovação no app gov.br e entra como a empresa", async () => {
    const { cookies } = await entrarNoShoyu();

    const entrou = await primeiraEntrada(cookies);

    expect(entrou.corpo.sessao).toEqual({
      estado: "pronta",
      motivo: null,
      pronta_em: expect.any(String),
      atualizada_em: expect.any(String),
      tela_ao_vivo: null,
    });
    // Marcou "não pedir de novo neste navegador": dispositivo confiável.
    expect(sim.plataforma.estado.dispositivosConfiaveis).toBe(1);
    // Entrou e desligou o navegador: o perfil fica salvo.
    expect((await linha()).navegador_id).toBeNull();
    expect(perfis()).toHaveLength(1);
  });

  test("com o código do app gov.br, digitado pela pessoa", async () => {
    sim.plataforma.estado.segundoFator = "codigo";
    const { cookies } = await entrarNoShoyu();

    const pedindo = await entrar(cookies);
    expect(pedindo.corpo.sessao.estado).toBe("aguardando_codigo");

    const entrou = await entrar(cookies, {
      codigo: sim.plataforma.estado.codigo,
    });

    expect(entrou.corpo.sessao.estado).toBe("pronta");
    expect(sim.plataforma.estado.dispositivosConfiaveis).toBe(1);
  });

  test("código recusado: para, sem tentar de novo", async () => {
    sim.plataforma.estado.segundoFator = "codigo";
    const { cookies } = await entrarNoShoyu();
    await entrar(cookies);

    const recusado = await entrar(cookies, { codigo: "000000" });

    expect(recusado.corpo.sessao.estado).toBe("parou");
    expect(recusado.corpo.sessao.motivo).toMatch(/código/);
    expect(
      sim.plataforma.estado.preenchimentos.filter((p) => p === "codigo"),
    ).toHaveLength(1);
  });

  test("código só quando o gov.br pede, e com 6 números", async () => {
    const { cookies } = await entrarNoShoyu();

    expect((await entrar(cookies, { codigo: "12" })).status).toBe(400);
    expect((await entrar(cookies, { codigo: "123456" })).status).toBe(400);
  });

  test("senha recusada: para e pede para conferir a credencial", async () => {
    const { cookies } = await entrarNoShoyu();
    sim.plataforma.estado.senha = "outra-senha";

    const resposta = await entrar(cookies);

    expect(resposta.corpo.sessao.estado).toBe("parou");
    expect(resposta.corpo.sessao.motivo).toMatch(/CPF ou a senha/);
    // Tentou uma vez só.
    expect(
      sim.plataforma.estado.preenchimentos.filter((p) => p === "senha"),
    ).toHaveLength(1);
  });

  test("captcha: espera a pessoa, sem contornar nem mexer na tela", async () => {
    sim.plataforma.estado.captcha = true;
    const { cookies } = await entrarNoShoyu();

    const resposta = await entrar(cookies);

    expect(resposta.corpo.sessao.estado).toBe("aguardando_pessoa");
    expect(resposta.corpo.sessao.motivo).toMatch(/anti-robô/);
    // O navegador fica ligado para a pessoa resolver.
    expect((await linha()).navegador_id).not.toBeNull();

    // O painel pergunta de novo: com o desafio na tela, nada acontece.
    const deNovo = await entrar(cookies);
    expect(deNovo.corpo.sessao.estado).toBe("aguardando_pessoa");
    expect(sim.plataforma.estado.preenchimentos).toEqual([]);
  });

  test("a pessoa resolve o captcha e o Shoyu continua de onde parou", async () => {
    sim.plataforma.estado.captcha = true;
    const { cookies } = await entrarNoShoyu();
    await entrar(cookies);

    sim.plataforma.resolverCaptcha();
    const continuou = await sim.esperarSair(cookies, "aguardando_pessoa");

    expect(continuou.corpo.sessao.estado).toBe("aguardando_aprovacao");
    expect(sim.plataforma.estado.preenchimentos).toEqual(["cpf", "senha"]);
  });

  test("tela desconhecida: para, desliga e não repete nada", async () => {
    sim.plataforma.estado.telaEstranha = true;
    const { cookies } = await entrarNoShoyu();

    const resposta = await entrar(cookies);

    expect(resposta.corpo.sessao.estado).toBe("parou");
    expect(resposta.corpo.sessao.motivo).toMatch(/tela que não conhece/);
    expect((await linha()).navegador_id).toBeNull();
    // Olhar de novo não mexe em nada.
    await chamar(sessaoNaPlataforma, { cookies });
    expect(sim.plataforma.estado.preenchimentos).toEqual(["cpf", "senha"]);
  });

  test("o CPF representa várias empresas: escolhe a do Usuário", async () => {
    sim.plataforma.estado.cnpjs = [OUTRO_CNPJ, CNPJ];
    const { cookies } = await entrarNoShoyu();

    const entrou = await primeiraEntrada(cookies);

    expect(entrou.corpo.sessao.estado).toBe("pronta");
  });

  test("o CPF não representa a empresa: para, sem entrar como outra", async () => {
    sim.plataforma.estado.cnpjs = [OUTRO_CNPJ];
    const { cookies } = await entrarNoShoyu();

    const parou = await primeiraEntrada(cookies);

    expect(parou.corpo.sessao.estado).toBe("parou");
    expect(parou.corpo.sessao.motivo).toMatch(/não como a sua empresa/);
  });

  test("o CPF não tem acesso de fornecedor: para e aponta o SICAF", async () => {
    sim.plataforma.estado.semAcessoDeFornecedor = true;
    const { cookies } = await entrarNoShoyu();

    const parou = await primeiraEntrada(cookies);

    expect(parou.corpo.sessao.estado).toBe("parou");
    expect(parou.corpo.sessao.motivo).toMatch(/SICAF/);
    expect((await linha()).navegador_id).toBeNull();
  });

  test("a espera pela aprovação acaba no tempo", async () => {
    const { cookies } = await entrarNoShoyu();
    await entrar(cookies);
    await database.query(
      "UPDATE sessoes_na_plataforma SET ligado_em = now() - interval '10 minutes';",
    );

    const resposta = await entrar(cookies);

    expect(resposta.corpo.sessao.estado).toBe("parou");
    expect(resposta.corpo.sessao.motivo).toMatch(/passou do tempo/);
    expect((await linha()).navegador_id).toBeNull();
  });
});

describe("depois da primeira entrada", () => {
  test("com o login caído, entra de novo sozinho, sem o celular", async () => {
    const { cookies } = await entrarNoShoyu();
    await primeiraEntrada(cookies);
    sim.plataforma.derrubarSessoes();

    const resposta = await entrar(cookies);

    expect(resposta.corpo.sessao.estado).toBe("pronta");
    expect(sim.plataforma.estado.pedidosDeSegundoFator).toBe(1);
  });
});

describe("empresas diferentes (#82)", () => {
  afterEach(async () => {
    await database.query({
      text: "DELETE FROM empresas WHERE cnpj = $1;",
      values: [OUTRO_CNPJ],
    });
  });

  test("não dividem navegador, cookies nem disco", async () => {
    // O mesmo CPF representa as duas empresas, como um contador.
    sim.plataforma.estado.cnpjs = [CNPJ, OUTRO_CNPJ];
    const umaEmpresa = await entrarNoShoyu();
    await primeiraEntrada(umaEmpresa.cookies);
    const outra = await entrarNoShoyu({
      telefone: "+5500000000962",
      guardarCredencial: false,
    });
    await empresaModel.salvar(
      await empresaDaReceita({ ...ativa, cnpj: OUTRO_CNPJ }),
    );
    await empresaDoUsuario.confirmar(outra.conta.id, OUTRO_CNPJ);
    await guardar(outra.cookies);

    const entrou = await primeiraEntrada(outra.cookies);

    expect(entrou.corpo.sessao.estado).toBe("pronta");
    // Os cookies e o dispositivo confiável da primeira não valem na outra:
    // ela passa pelo celular de novo.
    expect(sim.plataforma.estado.pedidosDeSegundoFator).toBe(2);
    expect(sim.plataforma.estado.dispositivosConfiaveis).toBe(2);
    // Um perfil, numa pasta própria, para cada empresa.
    const { rows } = await database.query(
      "SELECT empresa_id, perfil_id FROM sessoes_na_plataforma;",
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].empresa_id).not.toBe(rows[1].empresa_id);
    expect(rows[0].perfil_id).not.toBe(rows[1].perfil_id);
    expect(perfis().sort()).toEqual(rows.map((r) => r.perfil_id).sort());
  });
});

describe("revogar", () => {
  test("apagar a credencial apaga o perfil do navegador na hora", async () => {
    const { cookies } = await entrarNoShoyu();
    await primeiraEntrada(cookies);
    expect(perfis()).toHaveLength(1);

    await chamar(credencial, { metodo: "DELETE", cookies });

    expect(perfis()).toEqual([]);
    expect(await linha()).toBeNull();
    expect((await chamar(sessaoNaPlataforma, { cookies })).corpo.sessao).toBe(
      null,
    );
  });

  test("apagar no meio da espera desliga o navegador", async () => {
    const { cookies } = await entrarNoShoyu();
    await entrar(cookies);

    await chamar(credencial, { metodo: "DELETE", cookies });

    expect(await linha()).toBeNull();
    expect(perfis()).toEqual([]);
  });

  test("trocar a credencial começa de novo, com o celular", async () => {
    const { cookies } = await entrarNoShoyu();
    await primeiraEntrada(cookies);

    await guardar(cookies);

    expect(perfis()).toEqual([]);
    const esperando = await entrar(cookies);
    expect(esperando.corpo.sessao.estado).toBe("aguardando_aprovacao");
    expect(sim.plataforma.estado.pedidosDeSegundoFator).toBe(2);
  });

  test("deixar de acompanhar a empresa apaga o perfil", async () => {
    const { conta, cookies } = await entrarNoShoyu();
    await primeiraEntrada(cookies);

    await empresaDoUsuario.sair(conta.id);

    expect(perfis()).toEqual([]);
    expect(await linha()).toBeNull();
  });

  test("com o provedor fora do ar, a revogação fica para o cron", async () => {
    const { cookies } = await entrarNoShoyu();
    await primeiraEntrada(cookies);
    const navegador = require("infra/navegador.js");
    jest
      .spyOn(navegador, "apagarPerfil")
      .mockRejectedValueOnce(new navegador.ErroDoNavegador("fora do ar"));

    await chamar(credencial, { metodo: "DELETE", cookies });

    // A credencial saiu; o perfil espera, revogado.
    expect((await chamar(credencial, { cookies })).corpo.credencial).toBeNull();
    expect((await linha()).estado).toBe("revogada");
    expect((await chamar(sessaoNaPlataforma, { cookies })).corpo.sessao).toBe(
      null,
    );

    process.env.CRON_SECRET = "segredo-do-teste-96";
    const rodada = await chamar(cron, {
      query: { modo: "perfis" },
      headers: { authorization: "Bearer segredo-do-teste-96" },
    });
    delete process.env.CRON_SECRET;

    expect(rodada.status).toBe(200);
    expect(rodada.corpo).toMatchObject({ modo: "perfis", apagados: 1 });
    expect(perfis()).toEqual([]);
    expect(await linha()).toBeNull();
  });
});

test("a credencial nunca aparece no log, nas respostas ou na tabela da sessão", async () => {
  const { cpf, senha } = sim.plataforma.estado;
  sim.plataforma.estado.segundoFator = "codigo";
  const { cookies } = await entrarNoShoyu();

  const respostas = [
    await entrar(cookies),
    await entrar(cookies, { codigo: sim.plataforma.estado.codigo }),
    await chamar(sessaoNaPlataforma, { cookies }),
  ];
  sim.plataforma.estado.senha = "outra-senha";
  sim.plataforma.derrubarSessoes();
  respostas.push(await entrar(cookies));

  const tabela = await database.query(
    "SELECT row_to_json(s)::text AS texto FROM sessoes_na_plataforma s;",
  );
  const tudo = [
    ...sim.logs,
    ...respostas.map((resposta) => JSON.stringify(resposta.corpo)),
    ...tabela.rows.map((linhaDaTabela) => linhaDaTabela.texto),
  ].join("\n");

  expect(tudo).not.toContain(cpf);
  expect(tudo).not.toContain(senha);
  expect(tudo).not.toContain(sim.plataforma.estado.codigo);
});
