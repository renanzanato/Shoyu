import database from "infra/database.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import envioDaProposta from "models/envio-da-proposta.js";
import credencial from "pages/api/v1/minha-empresa/credencial.js";
import historico from "pages/api/v1/minha-empresa/acoes-na-plataforma/index.js";
import rotaDosAvisos from "pages/api/v1/minha-empresa/avisos/index.js";
import rotaDoFunil from "pages/api/v1/minha-empresa/funil/index.js";
import rascunhoDaProposta from "pages/api/v1/minha-empresa/propostas/[edital_id].js";
import sessaoNaPlataforma from "pages/api/v1/minha-empresa/sessao-na-plataforma.js";
import { chamar } from "tests/rota.js";
import { usarSessaoSimulada } from "tests/integration/sessao-simulada.js";
import { semear } from "tests/semear-edital.js";

import editalDaDispensa from "tests/fixtures/pncp/edital-46634044000174-2024-166.json";
import itensDaDispensa from "tests/fixtures/pncp/itens-46634044000174-2024-166.json";

// O envio da Proposta (issue #90, ADR 0003): com a credencial guardada, o
// "aprovo" faz o Shoyu cadastrar a versão aprovada no Compras.gov.br de
// mentira (tests/integration/plataforma-simulada.js), num Chromium de
// verdade. CPF e senha são de mentira.
jest.setTimeout(90_000);

const sim = usarSessaoSimulada({
  telefones: ["+5500000000901"],
  rotas: { credencial, sessaoNaPlataforma },
});

const NUMERO = "teste-envio-da-proposta-1";
const COMPRA = "15591505001132026";
const LINK = `https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=${COMPRA}`;

const DADOS = {
  endereco: "Rua das Flores, 123, Centro, CEP 01310-100",
  email: "contato@exemplo.com.br",
  telefone: "(11) 3000-0000",
  representante: "Maria da Silva",
  cpf: "529.982.247-25",
  banco: "Banco 001, agência 1234-5, conta 98765-0",
};

// Os itens 1 e 2 da dispensa: o 1 com marca, o 2 sem.
const PROPOSTA = {
  itens: [
    { numero_item: 1, preco: "R$ 1.234,50", marca: "Marca A" },
    { numero_item: 2, preco: 99.9 },
  ],
  dados: DADOS,
};

async function limparEditais() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp = $1;",
    values: [NUMERO],
  });
}

beforeEach(limparEditais);
afterAll(limparEditais);

async function semearEdital() {
  const { id } = await semear(
    {
      ...editalDaDispensa,
      numeroControlePNCP: NUMERO,
      linkSistemaOrigem: LINK,
      dataEncerramentoProposta: "2099-12-31T10:00:00",
    },
    { itens: itensDaDispensa },
  );

  return id;
}

// A compra no Compras.gov.br, com os itens que a tela mostra.
function abrirACompra(numeros = [1, 2]) {
  return sim.plataforma.abrirCompra(COMPRA, {
    numero: "113/2026",
    itens: numeros.map((numero) => ({
      numero,
      descricao: `Item ${numero} da dispensa`,
    })),
  });
}

// Um PDF de mentira, mas com a assinatura de PDF.
async function guardarDocumento(usuarioId, tipo) {
  await empresaDoUsuario.enviarDocumento(usuarioId, {
    tipo,
    arquivo: Buffer.from(`%PDF-1.4\n${tipo}\n%%EOF`),
    nome: `${tipo}.pdf`,
    validade: "2099-12-31",
  });
}

// A pessoa entrou no Shoyu, guardou a credencial e o Shoyu entrou no
// Compras.gov.br; o edital está no Shoyu e a compra, na plataforma.
async function preparar({ entrarNaPlataforma = true, itens } = {}) {
  const { conta, cookies } = await sim.entrarNoShoyu();
  if (entrarNaPlataforma) await sim.primeiraEntrada(cookies);
  const editalId = await semearEdital();
  abrirACompra(itens);

  return { conta, cookies, editalId };
}

function aprovar(cookies, editalId, body = PROPOSTA) {
  return chamar(rascunhoDaProposta, {
    metodo: "POST",
    cookies,
    query: { edital_id: editalId },
    body,
  });
}

function guardar(cookies, editalId, body) {
  return chamar(rascunhoDaProposta, {
    metodo: "PUT",
    cookies,
    query: { edital_id: editalId },
    body,
  });
}

async function acoes(cookies) {
  const { corpo } = await chamar(historico, { cookies });

  return corpo.acoes;
}

async function noFunil(cookies, editalId) {
  const { corpo } = await chamar(rotaDoFunil, { cookies });

  return corpo.itens.find((item) => item.edital_id === editalId);
}

describe("com a credencial e a sessão pronta", () => {
  test("cadastra a Proposta igual à versão aprovada, com os documentos em dia", async () => {
    const { conta, cookies, editalId } = await preparar();
    await guardarDocumento(conta.id, "certidao_trabalhista");

    const resposta = await aprovar(cookies, editalId);

    expect(resposta.status).toBe(200);
    expect(resposta.corpo.rascunho.envio).toEqual({
      estado: "enviada",
      mensagem: expect.stringMatching(/enviou/),
      desatualizada: false,
      enviado_em: expect.any(String),
      comprovante: "Propostas cadastradas com sucesso.",
    });
    expect(sim.plataforma.estado.propostas).toEqual([
      {
        compra: COMPRA,
        cnpj: sim.CNPJ,
        termo: true,
        // A empresa da Receita é EPP: a versão aprovada declara ME/EPP.
        meEpp: true,
        itens: [
          { numero: 1, valor: "1234,50", marca: "Marca A", minimo: "" },
          { numero: 2, valor: "99,90", marca: "", minimo: "" },
        ],
        anexos: [
          {
            nome: expect.stringMatching(/\.pdf$/),
            tamanho: expect.any(Number),
          },
        ],
      },
    ]);
  });

  test("o comprovante vai para o histórico, e o edital vai para Proposta enviada", async () => {
    const { cookies, editalId } = await preparar();

    await aprovar(cookies, editalId);

    const feitas = await acoes(cookies);
    expect(feitas.map(({ acao }) => acao)).toEqual(
      expect.arrayContaining([
        "aceitou_o_termo",
        "preencheu_a_proposta",
        "enviou_a_proposta",
      ]),
    );
    expect(
      feitas.find(({ acao }) => acao === "enviou_a_proposta"),
    ).toMatchObject({
      detalhe: "Propostas cadastradas com sucesso.",
      tem_tela: true,
    });
    expect(await noFunil(cookies, editalId)).toMatchObject({
      etapa: "proposta_enviada",
      movido_por: "shoyu",
      fonte: LINK,
    });
    // A GET mostra o envio guardado.
    const lido = await chamar(rascunhoDaProposta, {
      cookies,
      query: { edital_id: editalId },
    });
    expect(lido.corpo.rascunho.envio.estado).toBe("enviada");
  });

  test("enviada uma vez, outro aprovo não envia de novo", async () => {
    const { cookies, editalId } = await preparar();
    await aprovar(cookies, editalId);

    const segunda = await aprovar(cookies, editalId);

    expect(segunda.corpo.rascunho.envio.estado).toBe("enviada");
    expect(sim.plataforma.estado.salvamentosDeProposta).toBe(1);
  });
});

describe("nada é enviado", () => {
  test("sem credencial: continua no envio guiado", async () => {
    const { cookies } = await sim.entrarNoShoyu({ guardarCredencial: false });
    const editalId = await semearEdital();
    abrirACompra();

    const resposta = await aprovar(cookies, editalId);

    expect(resposta.status).toBe(200);
    expect(resposta.corpo.rascunho.envio).toBeNull();
    expect(sim.plataforma.estado.salvamentosDeProposta).toBe(0);
  });

  test("sem Aprovação da versão atual", async () => {
    // O "aprovo" sem a sessão pronta não envia; depois a Proposta muda.
    const { conta, cookies, editalId } = await preparar({
      entrarNaPlataforma: false,
    });
    const semSessao = await aprovar(cookies, editalId);
    expect(semSessao.corpo.rascunho.envio).toMatchObject({
      estado: "nao_enviada",
      mensagem: expect.stringMatching(/aba Acesso/),
    });
    await sim.primeiraEntrada(cookies);
    await guardar(cookies, editalId, {
      ...PROPOSTA,
      itens: [{ numero_item: 1, preco: 1000 }],
    });

    await expect(
      envioDaProposta.depoisDoAprovo(conta.id, editalId),
    ).resolves.toBeNull();
    expect(sim.plataforma.estado.salvamentosDeProposta).toBe(0);
  });

  test("edital fora do Compras.gov.br: envio guiado, com o motivo", async () => {
    const { cookies, editalId } = await preparar();
    await database.query({
      text: "UPDATE editais SET link_sistema_origem = $2 WHERE id = $1;",
      values: [editalId, "https://bll.org.br/edital/1"],
    });

    const resposta = await aprovar(cookies, editalId);

    expect(resposta.corpo.rascunho.envio).toMatchObject({
      estado: "nao_enviada",
      mensagem: expect.stringMatching(/caminho guiado/),
    });
    expect(sim.plataforma.estado.salvamentosDeProposta).toBe(0);
  });
});

describe("falha no meio", () => {
  test("antes de salvar: para, chama a pessoa e nada sai; aprovar de novo tenta", async () => {
    // A plataforma não mostra o item 2, que a versão aprovada cota.
    const { cookies, editalId } = await preparar({ itens: [1] });

    const resposta = await aprovar(cookies, editalId);

    expect(resposta.corpo.rascunho.envio).toMatchObject({
      estado: "nao_enviada",
      mensagem: expect.stringMatching(/nada foi enviado/),
    });
    expect(sim.plataforma.estado.salvamentosDeProposta).toBe(0);
    expect((await sim.linha()).estado).toBe("parou");
    const parou = (await acoes(cookies)).find(({ acao }) => acao === "parou");
    expect(parou).toMatchObject({
      detalhe: expect.stringContaining("item 2"),
      tem_tela: true,
    });
    expect((await noFunil(cookies, editalId))?.etapa).not.toBe(
      "proposta_enviada",
    );
    // Nada ficou marcado como enviado.
    const lido = await chamar(rascunhoDaProposta, {
      cookies,
      query: { edital_id: editalId },
    });
    expect(lido.corpo.rascunho.envio).toBeNull();
  });

  test("depois de salvar, sem confirmação: falhou, e o Shoyu não repete", async () => {
    const { cookies, editalId } = await preparar();
    sim.plataforma.estado.falharAoSalvarProposta = true;

    const resposta = await aprovar(cookies, editalId);

    expect(resposta.corpo.rascunho.envio).toMatchObject({
      estado: "falhou",
      mensagem: expect.stringMatching(/não repete/),
      enviado_em: null,
    });
    expect((await sim.linha()).estado).toBe("parou");

    const segunda = await aprovar(cookies, editalId);
    expect(segunda.corpo.rascunho.envio.estado).toBe("falhou");
    expect(sim.plataforma.estado.salvamentosDeProposta).toBe(1);
    expect((await noFunil(cookies, editalId))?.etapa).not.toBe(
      "proposta_enviada",
    );
  });

  test("a plataforma guardou outro valor: falhou, e chama a pessoa", async () => {
    const { cookies, editalId } = await preparar();
    sim.plataforma.estado.trocarValorDaProposta = true;

    const resposta = await aprovar(cookies, editalId);

    expect(resposta.corpo.rascunho.envio.estado).toBe("falhou");
    const parou = (await acoes(cookies)).find(({ acao }) => acao === "parou");
    expect(parou.detalhe).toMatch(/item 1 ficou na plataforma diferente/);
  });
});

// A nova Aprovação (issue #91): até a abertura da sessão, a versão nova
// substitui a enviada; depois, nada sai e a pessoa recebe um Aviso.
describe("nova Aprovação", () => {
  // A versão nova: outro preço no item 1, e o item 2 sai.
  const NOVA = {
    itens: [{ numero_item: 1, preco: 1000, marca: "Marca B" }],
    dados: DADOS,
  };

  async function avisosDaProposta(cookies) {
    const { corpo } = await chamar(rotaDosAvisos, { cookies });

    return corpo.avisos.filter(
      (aviso) => aviso.evento === "proposta_nao_enviada",
    );
  }

  test("antes da abertura, a versão nova substitui a enviada, e o histórico mostra as duas", async () => {
    const { cookies, editalId } = await preparar();
    await aprovar(cookies, editalId);

    const resposta = await aprovar(cookies, editalId, NOVA);

    expect(resposta.corpo.rascunho.envio).toMatchObject({
      estado: "enviada",
      desatualizada: false,
      comprovante: "Propostas cadastradas com sucesso.",
    });
    const { propostas } = sim.plataforma.estado;
    expect(propostas).toHaveLength(2);
    expect(propostas.at(-1).itens).toEqual([
      { numero: 1, valor: "1000,00", marca: "Marca B", minimo: "" },
    ]);

    const feitas = await acoes(cookies);
    const enviou = feitas.find(({ acao }) => acao === "enviou_a_proposta");
    const trocou = feitas.find(({ acao }) => acao === "substituiu_a_proposta");
    expect(enviou).toMatchObject({ tem_tela: true });
    expect(trocou).toMatchObject({
      tem_tela: true,
      detalhe: "Propostas cadastradas com sucesso.",
    });
    expect(
      feitas.filter(({ acao }) => acao === "preencheu_a_proposta")[0].detalhe,
    ).toMatch(/tirou os itens 2/);
    expect(await avisosDaProposta(cookies)).toEqual([]);
  });

  test("a plataforma não aceita mais mudança: nada sai, vale a enviada, e a pessoa recebe aviso", async () => {
    const { cookies, editalId } = await preparar();
    await aprovar(cookies, editalId);
    sim.plataforma.estado.compras.get(COMPRA).cadastroEncerrado = true;

    const resposta = await aprovar(cookies, editalId, NOVA);

    expect(resposta.corpo.rascunho.envio).toMatchObject({
      estado: "nao_enviada",
      mensagem: expect.stringMatching(/sessão já abriu/),
    });
    expect(sim.plataforma.estado.salvamentosDeProposta).toBe(1);
    expect(
      (await acoes(cookies)).find(({ acao }) => acao === "cadastro_encerrado"),
    ).toMatchObject({ tem_tela: true });
    expect(await avisosDaProposta(cookies)).toEqual([
      expect.objectContaining({ edital_id: editalId, substituir: true }),
    ]);
    // Reabrir mostra que a plataforma tem a versão anterior.
    const lido = await chamar(rascunhoDaProposta, {
      cookies,
      query: { edital_id: editalId },
    });
    expect(lido.corpo.rascunho.envio).toMatchObject({
      estado: "enviada",
      desatualizada: true,
    });
  });

  test("o Funil já viu a disputa: nem abre a plataforma, e a pessoa recebe aviso", async () => {
    const { conta, cookies, editalId } = await preparar();
    await aprovar(cookies, editalId);
    await database.query({
      text: "UPDATE funil SET fase_na_sessao = 'disputa' WHERE usuario_id = $1 AND edital_id = $2;",
      values: [conta.id, editalId],
    });
    const antes = (await acoes(cookies)).length;

    const resposta = await aprovar(cookies, editalId, NOVA);

    expect(resposta.corpo.rascunho.envio.estado).toBe("nao_enviada");
    expect((await acoes(cookies)).length).toBe(antes);
    expect(await avisosDaProposta(cookies)).toHaveLength(1);
  });

  test("prazo vencido: o aprovo é recusado e nada sai", async () => {
    const { cookies, editalId } = await preparar();
    await aprovar(cookies, editalId);
    await database.query({
      text: "UPDATE editais SET data_encerramento_proposta = now() - interval '1 hour' WHERE id = $1;",
      values: [editalId],
    });

    const resposta = await aprovar(cookies, editalId, NOVA);

    expect(resposta.status).toBe(400);
    expect(resposta.corpo.erro).toMatch(/prazo de propostas .* já venceu/);
    expect(sim.plataforma.estado.salvamentosDeProposta).toBe(1);
  });
});

// O Piso como valor final mínimo do lance automático oficial (issue #92,
// IN SEGES/ME 73/2022, art. 19, II).
describe("lance automático", () => {
  // O item 1 com Piso; o item 2, sem.
  const COM_PISO = {
    itens: [
      {
        numero_item: 1,
        preco: "R$ 1.234,50",
        marca: "Marca A",
        piso: "R$ 1.100,25",
      },
      { numero_item: 2, preco: 99.9 },
    ],
    dados: DADOS,
  };

  test("cada item com Piso tem o valor final mínimo igual ao Piso; sem Piso, sem lance automático", async () => {
    const { cookies, editalId } = await preparar();

    const resposta = await aprovar(cookies, editalId, COM_PISO);

    expect(resposta.corpo.rascunho.envio.estado).toBe("enviada");
    expect(sim.plataforma.estado.propostas.at(-1).itens).toEqual([
      { numero: 1, valor: "1234,50", marca: "Marca A", minimo: "1100,25" },
      { numero: 2, valor: "99,90", marca: "", minimo: "" },
    ]);
  });

  test("o cadastro do lance automático entra no histórico com a tela", async () => {
    const { cookies, editalId } = await preparar();

    await aprovar(cookies, editalId, COM_PISO);

    expect(
      (await acoes(cookies)).find(
        ({ acao }) => acao === "cadastrou_o_lance_automatico",
      ),
    ).toMatchObject({
      tem_tela: true,
      detalhe:
        "item 1: valor final mínimo R$ 1100,25; item 2: sem lance automático (sem Piso)",
    });
  });

  test("a plataforma guardou outro valor final mínimo: falhou, e chama a pessoa", async () => {
    const { cookies, editalId } = await preparar();
    sim.plataforma.estado.trocarMinimoDaProposta = true;

    const resposta = await aprovar(cookies, editalId, COM_PISO);

    expect(resposta.corpo.rascunho.envio.estado).toBe("falhou");
    expect(
      (await acoes(cookies)).find(({ acao }) => acao === "parou").detalhe,
    ).toMatch(/item 1 ficou na plataforma diferente/);
  });

  test("tirar o Piso numa nova Aprovação tira o lance automático do item", async () => {
    const { cookies, editalId } = await preparar();
    await aprovar(cookies, editalId, COM_PISO);

    await aprovar(cookies, editalId, PROPOSTA);

    expect(sim.plataforma.estado.propostas.at(-1).itens[0]).toMatchObject({
      numero: 1,
      minimo: "",
    });
  });
});
