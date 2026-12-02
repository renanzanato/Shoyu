const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const database = require("infra/database.js");
const navegador = require("infra/navegador.js");
const empresaModel = require("models/empresa.js");
const empresaDoUsuario = require("models/empresa-do-usuario.js");
const sessao = require("models/sessao.js");
const usuario = require("models/usuario.js");
const { chamar } = require("tests/rota.js");
const { empresaDaReceita } = require("tests/empresa-da-receita.js");
const {
  criarPlataformaSimulada,
} = require("tests/integration/plataforma-simulada.js");
const ativa = require("tests/fixtures/brasilapi/ativa-26546841000192.json");

// O preparo dos testes da Sessão na plataforma (issues #96 e #97): um
// Chromium de verdade, local, contra o gov.br e o Compras.gov.br de mentira
// (tests/integration/plataforma-simulada.js), e um Usuário com a empresa
// escolhida e a credencial no cofre. CPF e senha são de mentira: credencial
// de verdade nunca entra em teste.
//
// Chame no topo do arquivo de teste: registra o beforeEach e o afterEach, e
// devolve o que os testes usam. As rotas entram por parâmetro, porque só os
// arquivos de teste importam pages/ (o next/jest transforma o ESM delas).

const CNPJ = "26546841000192";
const OUTRO_CNPJ = "11222333000181";

const AMBIENTE = [
  "COFRE_CHAVE",
  "NAVEGADOR_PROVEDOR",
  "NAVEGADOR_PERFIS_DIR",
  "COMPRAS_GOV_ENTRADA",
  "COMPRAS_GOV_PARTICIPACOES",
  "GOVBR_SSO_URL",
];

function usarSessaoSimulada({ telefones, rotas }) {
  const sim = { CNPJ, OUTRO_CNPJ, plataforma: null, logs: [] };
  let pastaDosPerfis;
  const ambienteOriginal = Object.fromEntries(
    AMBIENTE.map((nome) => [nome, process.env[nome]]),
  );

  async function limpar() {
    await database.query({
      text: "DELETE FROM sessoes_na_plataforma WHERE usuario_id IN (SELECT id FROM usuarios WHERE telefone = ANY($1));",
      values: [telefones],
    });
    await database.query({
      text: "DELETE FROM usuarios WHERE telefone = ANY($1);",
      values: [telefones],
    });
    await database.query({
      text: "DELETE FROM empresas WHERE cnpj = $1;",
      values: [CNPJ],
    });
  }

  beforeEach(async () => {
    sim.plataforma = await criarPlataformaSimulada();
    sim.plataforma.estado.cnpjs = [CNPJ];
    pastaDosPerfis = fs.mkdtempSync(path.join(os.tmpdir(), "perfis-teste-"));
    process.env.COFRE_CHAVE = crypto.randomBytes(32).toString("base64");
    process.env.NAVEGADOR_PROVEDOR = "local";
    process.env.NAVEGADOR_PERFIS_DIR = pastaDosPerfis;
    process.env.COMPRAS_GOV_ENTRADA = sim.plataforma.entrada;
    process.env.COMPRAS_GOV_PARTICIPACOES = sim.plataforma.participacoes;
    process.env.GOVBR_SSO_URL = sim.plataforma.govbr;

    // Tudo o que o servidor escreveria no log, para conferir que a
    // credencial nunca aparece.
    sim.logs = [];
    for (const nivel of ["log", "info", "warn", "error"]) {
      jest
        .spyOn(console, nivel)
        .mockImplementation((...partes) => sim.logs.push(partes.join(" ")));
    }

    await limpar();
  });

  afterEach(async () => {
    // Desliga o navegador que um teste deixou esperando a pessoa.
    const ligadas = await database.query(
      "SELECT navegador_id FROM sessoes_na_plataforma WHERE navegador_id IS NOT NULL;",
    );
    for (const { navegador_id } of ligadas.rows) {
      await navegador.encerrar(navegador_id);
    }

    jest.restoreAllMocks();
    await limpar();
    await sim.plataforma.fechar();
    fs.rmSync(pastaDosPerfis, { recursive: true, force: true });
  });

  afterAll(() => {
    for (const [nome, valor] of Object.entries(ambienteOriginal)) {
      if (valor === undefined) delete process.env[nome];
      else process.env[nome] = valor;
    }
  });

  sim.guardar = (cookies, troca = {}) =>
    chamar(rotas.credencial, {
      metodo: "PUT",
      cookies,
      body: {
        tipo: "govbr",
        cpf: sim.plataforma.estado.cpf,
        senha: sim.plataforma.estado.senha,
        aviso_aceito: true,
        ...troca,
      },
    });

  // A empresa no Plano pago, ou de volta ao gratuito (sem Assinatura).
  sim.colocarNoPlano = async (plano) => {
    await database.query({
      text: "DELETE FROM assinaturas WHERE empresa_id = (SELECT id FROM empresas WHERE cnpj = $1);",
      values: [CNPJ],
    });

    if (plano === "pago") {
      await database.query({
        text: `
          INSERT INTO assinaturas (empresa_id, situacao, evento_em)
          SELECT id, 'active', now() FROM empresas WHERE cnpj = $1;
        `,
        values: [CNPJ],
      });
    }
  };

  // Por padrão, a empresa está no Plano pago: só nele o Shoyu opera na
  // plataforma (ADR 0003). `plano: "gratuito"` testa a trava.
  sim.entrarNoShoyu = async ({
    telefone = telefones[0],
    guardarCredencial = true,
    plano = "pago",
  } = {}) => {
    const conta = await usuario.entrarComTelefone(telefone);
    const { token } = await sessao.criar(conta.id);
    const cookies = { shoyu_sessao: token };

    await empresaModel.salvar(await empresaDaReceita(ativa));
    await empresaDoUsuario.confirmar(conta.id, CNPJ);
    await sim.colocarNoPlano(plano);

    if (guardarCredencial) await sim.guardar(cookies);

    return { conta, cookies };
  };

  sim.entrar = (cookies, body = {}) =>
    chamar(rotas.sessaoNaPlataforma, { metodo: "POST", cookies, body });

  // Chama de novo enquanto o navegador espera, como o painel faz.
  sim.esperarSair = async (cookies, estado) => {
    for (let vez = 0; vez < 40; vez++) {
      const resposta = await sim.entrar(cookies);

      if (resposta.corpo.sessao?.estado !== estado) return resposta;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    throw new Error(`A sessão não saiu de ${estado}.`);
  };

  sim.primeiraEntrada = async (cookies) => {
    const esperando = await sim.entrar(cookies);
    expect(esperando.corpo.sessao.estado).toBe("aguardando_aprovacao");
    sim.plataforma.aprovar();

    return sim.esperarSair(cookies, "aguardando_aprovacao");
  };

  sim.perfis = () => fs.readdirSync(pastaDosPerfis);

  sim.linha = async () => {
    const resultado = await database.query(
      "SELECT * FROM sessoes_na_plataforma ORDER BY criada_em DESC LIMIT 1;",
    );

    return resultado.rows[0] ?? null;
  };

  return sim;
}

module.exports = { usarSessaoSimulada };
