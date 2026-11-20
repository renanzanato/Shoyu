import { renderToStaticMarkup } from "react-dom/server";
import DocumentosDaEmpresa from "components/DocumentosDaEmpresa.js";

// Itens como a API devolve (GET /api/v1/minha-empresa/documentos).
const FEDERAL = {
  tipo: "certidao_federal",
  nome: "Certidão federal (Receita Federal e PGFN)",
  temValidade: true,
  comoObter: "https://servicos.receitafederal.gov.br/servico/certidoes/",
  enviado: {
    nomeArquivo: "cnd federal.pdf",
    validade: "2027-03-31",
    enviadoEm: "2027-01-10T15:00:00.000Z",
    tamanho: 1234,
  },
  situacao: "valida",
};

const FGTS = {
  tipo: "certidao_fgts",
  nome: "Certificado de regularidade do FGTS (CRF)",
  temValidade: true,
  comoObter: "https://consulta-crf.caixa.gov.br/",
  enviado: { ...FEDERAL.enviado, validade: "2027-01-15" },
  situacao: "vence_em_breve",
};

const TRABALHISTA = {
  tipo: "certidao_trabalhista",
  nome: "Certidão negativa de débitos trabalhistas (CNDT)",
  temValidade: true,
  comoObter: "https://cndt-certidao.tst.jus.br/inicio.faces",
  enviado: { ...FEDERAL.enviado, validade: "2027-01-01" },
  situacao: "vencida",
};

const CONTRATO = {
  tipo: "contrato_social",
  nome: "Contrato social, estatuto ou CCMEI",
  temValidade: false,
  comoObter: "/documentos/como-obter/contrato_social",
  enviado: null,
  situacao: "faltando",
};

const DOCUMENTOS = [FEDERAL, FGTS, TRABALHISTA, CONTRATO];
const RESUMO = { valida: 1, vence_em_breve: 1, vencida: 1, faltando: 1 };

function html(props = {}) {
  return renderToStaticMarkup(
    <DocumentosDaEmpresa
      documentos={DOCUMENTOS}
      resumo={RESUMO}
      onEnviar={() => {}}
      {...props}
    />,
  ).replace(/<!-- -->/g, "");
}

// O pedaço do HTML da linha do documento.
function linha(pagina, tipo) {
  const inicio = pagina.indexOf(`data-tipo="${tipo}"`);
  const fim = pagina.indexOf("</tr>", inicio);

  return pagina.slice(inicio, fim);
}

test("o resumo no topo", () => {
  expect(html()).toContain("1 válido, 1 vence em breve, 1 vencido, 1 faltando");
});

test("cada documento com o marcador colorido e o texto da situação", () => {
  const pagina = html();

  expect(linha(pagina, "certidao_federal")).toMatch(
    /class="marcador marcador-valida"[^>]*><\/span>Válida/,
  );
  expect(linha(pagina, "certidao_fgts")).toMatch(
    /marcador-vence_em_breve[^>]*><\/span>Vence em breve/,
  );
  expect(linha(pagina, "certidao_trabalhista")).toMatch(
    /marcador-vencida[^>]*><\/span>Vencida/,
  );
  expect(linha(pagina, "contrato_social")).toMatch(
    /marcador-faltando[^>]*><\/span>Faltando/,
  );
});

test("a validade em dd/mm/aaaa; sem validade, diz que não vence", () => {
  const pagina = html({
    documentos: [
      FEDERAL,
      { ...CONTRATO, enviado: FEDERAL.enviado, situacao: "valida" },
    ],
  });

  expect(linha(pagina, "certidao_federal")).toContain("31/03/2027");
  expect(linha(pagina, "contrato_social")).toContain("Não vence");
});

test("faltando: Enviar e Como obter, sem Baixar", () => {
  const contrato = linha(html(), "contrato_social");

  expect(contrato).toContain(">Enviar<");
  expect(contrato).not.toContain(">Trocar<");
  expect(contrato).not.toContain(">Baixar<");
  expect(contrato).toContain('href="/documentos/como-obter/contrato_social"');
});

test("enviado: Trocar, Baixar e Como obter", () => {
  const federal = linha(html(), "certidao_federal");

  expect(federal).toContain(">Trocar<");
  expect(federal).not.toContain(">Enviar<");
  expect(federal).toContain(
    'href="/api/v1/minha-empresa/documentos/certidao_federal"',
  );
  expect(federal).toContain(">Baixar<");
});

test("o site oficial abre em outra aba", () => {
  const federal = linha(html(), "certidao_federal");

  expect(federal).toMatch(
    /href="https:\/\/servicos\.receitafederal[^"]*"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/,
  );
});

test("o formulário do envio aberto: só PDF e a validade quando tem", () => {
  const federal = linha(
    html({ abertoInicial: "certidao_federal" }),
    "certidao_federal",
  );

  expect(federal).toContain('accept="application/pdf,.pdf"');
  expect(federal).toMatch(/type="date"[^>]*required/);
  expect(federal).toContain("até 5 MB");

  const contrato = linha(
    html({ abertoInicial: "contrato_social" }),
    "contrato_social",
  );

  expect(contrato).toContain('accept="application/pdf,.pdf"');
  expect(contrato).not.toContain('type="date"');
});

test("o erro do envio aparece", () => {
  expect(html({ erro: "Envie o documento em PDF." })).toContain(
    "Envie o documento em PDF.",
  );
});

test("sem emoji", () => {
  expect(html()).not.toMatch(/\p{Extended_Pictographic}/u);
});
