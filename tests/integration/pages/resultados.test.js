import { execSync } from "node:child_process";
import { renderToStaticMarkup } from "react-dom/server";
import database from "infra/database.js";
import edital from "models/edital.js";
import ListaDeEditais, { SELO_DA_IA } from "components/ListaDeEditais.js";

// Precisa do banco (npm run services:up) e do servidor (npm run dev) no ar.
// O teste pede as oportunidades à rota que a página usa e monta os cards
// com o mesmo componente da página.
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEditais();
  await criarEmpresa();
}, 30000);

afterAll(limpar);

const PREFIXO = "teste-pagina-resultados-";
// CNPJ alfanumérico válido que não é de empresa nenhuma.
const CNPJ = "ZZTESTECARD183";
const SAUDE = "zzcardsaude";
const SAO_PAULO = "3550308";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// Notas para a empresa de saúde de São Paulo: ramo 40 + localização
// (município 20, UF 15) + prazo (5 dias ou mais 10, menos 5).
const EDITAIS = [
  // 40 + 15 + 5 = 60
  { nome: "uf-2d", prazo: 2, ibge: "3509502", resumo: true },
  // 40 + 20 + 10 = 70
  { nome: "capital-20d", prazo: 20, ibge: SAO_PAULO, resumo: true },
  // 40 + 15 + 10 = 65, sem resumo
  { nome: "uf-10d", prazo: 10, ibge: "3509502", resumo: false },
];

async function criarEditais() {
  for (const dados of EDITAIS) {
    const numero = PREFIXO + dados.nome;

    await edital.salvar({
      numeroControlePNCP: numero,
      objetoCompra: `MATERIAL HOSPITALAR ${dados.nome}`,
      dataEncerramentoProposta: daquiADias(dados.prazo),
      dataAtualizacaoGlobal: "2026-09-30T10:39:54",
      anoCompra: 2026,
      sequencialCompra: 1,
      linkSistemaOrigem: `https://compras.exemplo.gov.br/${dados.nome}`,
      orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
      unidadeOrgao: {
        ufSigla: "SP",
        municipioNome: "Município de teste",
        codigoIbge: dados.ibge,
      },
    });

    await database.query({
      text: `
        UPDATE editais SET ramos = $2, resumo = $3
        WHERE numero_controle_pncp = $1;
      `,
      values: [
        numero,
        [SAUDE],
        dados.resumo
          ? JSON.stringify({
              o_que_compra: `Resumo do edital ${dados.nome}.`,
              quantidade_principal: null,
              valor: null,
              prazo: null,
              onde: "Município de teste/SP",
            })
          : null,
      ],
    });
  }
}

async function criarEmpresa() {
  await database.query({
    text: `
      INSERT INTO empresas (cnpj, razao_social, uf_sigla, municipio_nome, codigo_ibge, ramos)
      VALUES ($1, 'EMPRESA DOS CARDS', 'SP', 'SAO PAULO', $2, $3);
    `,
    values: [CNPJ, SAO_PAULO, [SAUDE]],
  });
}

async function limpar() {
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function oportunidades() {
  const resposta = await fetch(
    `http://localhost:3000/api/v1/empresas/${CNPJ}/oportunidades?por_pagina=20&pagina=1`,
  );

  expect(resposta.status).toBe(200);

  return (await resposta.json()).editais;
}

function contar(html, trecho) {
  return html.split(trecho).length - 1;
}

test("os cards vêm em ordem de nota", async () => {
  const editais = await oportunidades();
  const html = renderToStaticMarkup(<ListaDeEditais editais={editais} />);

  const notas = [...html.matchAll(/data-nota="(\d+)"/g)].map(([, nota]) =>
    Number(nota),
  );

  expect(notas).toEqual([70, 65, 60]);
  expect(html.indexOf("capital-20d")).toBeLessThan(html.indexOf("uf-10d"));
  expect(html.indexOf("uf-10d")).toBeLessThan(html.indexOf("uf-2d"));
});

test("todo resumo da IA vem com o selo e o link do original", async () => {
  const editais = await oportunidades();
  const html = renderToStaticMarkup(<ListaDeEditais editais={editais} />);

  const comResumo = editais.filter((encontrado) => encontrado.resumo);

  expect(comResumo).toHaveLength(2);
  expect(contar(html, SELO_DA_IA)).toBe(2);

  // Cada card com resumo tem o selo e o link do original dentro dele.
  const cards = html.split('<li class="cartao card"').slice(1);

  for (const card of cards) {
    const temResumo = card.includes("Resumo do edital");

    expect(card.includes(SELO_DA_IA)).toBe(temResumo);
    expect(card).toMatch(/href="https:\/\/compras\.exemplo\.gov\.br\/[^"]+"/);
  }
});

test("sem resumo, o card mostra o objeto original", async () => {
  const editais = await oportunidades();
  const html = renderToStaticMarkup(<ListaDeEditais editais={editais} />);

  expect(html).toContain("MATERIAL HOSPITALAR uf-10d");
});

test("cada card mostra a nota, o prazo com os dias que faltam e os motivos", async () => {
  const editais = await oportunidades();
  const html = renderToStaticMarkup(
    <ListaDeEditais editais={editais} />,
  ).replace(/<!-- -->/g, "");

  expect(html).toContain("70/100");
  expect(html).toContain("(horário de Brasília)");
  expect(html).toMatch(/faltam \d+ dias/);
  expect(html).toContain(
    "Seu ramo (zzcardsaude) combina com o objeto do edital",
  );
  expect(html).toContain("Edital na sua cidade (Município de teste/SP)");
  expect(html).toContain("ÓRGÃO DE TESTE");
  expect(html).toContain("não informado");
});

test("o detalhamento da nota fica pronto para abrir ao clicar", async () => {
  const editais = await oportunidades();
  const html = renderToStaticMarkup(<ListaDeEditais editais={editais} />);

  expect(html).toContain("<details");
  expect(html).toContain("Ramo 40/40");
  expect(html).toContain("Localização 20/20");
  expect(html).toContain("Prazo 10/10");
});

test("com o CNPJ da empresa, cada card leva ao checklist do edital", async () => {
  const editais = await oportunidades();
  const html = renderToStaticMarkup(
    <ListaDeEditais editais={editais} cnpj={CNPJ} />,
  );

  for (const encontrado of editais) {
    expect(html).toContain(`href="/editais/${encontrado.id}?cnpj=${CNPJ}"`);
  }
  expect(contar(html, "Ver o que falta")).toBe(editais.length);
});

test("sem o CNPJ, o card não tem o link do checklist", async () => {
  const editais = await oportunidades();
  const html = renderToStaticMarkup(<ListaDeEditais editais={editais} />);

  expect(html).not.toContain("Ver o que falta");
});

test("edital sendo resumido: o card avisa, sem resumo ainda", async () => {
  const editais = (await oportunidades()).map((encontrado) => ({
    ...encontrado,
    resumo: null,
  }));
  const html = renderToStaticMarkup(
    <ListaDeEditais editais={editais} resumindo={[editais[0].id]} />,
  );

  expect(contar(html, "Resumindo com IA")).toBe(1);
  expect(html).not.toContain(SELO_DA_IA);
});

describe("quantos documentos faltam, no card", () => {
  const EMPRESA = { pode_licitar: true, situacao_cadastral_nome: "ATIVA" };
  const EXIGENCIAS = [
    { categoria: "fiscal", documento: "cnpj", descricao: "CNPJ." },
    { categoria: "fiscal", documento: "certidao_fgts", descricao: "FGTS." },
    { categoria: "economica", documento: "balanco", descricao: "Balanço." },
  ];

  async function comExigencias() {
    const [primeiro, ...outros] = await oportunidades();

    return [{ ...primeiro, exigencias: EXIGENCIAS }, ...outros];
  }

  test("edital já lido: mostra quantos faltam", async () => {
    const editais = await comExigencias();
    const html = renderToStaticMarkup(
      <ListaDeEditais editais={editais} cnpj={CNPJ} empresa={EMPRESA} />,
    ).replace(/<!-- -->/g, "");

    // O CNPJ o Shoyu confere; FGTS e balanço faltam.
    expect(contar(html, "Faltam 2 de 3 documentos")).toBe(1);
  });

  test("conta as marcações e as certidões consultadas", async () => {
    const editais = await comExigencias();
    const html = renderToStaticMarkup(
      <ListaDeEditais
        editais={editais}
        cnpj={CNPJ}
        empresa={EMPRESA}
        marcados={{ balanco: { tem: true, validade: null } }}
        certidoes={{
          certidao_fgts: {
            documento: "certidao_fgts",
            situacao: "regular",
            tipo: "negativa",
            validade: "2099-12-31",
          },
        }}
      />,
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("Nenhum documento faltando");
  });

  test("edital ainda não lido: o card não mostra a conta", async () => {
    const editais = await oportunidades();
    const html = renderToStaticMarkup(
      <ListaDeEditais editais={editais} cnpj={CNPJ} empresa={EMPRESA} />,
    );

    expect(html).not.toContain("documentos");
  });
});
