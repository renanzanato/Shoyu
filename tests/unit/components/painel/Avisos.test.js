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
