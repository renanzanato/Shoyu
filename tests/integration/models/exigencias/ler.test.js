const fs = require("node:fs");
const { semear } = require("../../../semear-edital.js");
const path = require("node:path");
const database = require("../../../../infra/database.js");
const documento = require("../../../../infra/documento.js");
const ia = require("../../../../infra/ia.js");
const edital = require("../../../../models/edital.js");
const exigencias = require("../../../../models/exigencias.js");
const capacidades = require("../../../capacidades.js");
const { criarPdf } = require("../../../fixtures/pdf.js");
const {
  injetarRelogioDoPncp,
  simularFetchDoPncp,
} = require("../../pncp-simulado.js");

const testeComOcr = capacidades.ocr ? test : test.skip;

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  await limpar();
}, 30000);

afterEach(async () => {
  delete process.env.SHOYU_PNCP_SOB_DEMANDA;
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

// O arquivo de onde saiu cada exigência, para o link da página.
const DO_EDITAL = { titulo: "edital-pregao-12-2026.pdf", url: URL_DO_EDITAL };

const ARQUIVO_EDITAL = {
  sequencialDocumento: 1,
  titulo: "edital-pregao-12-2026.pdf",
  tipoDocumentoId: 2,
  tipoDocumentoNome: "Edital",
  url: URL_DO_EDITAL,
};

// Salva um edital com os arquivos dados e devolve o id.
async function criarEdital(nome, arquivos = [ARQUIVO_EDITAL]) {
  const { id } = await semear(
    {
      numeroControlePNCP: PREFIXO + nome,
      objetoCompra: "Aquisição de luvas de procedimento",
      anoCompra: 2026,
      sequencialCompra: 1,
      orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
      unidadeOrgao: { ufSigla: "SP", municipioNome: "Campinas" },
    },
    { arquivos },
  );

  return id;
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
      paginas_com_ocr: [],
    },
    exigencias: [
      { ...CERTIDAO, pagina: 1, arquivo: DO_EDITAL },
      { ...BALANCO, pagina: 2, arquivo: DO_EDITAL },
    ],
    modelo: "modelo-de-teste",
    lidas_em: expect.any(String),
    versao: exigencias.VERSAO,
    tentativas: [],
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
  expect(segunda.exigencias).toEqual([
    { ...BALANCO, pagina: 2, arquivo: DO_EDITAL },
  ]);
});

test("o arquivo principal mudou: lê de novo", async () => {
  const id = await criarEdital("mudou");
  simularDownload();
  simularIa(
    { traz_exigencias: true, exigencias: [CERTIDAO] },
    { traz_exigencias: true, exigencias: [BALANCO] },
  );

  await exigencias.ler(id);
  await edital.hidratarDetalhes(PREFIXO + "mudou", {
    arquivos: [{ ...ARQUIVO_EDITAL, url: `${URL_DO_EDITAL}-retificado` }],
  });

  const segunda = await exigencias.ler(id);

  expect(segunda.arquivo.url).toBe(`${URL_DO_EDITAL}-retificado`);
  expect(segunda.exigencias).toEqual([
    {
      ...BALANCO,
      pagina: 2,
      arquivo: { ...DO_EDITAL, url: `${URL_DO_EDITAL}-retificado` },
    },
  ]);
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
  expect(resultado.exigencias).toEqual([
    { ...CERTIDAO, pagina: 1, arquivo: DO_EDITAL },
  ]);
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

// Já aconteceu de o leitor recusar todo PDF por um defeito nosso (o
// workerData embrulhado pelo Turbopack). Ler de novo não gasta a IA.
test("PDF que não abriu: avisa, mas não guarda (pode ser defeito do leitor)", async () => {
  const id = await criarEdital("corrompido");
  simularDownload(new documento.ErroDocumentoIlegivel("corrompido"));
  simularIa({ traz_exigencias: true, exigencias: [] });

  expect(await exigencias.ler(id)).toMatchObject({
    situacao: "ilegivel",
    mensagem: expect.stringMatching(/defeito/),
  });
  expect(await guardado(id)).toBeNull();
});

test("'PDF com defeito' guardado antes (do leitor quebrado): lê de novo", async () => {
  const id = await criarEdital("corrompido-guardado");

  await database.query({
    text: "UPDATE editais SET exigencias = $2 WHERE id = $1;",
    values: [
      id,
      JSON.stringify({
        situacao: "ilegivel",
        mensagem: new documento.ErroDocumentoIlegivel("corrompido").message,
        arquivo: { titulo: "edital.pdf", url: URL_DO_EDITAL, no_zip: null },
        exigencias: [],
        modelo: null,
        lidas_em: "2026-11-18T12:00:00.000Z",
        versao: exigencias.VERSAO,
      }),
    ],
  });

  const download = simularDownload();
  simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

  const resultado = await exigencias.ler(id);

  expect(download).toHaveBeenCalled();
  expect(resultado.situacao).toBe("lidas");
  expect(await guardado(id)).toEqual(resultado);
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
    { ...CERTIDAO, pagina: 2, arquivo: DO_EDITAL },
    { ...BALANCO, pagina: 3, arquivo: DO_EDITAL },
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
  expect(resultado.exigencias).toEqual([
    { ...CERTIDAO, pagina: 1, arquivo: DO_EDITAL },
  ]);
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

// Até 3 arquivos do edital, na ordem Edital, Aviso de Contratação Direta e
// Termo de Referência (models/edital.js): se um não serve (minuta, PDF
// escaneado, sem as exigências), tenta o próximo. Cada tentativa fica
// registrada com a etapa e o motivo.
describe("mais de um arquivo", () => {
  const URL_DO_TR = URL_DO_EDITAL.replace(/1$/, "2");
  const URL_DO_AVISO = URL_DO_EDITAL.replace(/1$/, "3");
  const URL_DO_ANEXO = URL_DO_EDITAL.replace(/1$/, "4");
  const TR = {
    sequencialDocumento: 2,
    titulo: "termo-de-referencia.pdf",
    tipoDocumentoId: 4,
    tipoDocumentoNome: "Termo de Referência",
    url: URL_DO_TR,
  };
  const AVISO = {
    sequencialDocumento: 3,
    titulo: "aviso.pdf",
    tipoDocumentoId: 1,
    tipoDocumentoNome: "Aviso de Contratação Direta",
    url: URL_DO_AVISO,
  };
  const ANEXO = {
    sequencialDocumento: 4,
    titulo: "anexo.pdf",
    tipoDocumentoId: 16,
    tipoDocumentoNome: "Outros Documentos",
    url: URL_DO_ANEXO,
  };

  // O que cada URL devolve: páginas de texto ou o Error.
  function simularDownloads(porUrl) {
    return jest.spyOn(documento, "baixar").mockImplementation(async (url) => {
      const conteudo = porUrl[url];

      if (conteudo instanceof Error) throw conteudo;

      return criarPdf(conteudo);
    });
  }

  const ESCANEADO = ["", ""];

  test("o Edital não traz as exigências (minuta): lê o próximo e fica com ele", async () => {
    const id = await criarEdital("minuta", [ARQUIVO_EDITAL, TR]);
    simularDownloads({ [URL_DO_EDITAL]: PAGINAS, [URL_DO_TR]: PAGINAS });
    simularIa(
      { traz_exigencias: false, exigencias: [] },
      { traz_exigencias: true, exigencias: [CERTIDAO] },
    );

    const resultado = await exigencias.ler(id);

    expect(resultado).toMatchObject({
      situacao: "lidas",
      arquivo: { url: URL_DO_TR, titulo: "termo-de-referencia.pdf" },
      exigencias: [{ ...CERTIDAO, pagina: 1 }],
      tentativas: [
        {
          titulo: "edital-pregao-12-2026.pdf",
          url: URL_DO_EDITAL,
          etapa: "ia",
          motivo: "sem_exigencias",
          mensagem: expect.any(String),
        },
      ],
    });
    expect(await guardado(id)).toEqual(resultado);
  });

  test("o Edital é escaneado: lê o próximo, sem gastar a IA com o escaneado", async () => {
    const id = await criarEdital("escaneado-e-tr", [ARQUIVO_EDITAL, TR]);
    simularDownloads({ [URL_DO_EDITAL]: ESCANEADO, [URL_DO_TR]: PAGINAS });
    const pedido = simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

    const resultado = await exigencias.ler(id);

    expect(resultado.situacao).toBe("lidas");
    expect(resultado.tentativas).toEqual([
      {
        titulo: "edital-pregao-12-2026.pdf",
        url: URL_DO_EDITAL,
        etapa: "leitura",
        motivo: "escaneado",
        mensagem: expect.stringMatching(/escaneado/),
      },
    ]);
    expect(pedido).toHaveBeenCalledTimes(1);
  });

  test("tenta no máximo 3 arquivos, na ordem Edital, Aviso e Termo de Referência", async () => {
    const id = await criarEdital("quatro", [ANEXO, TR, AVISO, ARQUIVO_EDITAL]);
    const download = simularDownloads({
      [URL_DO_EDITAL]: ESCANEADO,
      [URL_DO_AVISO]: ESCANEADO,
      [URL_DO_TR]: ESCANEADO,
      [URL_DO_ANEXO]: PAGINAS,
    });
    simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

    const resultado = await exigencias.ler(id);

    expect(download.mock.calls.map(([url]) => url)).toEqual([
      URL_DO_EDITAL,
      URL_DO_AVISO,
      URL_DO_TR,
    ]);
    expect(resultado).toMatchObject({
      situacao: "ilegivel",
      mensagem: expect.stringMatching(/escaneado/),
      arquivo: { url: URL_DO_EDITAL },
    });
    expect(resultado.tentativas.map((t) => t.motivo)).toEqual([
      "escaneado",
      "escaneado",
      "escaneado",
    ]);
    expect(await guardado(id)).toEqual(resultado);
  }, 30000);

  test("um sem exigências e os outros ilegíveis: sem exigências, com as tentativas", async () => {
    const id = await criarEdital("misto", [ARQUIVO_EDITAL, TR]);
    simularDownloads({ [URL_DO_EDITAL]: PAGINAS, [URL_DO_TR]: ESCANEADO });
    simularIa({ traz_exigencias: false, exigencias: [] });

    const resultado = await exigencias.ler(id);

    expect(resultado.situacao).toBe("sem_exigencias");
    expect(resultado.tentativas.map((t) => t.motivo)).toEqual([
      "sem_exigencias",
      "escaneado",
    ]);
  });

  test("falha temporária em algum arquivo, nenhum lido: não guarda, para tentar de novo", async () => {
    const id = await criarEdital("temporaria", [ARQUIVO_EDITAL, TR]);
    simularDownloads({
      [URL_DO_EDITAL]: new documento.ErroDocumentoIlegivel("tempo_esgotado"),
      [URL_DO_TR]: ESCANEADO,
    });
    simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

    const resultado = await exigencias.ler(id);

    expect(resultado.situacao).toBe("ilegivel");
    expect(resultado.tentativas[0]).toMatchObject({
      etapa: "leitura",
      motivo: "tempo_esgotado",
    });
    expect(await guardado(id)).toBeNull();
  });

  test("guardado de antes, de um arquivo só e sem exigências: com outros arquivos, lê de novo", async () => {
    const id = await criarEdital("guardado-antigo", [ARQUIVO_EDITAL, TR]);
    await database.query({
      text: "UPDATE editais SET exigencias = $2 WHERE id = $1;",
      values: [
        id,
        JSON.stringify({
          situacao: "sem_exigencias",
          mensagem: "O documento não traz a lista.",
          arquivo: { titulo: "edital", url: URL_DO_EDITAL, no_zip: null },
          exigencias: [],
          modelo: "modelo-de-teste",
          lidas_em: "2026-11-01T10:00:00.000Z",
          versao: exigencias.VERSAO,
        }),
      ],
    });
    simularDownloads({ [URL_DO_EDITAL]: PAGINAS, [URL_DO_TR]: PAGINAS });
    simularIa(
      { traz_exigencias: false, exigencias: [] },
      { traz_exigencias: true, exigencias: [CERTIDAO] },
    );

    expect((await exigencias.ler(id)).situacao).toBe("lidas");
  });

  test("já tentou os mesmos arquivos: devolve o guardado, sem baixar de novo", async () => {
    const id = await criarEdital("ja-tentou", [ARQUIVO_EDITAL, TR]);
    simularDownloads({ [URL_DO_EDITAL]: ESCANEADO, [URL_DO_TR]: ESCANEADO });
    simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });
    await exigencias.ler(id);
    jest.restoreAllMocks();
    const download = simularDownloads({});
    simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

    expect((await exigencias.ler(id)).situacao).toBe("ilegivel");
    expect(download).not.toHaveBeenCalled();
  });

  // Caso real (Credenciamento 23/2026, 3b8cf95f): o Edital traz parte das
  // exigências e o TR, em outro arquivo, traz 23 das 31. A leitura parava no
  // Edital e o card contava como completa uma lista sem o que só o TR pede.
  test("o Edital e o TR trazem exigências diferentes: junta as dos dois, cada uma com o seu arquivo", async () => {
    const SO_O_EDITAL = [PAGINAS[0]];
    const SO_O_TR = [
      "TERMO DE REFERÊNCIA\n1. DO OBJETO\n1.1. Aquisição de luvas de procedimento para as unidades de saúde do município.\n" +
        "1.2. As luvas devem ser entregues em caixas com cem unidades, nos tamanhos pequeno, médio e grande.\n" +
        "10. DA QUALIFICAÇÃO ECONÔMICO-FINANCEIRA",
      "10.1. Balanço patrimonial do último exercício social, já exigível e apresentado na forma da lei, " +
        "vedada a sua substituição por balancetes ou balanços provisórios.",
    ];
    const id = await criarEdital("edital-e-tr", [ARQUIVO_EDITAL, TR]);
    const download = simularDownloads({
      [URL_DO_EDITAL]: SO_O_EDITAL,
      [URL_DO_TR]: SO_O_TR,
    });
    jest.spyOn(ia, "configurada").mockReturnValue(true);
    jest.spyOn(ia, "gerarJson").mockImplementation(async ({ entrada }) => ({
      dados: {
        traz_exigencias: true,
        exigencias: /TERMO DE REFERÊNCIA/.test(entrada.paginas[0].texto)
          ? [BALANCO]
          : [CERTIDAO],
      },
      modelo: "modelo-de-teste",
    }));

    const resultado = await exigencias.ler(id);

    expect(download.mock.calls.map(([url]) => url)).toEqual([
      URL_DO_EDITAL,
      URL_DO_TR,
    ]);
    expect(resultado).toMatchObject({
      situacao: "lidas",
      arquivo: { url: URL_DO_EDITAL },
      exigencias: [
        {
          ...CERTIDAO,
          pagina: 1,
          arquivo: { titulo: "edital-pregao-12-2026.pdf", url: URL_DO_EDITAL },
        },
        {
          ...BALANCO,
          pagina: 2,
          arquivo: { titulo: "termo-de-referencia.pdf", url: URL_DO_TR },
        },
      ],
      tentativas: [],
    });
    expect(await guardado(id)).toEqual(resultado);
  });

  test("o Edital foi lido, mas o TR falhou por motivo temporário: devolve sem guardar, para ler o TR depois", async () => {
    const id = await criarEdital("tr-temporario", [ARQUIVO_EDITAL, TR]);
    simularDownloads({
      [URL_DO_EDITAL]: PAGINAS,
      [URL_DO_TR]: new documento.ErroDocumentoIlegivel("tempo_esgotado"),
    });
    simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

    const resultado = await exigencias.ler(id);

    expect(resultado.situacao).toBe("lidas");
    expect(resultado.tentativas).toMatchObject([
      { url: URL_DO_TR, motivo: "tempo_esgotado" },
    ]);
    expect(await guardado(id)).toBeNull();
  });

  test("lido pela versão 2, que parava no primeiro arquivo com exigências: lê de novo", async () => {
    const id = await criarEdital("versao-2", [ARQUIVO_EDITAL, TR]);
    await database.query({
      text: "UPDATE editais SET exigencias = $2 WHERE id = $1;",
      values: [
        id,
        JSON.stringify({
          situacao: "lidas",
          mensagem: null,
          arquivo: { ...DO_EDITAL, no_zip: null, paginas_com_ocr: [] },
          exigencias: [{ ...CERTIDAO, pagina: 1 }],
          modelo: "modelo-de-teste",
          lidas_em: "2026-11-19T10:00:00.000Z",
          versao: 2,
          tentativas: [],
        }),
      ],
    });
    const download = simularDownloads({
      [URL_DO_EDITAL]: PAGINAS,
      [URL_DO_TR]: PAGINAS,
    });
    simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

    await exigencias.ler(id);

    expect(download.mock.calls.map(([url]) => url)).toEqual([
      URL_DO_EDITAL,
      URL_DO_TR,
    ]);
  });

  // Caso real (Chamamento 001/2026, Colinas do Tocantins): o órgão publicou
  // edital, TR e as minutas, todos como Aviso de Contratação Direta e no
  // mesmo dia. Pela ordem "o mais recente", a leitura pegava as minutas e
  // guardava como exigências as obrigações do contrato de uma delas.
  test("arquivos do mesmo tipo: lê o edital e o TR antes das minutas, mesmo mais novas", async () => {
    const mesmoTipo = (sequencialDocumento, titulo) => ({
      sequencialDocumento,
      titulo,
      tipoDocumentoId: 1,
      tipoDocumentoNome: "Aviso de Contratação Direta",
      url: URL_DO_EDITAL.replace(/1$/, String(sequencialDocumento)),
      dataPublicacaoPncp: "2026-03-10T10:00:00",
    });
    const arquivos = [
      mesmoTipo(1, "EDITAL DE CHAMAMENTO PÚBLICO Nº001-2026"),
      mesmoTipo(2, "ANEXO I - TERMO DE REFERENCIA"),
      mesmoTipo(5, "MINUTA DO CONTRATO - ANEXO X - FMASCO"),
      mesmoTipo(6, "MINUTA DO CONTRATO - ANEXO XI - FME"),
      mesmoTipo(7, "MINUTA DO CONTRATO - ANEXO XII- FMSCO"),
    ];
    const MINUTA = [
      "CLÁUSULA SÉTIMA - DAS OBRIGAÇÕES DA CONTRATADA\n" +
        "7.1. Manter durante toda a execução do contrato todas as condições de habilitação e qualificação exigidas.",
    ];
    const id = await criarEdital("mesmo-tipo", arquivos);
    const download = simularDownloads(
      Object.fromEntries(
        arquivos.map((a) => [
          a.url,
          /MINUTA/.test(a.titulo) ? MINUTA : PAGINAS,
        ]),
      ),
    );
    // A IA acha "exigência" na minuta também, como aconteceu de verdade.
    jest.spyOn(ia, "configurada").mockReturnValue(true);
    jest.spyOn(ia, "gerarJson").mockImplementation(async ({ entrada }) => ({
      dados: /CONTRATADA/.test(entrada.paginas[0].texto)
        ? {
            traz_exigencias: true,
            exigencias: [
              {
                categoria: "juridica",
                documento: "outro",
                descricao: "Manter as condições de habilitação.",
                trecho:
                  "Manter durante toda a execução do contrato todas as condições de habilitação",
              },
            ],
          }
        : { traz_exigencias: true, exigencias: [CERTIDAO] },
      modelo: "modelo-de-teste",
    }));

    const resultado = await exigencias.ler(id);

    expect(download.mock.calls[0][0]).toBe(arquivos[0].url);
    expect(resultado).toMatchObject({
      situacao: "lidas",
      arquivo: { titulo: "EDITAL DE CHAMAMENTO PÚBLICO Nº001-2026" },
      exigencias: [{ ...CERTIDAO, pagina: 1 }],
    });
  });
});

// PDF escaneado de verdade (só imagem): o OCR em português lê o texto
// (infra/ocr.js), e o checklist diz quais páginas vieram do OCR.
testeComOcr(
  "PDF escaneado: lê pelo OCR e guarda quais páginas vieram dele",
  async () => {
    const id = await criarEdital("ocr");
    jest
      .spyOn(documento, "baixar")
      .mockResolvedValue(
        new Uint8Array(
          fs.readFileSync(
            path.join(__dirname, "../../../fixtures/ocr/escaneado.pdf"),
          ),
        ),
      );
    simularIa({
      traz_exigencias: true,
      exigencias: [
        {
          ...CERTIDAO,
          trecho: "Certidão Negativa de Débitos relativos aos Tributos",
        },
        BALANCO,
      ],
    });

    const resultado = await exigencias.ler(id);

    expect(resultado).toMatchObject({
      situacao: "lidas",
      arquivo: { paginas_com_ocr: [1, 2] },
      exigencias: [
        { documento: "certidao_federal", pagina: 1 },
        { documento: "balanco", pagina: 2 },
      ],
    });
  },
  60000,
);

test("edital com arquivos adiados: hidrata os arquivos sob demanda antes de ler exigências", async () => {
  const { id } = await semear(
    {
      numeroControlePNCP: PREFIXO + "arquivos-adiados",
      objetoCompra: "Aquisição de luvas de procedimento",
      anoCompra: 2026,
      sequencialCompra: 1,
      orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
      unidadeOrgao: { ufSigla: "SP", municipioNome: "Campinas" },
    },
    {
      itens: [{ numeroItem: 1, descricao: "Luva nitrílica" }],
      arquivosColetados: false,
    },
  );

  process.env.SHOYU_PNCP_SOB_DEMANDA = "1";
  injetarRelogioDoPncp();
  const simulado = simularFetchDoPncp({
    arquivos: [ARQUIVO_EDITAL],
  });
  simularDownload();
  simularIa({ traz_exigencias: true, exigencias: [CERTIDAO] });

  const lido = await exigencias.ler(id);

  expect(simulado.porRota.arquivos).toHaveLength(1);
  expect(lido).toMatchObject({
    situacao: "lidas",
    arquivo: { url: URL_DO_EDITAL },
  });
});
