import { renderToStaticMarkup } from "react-dom/server";
import Documentos from "components/painel/Documentos.js";
import { linhaDoDocumento } from "models/painel.js";

// A aba Documentos do painel (/app#documentos), com as linhas como o painel
// monta a partir de GET /api/v1/minha-empresa/documentos.
const ENVIADO = {
  nomeArquivo: "cnd federal.pdf",
  validade: "2027-03-31",
  enviadoEm: "2027-01-10T15:00:00.000Z",
  tamanho: 1234,
};

const FEDERAL = linhaDoDocumento({
  tipo: "certidao_federal",
  nome: "Certidão federal (Receita Federal e PGFN)",
  temValidade: true,
  comoObter: "https://servicos.receitafederal.gov.br/servico/certidoes/",
  enviado: ENVIADO,
  consultada: null,
  situacao: "valida",
});

const FGTS = linhaDoDocumento({
  tipo: "certidao_fgts",
  nome: "Certificado de regularidade do FGTS (CRF)",
  temValidade: true,
  comoObter: "https://consulta-crf.caixa.gov.br/",
  enviado: null,
  consultada: { validade: "2027-01-01" },
  situacao: "vencida",
});

const CONTRATO = linhaDoDocumento({
  tipo: "contrato_social",
  nome: "Contrato social, estatuto ou CCMEI",
  temValidade: false,
  comoObter: "/documentos/como-obter/contrato_social",
  enviado: null,
  consultada: null,
  situacao: "faltando",
});

const EMPRESA = { cnpj: "26546841000192" };

function html(props = {}) {
  return renderToStaticMarkup(
    <Documentos
      empresa={EMPRESA}
      documentos={[FEDERAL, FGTS, CONTRATO]}
      enviar={async () => {}}
      {...props}
    />,
  ).replace(/<!-- -->/g, "");
}

// O pedaço do HTML da linha do documento (e do formulário, se aberto).
function linha(pagina, tipo) {
  const inicio = pagina.indexOf(`data-tipo="${tipo}"`);
  const fim = pagina.indexOf("data-tipo=", inicio + 1);

  return pagina.slice(inicio, fim === -1 ? undefined : fim);
}

test("o topo diz o que pede atenção", () => {
  expect(html()).toContain("1 vencido · 1 faltando pedem atenção.");
  expect(html({ documentos: [FEDERAL] })).toContain("Todos em dia.");
});

test("faltando: Enviar e Como obter (o guia do Shoyu), sem Baixar", () => {
  const contrato = linha(html(), "contrato_social");

  expect(contrato).toContain(">Enviar<");
  expect(contrato).not.toContain(">Trocar<");
  expect(contrato).not.toContain(">Baixar<");
  expect(contrato).toContain('href="/documentos/como-obter/contrato_social"');
  expect(contrato).toContain(">Como obter<");
  expect(contrato).toContain("não vence");
});

test("enviado e válido: o nome do arquivo, Trocar e Baixar, sem Como obter", () => {
  const federal = linha(html(), "certidao_federal");

  expect(federal).toContain("cnd federal.pdf");
  expect(federal).toContain("31/03/2027");
  expect(federal).toContain(">Trocar<");
  expect(federal).not.toContain(">Enviar<");
  expect(federal).toMatch(
    /href="\/api\/v1\/minha-empresa\/documentos\/certidao_federal"[^>]*download/,
  );
  expect(federal).not.toContain("Como obter");
});

test("consultada pelo Shoyu e vencida: Enviar e Renovar no site oficial, em outra aba", () => {
  const fgts = linha(html(), "certidao_fgts");

  expect(fgts).toContain("Conferida pelo Shoyu");
  expect(fgts).toContain(">Enviar<");
  expect(fgts).not.toContain(">Baixar<");
  expect(fgts).toMatch(
    /href="https:\/\/consulta-crf\.caixa\.gov\.br\/"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>Renovar</,
  );
});

test("o formulário aberto: só PDF até 5 MB, e a validade só quando vence", () => {
  const federal = linha(
    html({ abertoInicial: "certidao_federal" }),
    "certidao_federal",
  );

  expect(federal).toContain('accept="application/pdf,.pdf"');
  expect(federal).toContain("Arquivo em PDF, até 5 MB");
  expect(federal).toMatch(/type="date"[^>]*value="2027-03-31"/);

  const contrato = linha(
    html({ abertoInicial: "contrato_social" }),
    "contrato_social",
  );

  expect(contrato).toContain('accept="application/pdf,.pdf"');
  expect(contrato).not.toContain('type="date"');
});

test("sem o link antigo para /documentos", () => {
  expect(html()).not.toContain('href="/documentos"');
});

test("sem empresa: pede o CNPJ no Início", () => {
  expect(html({ empresa: null })).toContain('href="#inicio"');
});
