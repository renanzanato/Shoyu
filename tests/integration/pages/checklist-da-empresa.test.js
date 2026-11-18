import { renderToStaticMarkup } from "react-dom/server";
import ChecklistDaEmpresa from "components/ChecklistDaEmpresa.js";

// O checklist como sai do servidor, antes do navegador rodar os efeitos.

const EMPRESA = {
  cnpj: "12345678000195",
  razao_social: "EMPRESA DE TESTE",
  pode_licitar: true,
  situacao_cadastral_nome: "ATIVA",
  porte_id: 5,
  ramos: [],
  sancoes: { situacao: "nao_conferido", sancoes: [] },
  certidoes: {},
  certidoesAutomaticas: true,
  consultarCertidoesSozinho: false,
};

const EDITAL = {
  id: "0b9c8d7e-1234-4abc-8def-0123456789ab",
  ramos: [],
  itens: [],
  data_encerramento_proposta: null,
};

function renderizar(empresa) {
  return renderToStaticMarkup(
    <ChecklistDaEmpresa empresa={empresa} edital={EDITAL} lidas={null} />,
  ).replace(/<!-- -->/g, "");
}

test("falta certidão válida: já começa consultando, sem esperar o clique", () => {
  const html = renderizar({ ...EMPRESA, consultarCertidoesSozinho: true });

  expect(html).toContain("Consultando as certidões");
});

test("certidões em dia (ou consultadas há pouco): fica o botão para consultar de novo", () => {
  const html = renderizar(EMPRESA);

  expect(html).toContain("Consultar certidões federal, FGTS e trabalhista");
  expect(html).not.toContain("Consultando as certidões");
});

test("as certidões aparecem mesmo antes de as exigências serem lidas", () => {
  expect(renderizar(EMPRESA)).toContain("Consultar certidões");
});

test("sem o token da Infosimples: sem botão e sem consulta", () => {
  const html = renderizar({
    ...EMPRESA,
    certidoesAutomaticas: false,
    consultarCertidoesSozinho: false,
  });

  expect(html).not.toContain("Consultar certidões");
  expect(html).not.toContain("Consultando as certidões");
});
