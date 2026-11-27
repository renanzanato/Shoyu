import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import listar from "pages/api/v1/minha-empresa/documentos/index.js";
import documento from "pages/api/v1/minha-empresa/documentos/[tipo].js";
import { chamar } from "tests/rota.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";
import baixada from "tests/fixtures/brasilapi/baixada-67112284000189.json";

const CNPJ = "26546841000192";
const OUTRO_CNPJ = "67112284000189";
const TELEFONES = ["+5500000000701", "+5500000000702"];

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = ANY($1);",
    values: [TELEFONES],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = ANY($1);",
    values: [[CNPJ, OUTRO_CNPJ]],
  });
}

beforeEach(limpar);
afterAll(limpar);

async function entrar({
  telefone = TELEFONES[0],
  cnpj = CNPJ,
  comEmpresa = true,
} = {}) {
  const conta = await usuario.entrarComTelefone(telefone);
  const { token } = await sessao.criar(conta.id);

  if (comEmpresa) {
    const fixture = cnpj === CNPJ ? ativa : baixada;
    await empresaModel.salvar(await empresaDaReceita(fixture));
    await empresaDoUsuario.confirmar(conta.id, cnpj);
  }

  return { conta, cookies: { shoyu_sessao: token } };
}

// Um PDF de mentira: o que importa é começar com %PDF-.
function pdf(texto = "certidao", tamanho = 0) {
  const inicio = Buffer.from(`%PDF-1.4\n${texto}\n`);

  return tamanho > inicio.length
    ? Buffer.concat([inicio, Buffer.alloc(tamanho - inicio.length, 32)])
    : inicio;
}

function enviar(cookies, tipo, arquivo, query = {}) {
  return chamar(documento, {
    metodo: "PUT",
    cookies,
    query: { tipo, ...query },
    headers: { "content-type": "application/pdf" },
    corpoBruto: arquivo,
  });
}

function baixar(cookies, tipo) {
  return chamar(documento, { cookies, query: { tipo } });
}

function itemDe(corpo, tipo) {
  return corpo.documentos.find((item) => item.tipo === tipo);
}

// Uma validade a `dias` de hoje (em Brasília).
function daquiA(dias) {
  const hoje = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());

  return new Date(Date.parse(hoje) + dias * 86400000)
    .toISOString()
    .slice(0, 10);
}

describe("GET /api/v1/minha-empresa/documentos", () => {
  test("sem nada enviado: a lista inteira faltando", async () => {
    const { cookies } = await entrar();

    const resposta = await chamar(listar, { cookies });

    expect(resposta.status).toBe(200);
    expect(resposta.cabecalhos["cache-control"]).toBe("no-store");
    expect(resposta.corpo.documentos).toHaveLength(9);
    expect(resposta.corpo.documentos[0]).toEqual({
      tipo: "certidao_federal",
      nome: "Certidão federal (Receita Federal e PGFN)",
      temValidade: true,
      comoObter: expect.stringMatching(/^https:\/\//),
      enviado: null,
      situacao: "faltando",
    });
    expect(resposta.corpo.resumo).toEqual({
      valida: 0,
      vence_em_breve: 0,
      vencida: 0,
      faltando: 9,
    });
  });

  test("sem sessão: 401", async () => {
    const resposta = await chamar(listar);

    expect(resposta.status).toBe(401);
  });

  test("sem empresa escolhida: 409", async () => {
    const { cookies } = await entrar({ comEmpresa: false });

    const resposta = await chamar(listar, { cookies });

    expect(resposta.status).toBe(409);
    expect(resposta.corpo.erro).toMatch(/empresa/i);
  });

  test("método não permitido: 405", async () => {
    const { cookies } = await entrar();

    const resposta = await chamar(listar, { metodo: "POST", cookies });

    expect(resposta.status).toBe(405);
  });
});

describe("PUT /api/v1/minha-empresa/documentos/[tipo]", () => {
  test("envia a certidão com a validade: fica Válida e aparece na lista", async () => {
    const { cookies } = await entrar();

    const resposta = await enviar(cookies, "certidao_federal", pdf(), {
      validade: daquiA(90),
      nome: "CND federal.pdf",
    });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toEqual({
      tipo: "certidao_federal",
      nome: "Certidão federal (Receita Federal e PGFN)",
      temValidade: true,
      comoObter: expect.any(String),
      enviado: {
        nomeArquivo: "CND federal.pdf",
        validade: daquiA(90),
        enviadoEm: expect.any(String),
        tamanho: pdf().length,
      },
      situacao: "valida",
    });

    const lista = await chamar(listar, { cookies });

    expect(itemDe(lista.corpo, "certidao_federal").situacao).toBe("valida");
    expect(lista.corpo.resumo).toEqual({
      valida: 1,
      vence_em_breve: 0,
      vencida: 0,
      faltando: 8,
    });
  });

  test("com certidão consultada pelo Shoyu: o item devolvido é o mesmo da lista", async () => {
    const { cookies } = await entrar();
    await database.query({
      text: `
        INSERT INTO certidoes
          (cnpj, documento, code, regular, tipo, validade, consultada_em)
        VALUES ($1, 'certidao_federal', 200, true, 'negativa', '2099-12-31', now());
      `,
      values: [CNPJ],
    });

    // O PDF enviado vence em 10 dias; a certidão consultada, só em 2099.
    const resposta = await enviar(cookies, "certidao_federal", pdf(), {
      validade: daquiA(10),
      nome: "cnd.pdf",
    });
    const lista = await chamar(listar, { cookies });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toEqual(itemDe(lista.corpo, "certidao_federal"));
    expect(resposta.corpo.situacao).toBe("valida");
  });

  test("a situação é calculada na hora: perto do fim e depois do fim", async () => {
    const { cookies } = await entrar();
    await enviar(cookies, "certidao_fgts", pdf(), { validade: daquiA(3) });
    await enviar(cookies, "certidao_trabalhista", pdf(), {
      validade: daquiA(-1),
    });
    await enviar(cookies, "certidao_estadual", pdf(), { validade: daquiA(0) });

    const lista = await chamar(listar, { cookies });

    expect(itemDe(lista.corpo, "certidao_fgts").situacao).toBe(
      "vence_em_breve",
    );
    expect(itemDe(lista.corpo, "certidao_trabalhista").situacao).toBe(
      "vencida",
    );
    expect(itemDe(lista.corpo, "certidao_estadual").situacao).toBe(
      "vence_em_breve",
    );
  });

  test("documento sem validade: a validade é ignorada e fica Válido", async () => {
    const { cookies } = await entrar();

    const resposta = await enviar(cookies, "contrato_social", pdf(), {
      validade: "2020-01-01",
    });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo.enviado.validade).toBeNull();
    expect(resposta.corpo.situacao).toBe("valida");
  });

  test("enviar de novo substitui o anterior", async () => {
    const { cookies } = await entrar();
    await enviar(cookies, "balanco", pdf("balanco 2025"), { nome: "2025.pdf" });

    await enviar(cookies, "balanco", pdf("balanco 2026"), { nome: "2026.pdf" });

    const baixado = await baixar(cookies, "balanco");
    expect(baixado.bruto.toString()).toContain("balanco 2026");

    const linhas = await database.query({
      text: "SELECT count(*)::int AS total FROM documentos_empresa WHERE tipo = 'balanco' AND usuario_id = (SELECT id FROM usuarios WHERE telefone = $1);",
      values: [TELEFONES[0]],
    });
    expect(linhas.rows[0].total).toBe(1);
  });

  test("sem nome: usa o tipo; nome com pasta: fica só o nome", async () => {
    const { cookies } = await entrar();

    const semNome = await enviar(cookies, "balanco", pdf());
    const comPasta = await enviar(cookies, "contrato_social", pdf(), {
      nome: "C:\\Users\\fulano\\contrato.pdf",
    });

    expect(semNome.corpo.enviado.nomeArquivo).toBe("balanco.pdf");
    expect(comPasta.corpo.enviado.nomeArquivo).toBe("contrato.pdf");
  });

  test.each([
    ["sem a validade", {}, /validade/i],
    ["validade fora do formato", { validade: "31/03/2027" }, /validade/i],
    ["validade que não existe", { validade: "2027-02-30" }, /validade/i],
  ])("certidão %s: 400", async (_, query, mensagem) => {
    const { cookies } = await entrar();

    const resposta = await enviar(cookies, "certidao_federal", pdf(), query);

    expect(resposta.status).toBe(400);
    expect(resposta.corpo.erro).toMatch(mensagem);
  });

  test("não é PDF: 415", async () => {
    const { cookies } = await entrar();

    const resposta = await enviar(
      cookies,
      "balanco",
      Buffer.from("PK\u0003\u0004 planilha"),
    );

    expect(resposta.status).toBe(415);
    expect(resposta.corpo.erro).toMatch(/PDF/);
  });

  test("arquivo vazio: 400", async () => {
    const { cookies } = await entrar();

    const resposta = await enviar(cookies, "balanco", Buffer.alloc(0));

    expect(resposta.status).toBe(400);
  });

  test("até 5 MB passa; acima, 413 e nada muda", async () => {
    const { cookies } = await entrar();

    const limite = await enviar(
      cookies,
      "balanco",
      pdf("cabe", 5 * 1024 * 1024),
    );
    expect(limite.status).toBe(200);

    const grande = await enviar(
      cookies,
      "balanco",
      pdf("grande", 5 * 1024 * 1024 + 1),
    );
    expect(grande.status).toBe(413);
    expect(grande.corpo.erro).toMatch(/5 MB/);

    const baixado = await baixar(cookies, "balanco");
    expect(baixado.bruto.toString()).toContain("cabe");
  });

  test("tipo que não está na lista: 404", async () => {
    const { cookies } = await entrar();

    const resposta = await enviar(cookies, "passaporte", pdf());

    expect(resposta.status).toBe(404);
  });

  test("sem sessão: 401", async () => {
    const resposta = await enviar({}, "balanco", pdf());

    expect(resposta.status).toBe(401);
  });

  test("sem empresa escolhida: 409", async () => {
    const { cookies } = await entrar({ comEmpresa: false });

    const resposta = await enviar(cookies, "balanco", pdf());

    expect(resposta.status).toBe(409);
  });

  test("método não permitido: 405", async () => {
    const { cookies } = await entrar();

    const resposta = await chamar(documento, {
      metodo: "DELETE",
      cookies,
      query: { tipo: "balanco" },
    });

    expect(resposta.status).toBe(405);
    expect(resposta.cabecalhos.allow).toBe("GET, PUT");
  });
});

describe("GET /api/v1/minha-empresa/documentos/[tipo]", () => {
  test("baixa o PDF que a pessoa enviou", async () => {
    const { cookies } = await entrar();
    const arquivo = pdf("conteudo do arquivo");
    await enviar(cookies, "certidao_federal", arquivo, {
      validade: daquiA(30),
      nome: "CND federal.pdf",
    });

    const resposta = await baixar(cookies, "certidao_federal");

    expect(resposta.status).toBe(200);
    expect(resposta.cabecalhos["content-type"]).toBe("application/pdf");
    expect(resposta.cabecalhos["content-disposition"]).toBe(
      "attachment; filename=\"CND federal.pdf\"; filename*=UTF-8''CND%20federal.pdf",
    );
    expect(resposta.cabecalhos["cache-control"]).toBe("private, no-store");
    expect(resposta.bruto.equals(arquivo)).toBe(true);
  });

  test("nada enviado: 404", async () => {
    const { cookies } = await entrar();

    const resposta = await baixar(cookies, "certidao_federal");

    expect(resposta.status).toBe(404);
  });

  test("sem sessão: 401", async () => {
    const resposta = await baixar({}, "certidao_federal");

    expect(resposta.status).toBe(401);
  });

  test("sem empresa escolhida: 409", async () => {
    const { cookies } = await entrar({ comEmpresa: false });

    const resposta = await baixar(cookies, "certidao_federal");

    expect(resposta.status).toBe(409);
  });
});

// Hoje qualquer um escolhe qualquer CNPJ (os dados da Receita são
// públicos), então escolher a empresa não prova que a pessoa é dela. Os
// arquivos ficam só com quem enviou.
describe("quem vê os arquivos", () => {
  test("outra pessoa que escolhe o mesmo CNPJ não vê nem baixa", async () => {
    const dono = await entrar({ telefone: TELEFONES[0] });
    const outro = await entrar({ telefone: TELEFONES[1] });
    await enviar(dono.cookies, "balanco", pdf("segredo"));

    const lista = await chamar(listar, { cookies: outro.cookies });
    const baixado = await baixar(outro.cookies, "balanco");

    expect(itemDe(lista.corpo, "balanco").situacao).toBe("faltando");
    expect(baixado.status).toBe(404);
  });

  test("ao trocar de empresa, os arquivos da anterior não aparecem", async () => {
    const { conta, cookies } = await entrar();
    await enviar(cookies, "balanco", pdf("da primeira"));

    await empresaModel.salvar(await empresaDaReceita(baixada));
    await empresaDoUsuario.confirmar(conta.id, OUTRO_CNPJ);

    const lista = await chamar(listar, { cookies });
    expect(itemDe(lista.corpo, "balanco").situacao).toBe("faltando");
    expect((await baixar(cookies, "balanco")).status).toBe(404);

    // Voltando para a primeira, estão lá.
    await empresaDoUsuario.confirmar(conta.id, CNPJ);
    expect((await baixar(cookies, "balanco")).bruto.toString()).toContain(
      "da primeira",
    );
  });
});
