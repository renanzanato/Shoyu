import { renderToStaticMarkup } from "react-dom/server";
import Avisos from "components/painel/Avisos.js";

// A aba Avisos com os avisos da sessão pública (issue #70): o prazo em
// destaque, o "aprovo" de um clique na convocação e o motivo escrito pela
// pessoa no recurso.
const EMPRESA = { cnpj: "26546841000192" };

const COMUM = {
  tipo: "sessao_publica",
  criado_em: "2026-12-01T13:00:00.000Z",
  lido: false,
  edital_id: "6f7a8f80-1b1a-4c8e-9a51-6a3b2e0c1d11",
  objeto_compra: "Aquisição de papel A4",
  orgao_razao_social: "MUNICIPIO DE TESTE",
  assunto: null,
  documentos: [],
  fonte: null,
};

const CONVOCACAO = {
  ...COMUM,
  id: "a1",
  evento: "convocacao",
  // 17:30 em Brasília.
  prazo: "2026-12-01T20:30:00.000Z",
  assunto: "Documentos de habilitação",
  pendencia_id: "p1",
  tipo_da_pendencia: "convocacao",
  documentos: [
    {
      pedido: "CNDT",
      tipo: "certidao_trabalhista",
      nome: "Certidão negativa de débitos trabalhistas (CNDT)",
      tem: true,
    },
    {
      pedido: "Balanço patrimonial",
      tipo: "balanco",
      nome: "Balanço",
      tem: false,
    },
  ],
};

const RECURSO = {
  ...COMUM,
  id: "a2",
  evento: "recurso",
  prazo: "2026-12-01T13:10:00.000Z",
  pendencia_id: "p2",
  tipo_da_pendencia: "recurso",
};

function html(avisos) {
  return renderToStaticMarkup(
    <Avisos
      empresa={EMPRESA}
      avisos={avisos}
      emFoco={null}
      marcarLido={() => {}}
      aprovarPendencia={async () => ({ pendencia: { estado: "enviada" } })}
    />,
  ).replace(/<!-- -->/g, "");
}

test("a convocação mostra o prazo em destaque e o aprovo de um clique", () => {
  const pagina = html([CONVOCACAO]);

  expect(pagina).toContain(
    '<p class="prazo-do-aviso">Prazo: 01/12 às 17:30</p>',
  );
  expect(pagina).toContain("Certidão negativa de débitos trabalhistas (CNDT)");
  expect(pagina).toContain("Faltando: Balanço patrimonial");
  expect(pagina).toContain("Aprovo: anexar este documento");
});

test("a convocação sem nenhum documento em dia não tem o que aprovar", () => {
  const pagina = html([
    {
      ...CONVOCACAO,
      documentos: CONVOCACAO.documentos.map((documento) => ({
        ...documento,
        tem: false,
      })),
    },
  ]);

  expect(pagina).toContain("Prazo: 01/12 às 17:30");
  expect(pagina).not.toContain("Aprovo");
});

test("a janela de recurso pede o motivo da pessoa, e o botão começa desligado", () => {
  const pagina = html([RECURSO]);

  expect(pagina).toContain("Prazo: 01/12 às 10:10");
  expect(pagina).toContain("Motivo do recurso (escrito por você)");
  expect(pagina).toMatch(
    /<button type="submit" class="btn b1" disabled="">Registrar a intenção de recurso<\/button>/,
  );
});

test("o prazo vencido avisa sem pedir ordem", () => {
  const pagina = html([
    { ...CONVOCACAO, id: "a3", evento: "prazo_vencido", pendencia_id: "p1" },
  ]);

  expect(pagina).toContain("O prazo da convocação acabou sem o anexo");
  expect(pagina).not.toContain("Aprovo");
});

test("a janela de recurso mostra o tempo que falta", () => {
  const pagina = html([
    {
      ...RECURSO,
      prazo: new Date(Date.now() + 8 * 60_000 + 1_000).toISOString(),
    },
  ]);

  expect(pagina).toContain(
    '<p class="restante-do-aviso">Faltam 9 minutos.</p>',
  );
});

// A mensagem do pregoeiro para a empresa (issue #85): o rascunho vem no
// campo, a pessoa edita e manda.
const MENSAGEM = {
  ...COMUM,
  id: "a4",
  evento: "mensagem",
  prazo: null,
  pendencia_id: "p4",
  tipo_da_pendencia: "resposta",
  mensagem: "Empresa, confirme a marca ofertada no item 1.",
  sugestao: "Prezado pregoeiro, a marca é [completar].",
};

test("a mensagem do pregoeiro traz a pergunta e o rascunho no campo, para a pessoa editar e mandar", () => {
  const pagina = html([MENSAGEM]);

  expect(pagina).toContain("O pregoeiro escreveu para a sua empresa");
  expect(pagina).toContain("Empresa, confirme a marca ofertada no item 1.");
  expect(pagina).toContain("Resposta ao pregoeiro (revise antes de mandar)");
  expect(pagina).toContain(
    ">Prezado pregoeiro, a marca é [completar].</textarea>",
  );
  expect(pagina).toMatch(
    /<button type="submit" class="btn b1">Aprovo: mandar ao pregoeiro<\/button>/,
  );
  expect(pagina).not.toContain("prazo-do-aviso");
});

test("aviso que espera ordem vem primeiro, e a tela conta quantos são", () => {
  const resultado = {
    id: "r1",
    tipo: "resultado",
    edital_id: "e9",
    objeto_compra: "Papel",
    orgao_razao_social: "Prefeitura",
    resultado: "ganhou",
    fonte: "https://pncp.gov.br/app/editais/1",
    movido: true,
    criado_em: "2026-12-01T13:00:00.000Z",
    lido: true,
  };
  const pagina = html([resultado, RECURSO]);

  expect(pagina).toContain("1 aviso espera a sua ordem.");
  expect(pagina.indexOf('data-aviso="a2"')).toBeLessThan(
    pagina.indexOf('data-aviso="r1"'),
  );

  expect(html([RECURSO, CONVOCACAO])).toContain(
    "2 avisos esperam a sua ordem.",
  );
});

test("sem rascunho, o campo vem vazio e o botão desligado", () => {
  const pagina = html([{ ...MENSAGEM, sugestao: null }]);

  expect(pagina).toMatch(
    /<button type="submit" class="btn b1" disabled="">Aprovo: mandar ao pregoeiro<\/button>/,
  );
});
