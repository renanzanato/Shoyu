const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const documento = require("../../../../infra/documento.js");
const ia = require("../../../../infra/ia.js");
const arquivo = require("../../../../models/arquivo.js");
const edital = require("../../../../models/edital.js");
const exigencias = require("../../../../models/exigencias.js");
const { criarPdf } = require("../../../fixtures/pdf.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
}, 30000);

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

const PREFIXO = "teste-exigencias-";

const URL_DO_EDITAL =
  "https://pncp.gov.br/pncp-api/v1/orgaos/46374500000194/compras/2026/1/arquivos/1";

const PAGINAS = [
  "EDITAL DE PREGÃO ELETRÔNICO Nº 12/2026\n8. DA HABILITAÇÃO\n" +
    "8.1. Certidão Negativa de Débitos relativos aos Tributos Federais e à Dívida Ativa da União.\n" +
    "8.2. Atestado de capacidade técnica que comprove o fornecimento de luvas em quantidade compatível.",
  "8.3. Balanço patrimonial do último exercício social, já exigível e apresentado na forma da lei.\n" +
    "9. A licitante deverá enviar amostra do produto no prazo de 5 dias úteis após a convocação.",
];

const CERTIDAO = {
  categoria: "fiscal",
  documento: "certidao_federal",
  descricao: "Certidão negativa de débitos federais.",
  trecho:
    "Certidão Negativa de Débitos relativos aos Tributos Federais e à Dívida Ativa da União",
};

const BALANCO = {
  categoria: "economica",
  documento: "balanco",
  descricao: "Balanço patrimonial do último ano.",
  trecho: "Balanço patrimonial do último exercício social",
};

const INVENTADA = {
  categoria: "tecnica",
  documento: "registro_conselho",
  descricao: "Registro no CRQ.",
  trecho: "Certidão de registro no Conselho Regional de Química",
};

const ARQUIVO_EDITAL = {
  sequencialDocumento: 1,
  titulo: "edital-pregao-12-2026.pdf",
  tipoDocumentoId: 2,
  tipoDocumentoNome: "Edital",
  url: URL_DO_EDITAL,
};

// Salva um edital com os arquivos dados e devolve o id.
async function criarEdital(nome, arquivos = [ARQUIVO_EDITAL]) {
  const numero = PREFIXO + nome;

  await edital.salvar({
    numeroControlePNCP: numero,
    objetoCompra: "Aquisição de luvas de procedimento",
    anoCompra: 2026,
    sequencialCompra: 1,
    orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
    unidadeOrgao: { ufSigla: "SP", municipioNome: "Campinas" },
  });
  await arquivo.substituirDoEdital(numero, arquivos);

  const resultado = await database.query({
    text: "SELECT id FROM editais WHERE numero_controle_pncp = $1;",
    values: [numero],
  });

  return resultado.rows[0].id;
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function guardado(id) {
  const resultado = await database.query({
    text: "SELECT exigencias FROM editais WHERE id = $1;",
    values: [id],
  });

  return resultado.rows[0].exigencias;
}

// Simula o download: devolve o PDF com estas páginas (ou lança o Error).
function simularDownload(paginas = PAGINAS) {
  return jest.spyOn(documento, "baixar").mockImplementation(async () => {
    if (paginas instanceof Error) throw paginas;

    return criarPdf(paginas);
  });
}

// Simula a IA: cada chamada usa a próxima resposta da lista.
function simularIa(...respostas) {
  let chamada = 0;

  jest.spyOn(ia, "configurada").mockReturnValue(true);

  return jest.spyOn(ia, "gerarJson").mockImplementation(async () => {
    const resposta = respostas[Math.min(chamada++, respostas.length - 1)];

    if (resposta instanceof Error) throw resposta;

    return { dados: resposta, modelo: "modelo-de-teste" };
  });
}

test("lê o edital, guarda e devolve as exigências com a página", async () => {
  const id = await criarEdital("le");
  const download = simularDownload();
  const pedido = simularIa({
    traz_exigencias: true,
    exigencias: [CERTIDAO, BALANCO],
  });

  const resultado = await exigencias.ler(id);

  expect(resultado).toEqual({
    situacao: "lidas",
    mensagem: null,
    arquivo: {
      titulo: "edital-pregao-12-2026.pdf",
      url: URL_DO_EDITAL,
      no_zip: null,
    },
    exigencias: [
      { ...CERTIDAO, pagina: 1 },
      { ...BALANCO, pagina: 2 },
    ],
    modelo: "modelo-de-teste",
    lidas_em: expect.any(String),
    versao: exigencias.VERSAO,
  });
  expect(await guardado(id)).toEqual(resultado);
  expect(download).toHaveBeenCalledWith(URL_DO_EDITAL);

  // A IA recebe o texto de cada página, com o número dela.
  expect(pedido.mock.calls[0][0].entrada).toEqual({
    paginas: [
      { pagina: 1, texto: PAGINAS[0] },
      { pagina: 2, texto: PAGINAS[1] },
    ],
  });
});

test("já lido: devolve o guardado, sem baixar nem chamar a IA", async () => {
  const id = await criarEdital("guardado");
  simularDownload();
  simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

  const primeira = await exigencias.ler(id);

  jest.restoreAllMocks();
  const download = simularDownload();
  const pedido = simularIa({ traz_exigencias: true, exigencias: [BALANCO] });

  expect(await exigencias.ler(id)).toEqual(primeira);
  expect(download).not.toHaveBeenCalled();
  expect(pedido).not.toHaveBeenCalled();
});

test("lido por uma versão antiga da leitura (sem o catálogo de documentos): lê de novo", async () => {
  const id = await criarEdital("versao-antiga");
  simularDownload();
  simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

  const primeira = await exigencias.ler(id);
  const { versao, ...antiga } = primeira;

  await database.query({
    text: "UPDATE editais SET exigencias = $2 WHERE id = $1;",
    values: [id, JSON.stringify(antiga)],
  });

  const pedido = simularIa({ traz_exigencias: true, exigencias: [BALANCO] });
  const segunda = await exigencias.ler(id);

  expect(pedido).toHaveBeenCalled();
  expect(segunda.versao).toBe(exigencias.VERSAO);
  expect(segunda.exigencias).toEqual([{ ...BALANCO, pagina: 2 }]);
});

test("o arquivo principal mudou: lê de novo", async () => {
  const id = await criarEdital("mudou");
  simularDownload();
  simularIa(
    { traz_exigencias: true, exigencias: [CERTIDAO] },
    { traz_exigencias: true, exigencias: [BALANCO] },
  );

  await exigencias.ler(id);
  await arquivo.substituirDoEdital(PREFIXO + "mudou", [
    { ...ARQUIVO_EDITAL, url: `${URL_DO_EDITAL}-retificado` },
  ]);

  const segunda = await exigencias.ler(id);

  expect(segunda.arquivo.url).toBe(`${URL_DO_EDITAL}-retificado`);
  expect(segunda.exigencias).toEqual([{ ...BALANCO, pagina: 2 }]);
});

test("escolhe o Edital entre os arquivos, não o primeiro da lista", async () => {
  const id = await criarEdital("principal", [
    {
      sequencialDocumento: 1,
      titulo: "planilha.pdf",
      tipoDocumentoId: 16,
      tipoDocumentoNome: "Outros Documentos",
      url: `${URL_DO_EDITAL}-planilha`,
    },
    { ...ARQUIVO_EDITAL, sequencialDocumento: 2 },
  ]);
  const download = simularDownload();
  simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

  await exigencias.ler(id);

  expect(download).toHaveBeenCalledWith(URL_DO_EDITAL);
});

test("exigência inventada: segunda chance com o motivo, e fica só a que está no edital", async () => {
  const id = await criarEdital("inventada");
  simularDownload();
  const pedido = simularIa(
    { traz_exigencias: true, exigencias: [CERTIDAO, INVENTADA] },
    { traz_exigencias: true, exigencias: [CERTIDAO, INVENTADA] },
  );

  const resultado = await exigencias.ler(id);

  expect(pedido).toHaveBeenCalledTimes(2);
  expect(pedido.mock.calls[1][0].instrucoes).toMatch(
    /Conselho Regional de Química.*não está no edital/,
  );
  expect(resultado.exigencias).toEqual([{ ...CERTIDAO, pagina: 1 }]);
});

test("a segunda resposta corrige: fica com ela", async () => {
  const id = await criarEdital("corrige");
  simularDownload();
  simularIa(
    { traz_exigencias: true, exigencias: [INVENTADA] },
    { traz_exigencias: true, exigencias: [CERTIDAO, BALANCO] },
  );

  expect((await exigencias.ler(id)).exigencias).toHaveLength(2);
});

test("resposta fora do formato duas vezes: erro da IA e nada guardado", async () => {
  const id = await criarEdital("formato");
  simularDownload();
  simularIa("texto solto", null);

  await expect(exigencias.ler(id)).rejects.toBeInstanceOf(
    ia.ErroIaIndisponivel,
  );
  expect(await guardado(id)).toBeNull();
});

test("o documento não traz exigências: avisa e guarda", async () => {
  const id = await criarEdital("sem-exigencias");
  simularDownload();
  simularIa({ traz_exigencias: false, exigencias: [] });

  const resultado = await exigencias.ler(id);

  expect(resultado).toMatchObject({
    situacao: "sem_exigencias",
    mensagem: expect.stringMatching(/Documentos/),
    exigencias: [],
  });
  expect(await guardado(id)).toEqual(resultado);
});

test("a IA diz que há exigências, mas nenhuma está no edital: sem exigências", async () => {
  const id = await criarEdital("todas-inventadas");
  simularDownload();
  simularIa({ traz_exigencias: true, exigencias: [INVENTADA] });

  expect((await exigencias.ler(id)).situacao).toBe("sem_exigencias");
});

test("PDF escaneado: avisa, guarda e não chama a IA", async () => {
  const id = await criarEdital("escaneado");
  simularDownload(["", ""]);
  const pedido = simularIa({ traz_exigencias: true, exigencias: [] });

  const resultado = await exigencias.ler(id);

  expect(resultado).toMatchObject({
    situacao: "ilegivel",
    mensagem: expect.stringMatching(/escaneado/),
    arquivo: { url: URL_DO_EDITAL },
    exigencias: [],
  });
  expect(await guardado(id)).toEqual(resultado);
  expect(pedido).not.toHaveBeenCalled();
});

test("falha no download: avisa, mas não guarda (pode dar certo depois)", async () => {
  const id = await criarEdital("download");
  simularDownload(new documento.ErroDocumentoIlegivel("download"));
  simularIa({ traz_exigencias: true, exigencias: [] });

  expect((await exigencias.ler(id)).situacao).toBe("ilegivel");
  expect(await guardado(id)).toBeNull();
});

// Edital real (PNCP 62655246000159/2024/145): 228 páginas e 1,3 milhão de
// caracteres, 870 mil deles em 8 páginas de planilha de preços.
const PLANILHA = "12 0,666666667 11 0,727272727 28 0,285714286 ".repeat(30_000);

test("planilhas de números enormes não contam no tamanho nem vão para a IA", async () => {
  const id = await criarEdital("planilha");
  jest.spyOn(documento, "baixar").mockResolvedValue(Buffer.from(""));
  jest
    .spyOn(documento, "extrairTexto")
    .mockResolvedValue({ paginas: [...PAGINAS, PLANILHA], arquivoNoZip: null });
  const pedido = simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

  const resultado = await exigencias.ler(id);

  expect(resultado.situacao).toBe("lidas");
  const enviadas = pedido.mock.calls[0][0].entrada.paginas;
  expect(enviadas).toHaveLength(3);
  expect(enviadas[2].texto).toMatch(/planilha/i);
});

// Simula o texto extraído do PDF, sem montar um PDF de 1 milhão de
// caracteres.
function simularTexto(paginas) {
  jest.spyOn(documento, "baixar").mockResolvedValue(Buffer.from(""));
  jest
    .spyOn(documento, "extrairTexto")
    .mockResolvedValue({ paginas, arquivoNoZip: null });
}

test("página do trecho continua certa depois de uma planilha omitida", async () => {
  const id = await criarEdital("planilha-antes");
  simularTexto([PLANILHA, ...PAGINAS]);
  simularIa({ traz_exigencias: true, exigencias: [CERTIDAO, BALANCO] });

  const resultado = await exigencias.ler(id);

  expect(resultado.exigencias).toEqual([
    { ...CERTIDAO, pagina: 2 },
    { ...BALANCO, pagina: 3 },
  ]);
});

test("trecho copiado de uma planilha omitida é recusado", async () => {
  const id = await criarEdital("trecho-na-planilha");
  simularTexto([...PAGINAS, PLANILHA]);
  const daPlanilha = {
    ...CERTIDAO,
    descricao: "Números da planilha.",
    trecho: "12 0,666666667 11 0,727272727 28 0,285714286",
  };
  const pedido = simularIa({
    traz_exigencias: true,
    exigencias: [CERTIDAO, daPlanilha],
  });

  const resultado = await exigencias.ler(id);

  expect(pedido).toHaveBeenCalledTimes(2);
  expect(resultado.exigencias).toEqual([{ ...CERTIDAO, pagina: 1 }]);
});

test("só planilhas: a IA não acha exigências e o edital fica sem elas", async () => {
  const id = await criarEdital("so-planilhas");
  simularTexto([PLANILHA, PLANILHA]);
  const pedido = simularIa({ traz_exigencias: false, exigencias: [] });

  const resultado = await exigencias.ler(id);

  expect(resultado.situacao).toBe("sem_exigencias");
  expect(pedido.mock.calls[0][0].entrada.paginas).toEqual([
    { pagina: 1, texto: expect.stringMatching(/planilha/i) },
    { pagina: 2, texto: expect.stringMatching(/planilha/i) },
  ]);
});

test("longo demais mesmo sem as planilhas: avisa, guarda e não lê de novo", async () => {
  const id = await criarEdital("longo-de-texto");
  simularTexto([PAGINAS[0].repeat(6_000)]);
  const pedido = simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

  const resultado = await exigencias.ler(id);

  expect(resultado).toMatchObject({
    situacao: "ilegivel",
    mensagem:
      "O edital é longo demais para ler aqui. Veja o arquivo em Documentos.",
  });
  expect(await guardado(id)).toEqual(resultado);
  expect(pedido).not.toHaveBeenCalled();

  // Na próxima visita, devolve o guardado sem baixar de novo.
  documento.baixar.mockClear();
  expect(await exigencias.ler(id)).toEqual(resultado);
  expect(documento.baixar).not.toHaveBeenCalled();
});

test("PDF de verdade com uma página de planilha: o leitor tira o texto e ela é omitida", async () => {
  const id = await criarEdital("pdf-com-planilha");
  const planilha = "12 0,666666667 11 0,727272727 28 0,285714286\n".repeat(70);
  simularDownload([...PAGINAS, planilha]);
  const pedido = simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

  const resultado = await exigencias.ler(id);

  expect(resultado.situacao).toBe("lidas");
  const enviadas = pedido.mock.calls[0][0].entrada.paginas;
  expect(enviadas).toHaveLength(3);
  expect(enviadas[0].texto).toMatch(/Certidão Negativa/);
  expect(enviadas[2].texto).toMatch(/planilha/i);
});

test("'longo demais' guardado antes de tirar as planilhas: lê de novo", async () => {
  const id = await criarEdital("longo-guardado");

  await database.query({
    text: "UPDATE editais SET exigencias = $2 WHERE id = $1;",
    values: [
      id,
      JSON.stringify({
        situacao: "ilegivel",
        mensagem: "O edital é longo demais para ler aqui.",
        arquivo: { titulo: "edital.pdf", url: URL_DO_EDITAL, no_zip: null },
        exigencias: [],
        modelo: null,
        lidas_em: "2026-11-19T11:52:27.136Z",
        versao: exigencias.VERSAO,
      }),
    ],
  });

  const download = simularDownload();
  simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

  const resultado = await exigencias.ler(id);

  expect(download).toHaveBeenCalled();
  expect(resultado.situacao).toBe("lidas");
});

test("edital sem arquivo: avisa, sem baixar nem chamar a IA", async () => {
  const id = await criarEdital("sem-arquivo", []);
  const download = simularDownload();
  const pedido = simularIa({ traz_exigencias: true, exigencias: [] });

  expect(await exigencias.ler(id)).toMatchObject({
    situacao: "sem_arquivo",
    mensagem: expect.any(String),
    arquivo: null,
  });
  expect(download).not.toHaveBeenCalled();
  expect(pedido).not.toHaveBeenCalled();
});

test("IA não configurada: erro antes de baixar o arquivo", async () => {
  const id = await criarEdital("sem-ia");
  const download = simularDownload();

  await expect(exigencias.ler(id)).rejects.toBeInstanceOf(
    ia.ErroIaNaoConfigurada,
  );
  expect(download).not.toHaveBeenCalled();
});

test("edital inexistente: null", async () => {
  expect(
    await exigencias.ler("00000000-0000-4000-8000-000000000000"),
  ).toBeNull();
  expect(await exigencias.ler("nao-e-um-id")).toBeNull();
});
