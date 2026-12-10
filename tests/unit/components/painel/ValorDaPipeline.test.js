import { renderToStaticMarkup } from "react-dom/server";
import { Funil } from "components/painel/Acompanhamento.js";
import Inicio from "components/painel/Inicio.js";

const ETAPAS = [
  { id: "analisando", nome: "Analisando" },
  { id: "documentos", nome: "Documentos" },
  { id: "resultado", nome: "Resultado" },
];

const EMPRESA = {
  cnpj: "26546841000192",
  razao_social: "PAPELARIA EXEMPLO LTDA",
  nome_fantasia: "Papelaria Exemplo",
  pode_licitar: true,
};

function item(parcial) {
  return {
    edital_id: "e1",
    etapa: "analisando",
    objeto_compra: "Papel",
    valor_total_estimado: 22000,
    data_encerramento_proposta: null,
    ...parcial,
  };
}

function html(no) {
  return renderToStaticMarkup(no).replace(/<!-- -->/g, "");
}

test("o funil destaca o total em disputa e o valor de cada etapa", () => {
  const pagina = html(
    <Funil
      empresa={EMPRESA}
      funil={{
        etapas: ETAPAS,
        itens: [
          item({ edital_id: "e1", valor_total_estimado: 22000 }),
          item({
            edital_id: "e2",
            etapa: "documentos",
            objeto_compra: "Caneta",
            valor_total_estimado: null,
          }),
          item({
            edital_id: "e3",
            etapa: "resultado",
            objeto_compra: "Clips",
            valor_total_estimado: 9000,
            resultado: "perdeu",
          }),
        ],
        descartados: [],
      }}
      abrir={() => {}}
      mover={() => {}}
      remover={() => {}}
      restaurar={() => {}}
    />,
  );

  expect(pagina).toContain('aria-label="Valor em disputa"');
  expect(pagina).toContain("em disputa");
  expect(pagina).toContain("R$\u00a022.000,00");
  expect(pagina).toContain(
    "Sem os descartados e sem os perdidos. 1 edital ficou sem valor (não informado ou sigiloso). 1 perdido ficou de fora.",
  );
  expect(pagina).toMatch(/data-etapa="documentos"[\s\S]*?>sem valor</);
  expect(pagina).toMatch(
    /data-etapa="analisando"[\s\S]*?>R\$\u00a022\.000,00</,
  );
  expect(pagina).not.toContain("R$\u00a09.000,00");
});

test("sem edital no funil, o total não aparece", () => {
  const pagina = html(
    <Funil
      empresa={EMPRESA}
      funil={{ etapas: ETAPAS, itens: [], descartados: [] }}
      abrir={() => {}}
      mover={() => {}}
      remover={() => {}}
      restaurar={() => {}}
    />,
  );

  expect(pagina).not.toContain("Valor em disputa");
  expect(pagina).toContain("Nenhum edital em andamento.");
  expect(pagina).toContain('href="#oportunidades"');
  expect(pagina).not.toContain(">vazio<");
});

test("o funil mostra o valor ganho, dentro do total", () => {
  const pagina = html(
    <Funil
      empresa={EMPRESA}
      funil={{
        etapas: ETAPAS,
        itens: [
          item({ edital_id: "e1", valor_total_estimado: 22000 }),
          item({
            edital_id: "e2",
            etapa: "resultado",
            objeto_compra: "Caneta",
            valor_total_estimado: 8000,
            resultado: "ganhou",
          }),
        ],
        descartados: [],
      }}
      abrir={() => {}}
      mover={() => {}}
      remover={() => {}}
      restaurar={() => {}}
    />,
  );

  expect(pagina).toContain(">ganho<");
  expect(pagina).toContain("R$\u00a08.000,00");
  expect(pagina).toContain(
    "R$\u00a08.000,00 em 1 edital ganho, dentro do total.",
  );
  expect(pagina).toContain("R$\u00a030.000,00");
});

test("o cartão do funil mostra os dias e destaca o prazo curto", () => {
  const pagina = html(
    <Funil
      empresa={EMPRESA}
      agora={new Date("2026-11-21T15:00:00-03:00")}
      funil={{
        etapas: ETAPAS,
        itens: [
          item({
            edital_id: "e1",
            valor_total_estimado: 22000,
            data_encerramento_proposta: "2026-11-24T10:00:00-03:00",
          }),
        ],
        descartados: [],
      }}
      abrir={() => {}}
      mover={() => {}}
      remover={() => {}}
      restaurar={() => {}}
    />,
  );

  expect(pagina).toContain("faltam 3 dias");
  expect(pagina).toContain('class="kc pede-atencao"');
  expect(pagina).toContain("1 edital fecha em até 7 dias.");
});

test("no início, o funil em disputa fica em destaque", () => {
  const pagina = html(
    <Inicio
      usuario={{ nome: "Maria Souza" }}
      empresa={EMPRESA}
      aviso={null}
      confirmarEmpresa={() => {}}
      editais={{ estado: "pronto", total: 2 }}
      funil={{
        etapas: ETAPAS,
        itens: [item({ valor_total_estimado: 22000 })],
        descartados: [],
      }}
      documentos={[]}
      certidoes={{}}
      avisar={() => {}}
    />,
  );

  expect(pagina).toContain('class="kpi atalho hl"');
  expect(pagina).toContain("R$\u00a022.000,00");
});
