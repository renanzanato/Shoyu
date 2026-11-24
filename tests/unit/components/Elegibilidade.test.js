import { renderToStaticMarkup } from "react-dom/server";
import Elegibilidade, {
  FaseNaOrigem,
  ForaDasNovas,
} from "components/Elegibilidade.js";
import ListaDeEditais from "components/ListaDeEditais.js";

const PORTAL =
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=92546605000472026";

const ABERTO = {
  status: "aberto",
  texto: "Aberto para nova proposta",
  motivo:
    "O PNCP informa que o recebimento de propostas vai até 04/12/2026 às 10:30 (horário de Brasília).",
  fonte: {
    nome: "PNCP",
    link: "https://pncp.gov.br/app/editais/01674973000179/2026/39",
  },
  trecho: null,
  portal: PORTAL,
};

const CONFLITO = {
  status: "prazo_encerrado",
  texto: "Prazo de nova proposta encerrado",
  motivo:
    "Há um aviso de revogação publicado no PNCP em 07/10/2026: a licitação não recebe mais propostas, ainda que a situação no PNCP não tenha sido atualizada.",
  fonte: {
    nome: "Aviso publicado no PNCP em 07/10/2026",
    link: "https://pncp.gov.br/pncp-api/v1/aviso.pdf",
  },
  trecho:
    "Aviso de Revogacao do Pregao 90013-2026 e Compras GOV n. 47-2026.pdf",
  portal: PORTAL,
};

const CONVOCADOS = {
  ...CONFLITO,
  status: "restrito_a_convocados",
  texto: "Restrito a convocados",
  motivo: "O prazo é para a proposta ajustada de quem já foi convocado.",
  fonte: ABERTO.fonte,
  trecho: "Proposta ajustada somente pelo licitante convocado.",
};

function html(elemento) {
  return renderToStaticMarkup(elemento).replace(/<!-- -->/g, "");
}

describe("Elegibilidade", () => {
  test("o selo com a situação, o motivo e a fonte com link", () => {
    const pagina = html(<Elegibilidade decisao={ABERTO} />);

    expect(pagina).toMatch(
      /class="elegibilidade elegibilidade-aberto"[\s\S]*Aberto para nova proposta/,
    );
    expect(pagina).toContain(ABERTO.motivo);
    expect(pagina).toMatch(
      /Fonte: <a href="https:\/\/pncp\.gov\.br\/app\/editais\/01674973000179\/2026\/39"[^>]*target="_blank"[^>]*>PNCP<\/a>/,
    );
  });

  test("com trecho ou aviso: aparece entre aspas", () => {
    const pagina = html(<Elegibilidade decisao={CONFLITO} />);

    expect(pagina).toContain(`<q>${CONFLITO.trecho}</q>`);
    expect(pagina).toContain("Aviso publicado no PNCP em 07/10/2026");
  });

  test("nunca manda conferir no portal: o Shoyu garante a fase", () => {
    const NAO_CONFIRMADO = {
      ...CONFLITO,
      status: "nao_confirmado",
      texto: "Não confirmado como aberto",
      motivo:
        "O PNCP diz que as propostas são recebidas de 29/07/2024 a 13/08/2027. Nenhuma licitação desta modalidade fica 9 meses ou mais recebendo propostas: a data está errada no PNCP.",
    };

    for (const decisao of [ABERTO, CONFLITO, NAO_CONFIRMADO]) {
      const pagina = html(<Elegibilidade decisao={decisao} />);

      expect(pagina).not.toMatch(/confirmar no portal|confira no portal/i);
    }
  });

  test("sem decisão (fora do escopo): nada", () => {
    expect(html(<Elegibilidade decisao={null} />)).toBe("");
  });
});

describe("ForaDasNovas", () => {
  const FORA = [
    {
      id: "e1",
      objeto_compra: "Aquisição de equipamentos para cozinha",
      resumo: null,
      nota: 80,
      elegibilidade: CONVOCADOS,
    },
    {
      id: "e2",
      objeto_compra: "Material hospitalar",
      resumo: { titulo: "Material hospitalar para UBS" },
      nota: 60,
      elegibilidade: CONFLITO,
    },
  ];

  test("quantos ficaram fora e por quê, com o link para cada edital", () => {
    const pagina = html(<ForaDasNovas editais={FORA} />);

    expect(pagina).toMatch(
      /2 editais combinam, mas ficaram fora das novas oportunidades/,
    );
    expect(pagina).toContain('href="/editais/e1"');
    expect(pagina).toContain("Restrito a convocados");
    expect(pagina).toContain("Prazo de nova proposta encerrado");
    expect(pagina).toContain(CONVOCADOS.trecho);
  });

  test("nenhum fora: nada", () => {
    expect(html(<ForaDasNovas editais={[]} />)).toBe("");
  });
});

test("o card das novas oportunidades mostra a decisão", () => {
  const pagina = html(
    <ListaDeEditais
      editais={[
        {
          id: "e3",
          objeto_compra: "Material de escritório",
          resumo: null,
          nota: 70,
          detalhamento: { ramo: 40, palavras: 0, localizacao: 20, prazo: 10 },
          motivos: [],
          data_encerramento_proposta: "2026-12-04T13:30:00Z",
          elegibilidade: ABERTO,
        },
      ]}
    />,
  );

  expect(pagina).toContain("Aberto para nova proposta");
  expect(pagina).toContain(ABERTO.motivo);
});

test("sem emoji", () => {
  const pagina = html(<Elegibilidade decisao={CONFLITO} />);

  expect(pagina).not.toMatch(/\p{Extended_Pictographic}/u);
});

// O estado na plataforma de origem, na frase que o model monta
// (models/elegibilidade.js descreverOrigem).
describe("FaseNaOrigem", () => {
  const NAO_CONFIRMADA = {
    estado: "nao_confirmado",
    descricao:
      "Fase na plataforma de origem não confirmada (Compras.gov.br): o Shoyu ainda não lê a fase nesta plataforma.",
    fonte: null,
    confirmadoEm: null,
    motivo: "sem_integracao",
  };
  const CONFIRMADA = {
    estado: "nao_aceitando",
    descricao:
      "Confirmado no BLL Compras em 22/11/2026 às 16:55: “HOMOLOGADO”, não aceita proposta nova.",
    fonte: { nome: "BLL Compras", link: "https://bllcompras.com/x" },
    confirmadoEm: "2026-11-22T19:55:00.000Z",
    motivo: null,
  };

  test("a decisão pelo PNCP mostra que a fase na plataforma não foi confirmada", () => {
    const pagina = html(
      <Elegibilidade decisao={{ ...ABERTO, origem: NAO_CONFIRMADA }} />,
    );

    expect(pagina).toContain(NAO_CONFIRMADA.descricao);
    expect(pagina).not.toContain("Ver na plataforma");
  });

  test("na decisão, a confirmada não se repete: o motivo já diz", () => {
    const pagina = html(
      <Elegibilidade decisao={{ ...CONFLITO, origem: CONFIRMADA }} />,
    );

    expect(pagina).not.toContain(CONFIRMADA.descricao);
  });

  test("sozinha (detalhe sem decisão), a confirmada traz o link para a plataforma", () => {
    const pagina = html(<FaseNaOrigem origem={CONFIRMADA} />);

    expect(pagina).toContain(CONFIRMADA.descricao);
    expect(pagina).toContain('href="https://bllcompras.com/x"');
  });

  test("sem estado, nada", () => {
    expect(html(<FaseNaOrigem origem={null} />)).toBe("");
  });
});
