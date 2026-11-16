const edital = require("../../../models/edital.js");

// Item real devolvido por /contratacoes/proposta do PNCP.
const itemPncp = {
  emendaParlamentar: null,
  numeroCompra: "8",
  processo: "152/2024",
  objetoCompra:
    "CREDENCIAMENTO de empresas para prestação de serviços de atendimentos em fonoaudiologia.",
  informacaoComplementar: "",
  dataAberturaProposta: "2024-08-12T07:05:00",
  dataEncerramentoProposta: "2026-11-24T16:00:00",
  dataPublicacaoPncp: "2024-08-12T13:28:16",
  dataAtualizacaoGlobal: "2026-09-30T10:39:54",
  unidadeOrgao: {
    ufNome: "São Paulo",
    ufSigla: "SP",
    municipioNome: "Itaberá",
    codigoUnidade: "1",
    nomeUnidade: "PREFEITURA MUNICIPAL DE ITABERÁ",
    codigoIbge: "3521705",
  },
  orgaoSubRogado: null,
  unidadeSubRogada: null,
  amparoLegal: {
    nome: "Lei 14.133/2021, Art. 1º, § 2º",
    descricao: "As contratações realizadas no exterior.",
    codigo: 80,
  },
  linkSistemaOrigem: "https://www.itabera.sp.gov.br/portal/editais/0/1/2330",
  linkProcessoEletronico: null,
  justificativaPresencial: null,
  anoCompra: 2024,
  srp: false,
  sequencialCompra: 128,
  valorTotalHomologado: null,
  orgaoEntidade: {
    cnpj: "46634374000160",
    esferaId: "M",
    razaoSocial: "MUNICIPIO DE ITABERA",
    poderId: "N",
  },
  dataInclusao: "2024-08-12T13:28:16",
  dataAtualizacao: "2026-09-30T10:39:48",
  numeroControlePNCP: "46634374000160-1-000128/2024",
  valorTotalEstimado: 190644,
  modalidadeId: 12,
  modalidadeNome: "Credenciamento",
  modoDisputaId: 1,
  modoDisputaNome: "Aberto",
  tipoInstrumentoConvocatorioCodigo: 1,
  tipoInstrumentoConvocatorioNome: "Edital",
  fontesOrcamentarias: [],
  situacaoCompraId: 1,
  situacaoCompraNome: "Divulgada no PNCP",
  usuarioNome: "Instar Tecnologia em Informática",
};

test("converter gera todos os campos do PNCP em um objeto plano", () => {
  expect(edital.converter(itemPncp)).toEqual({
    numeroControlePNCP: "46634374000160-1-000128/2024",
    numeroCompra: "8",
    anoCompra: 2024,
    sequencialCompra: 128,
    processo: "152/2024",
    objetoCompra:
      "CREDENCIAMENTO de empresas para prestação de serviços de atendimentos em fonoaudiologia.",
    informacaoComplementar: "",
    srp: false,
    valorTotalEstimado: 190644,
    valorTotalHomologado: null,
    modalidadeId: 12,
    modalidadeNome: "Credenciamento",
    modoDisputaId: 1,
    modoDisputaNome: "Aberto",
    tipoInstrumentoConvocatorioCodigo: 1,
    tipoInstrumentoConvocatorioNome: "Edital",
    situacaoCompraId: 1,
    situacaoCompraNome: "Divulgada no PNCP",
    dataAberturaProposta: "2024-08-12T07:05:00-03:00",
    dataEncerramentoProposta: "2026-11-24T16:00:00-03:00",
    dataPublicacaoPncp: "2024-08-12T13:28:16-03:00",
    dataInclusao: "2024-08-12T13:28:16-03:00",
    dataAtualizacao: "2026-09-30T10:39:48-03:00",
    dataAtualizacaoGlobal: "2026-09-30T10:39:54-03:00",
    linkSistemaOrigem: "https://www.itabera.sp.gov.br/portal/editais/0/1/2330",
    linkProcessoEletronico: null,
    justificativaPresencial: null,
    emendaParlamentar: null,
    usuarioNome: "Instar Tecnologia em Informática",
    orgaoCnpj: "46634374000160",
    orgaoRazaoSocial: "MUNICIPIO DE ITABERA",
    orgaoPoderId: "N",
    orgaoEsferaId: "M",
    unidadeCodigo: "1",
    unidadeNome: "PREFEITURA MUNICIPAL DE ITABERÁ",
    unidadeUfSigla: "SP",
    unidadeUfNome: "São Paulo",
    unidadeMunicipioNome: "Itaberá",
    unidadeCodigoIbge: "3521705",
    orgaoSubRogadoCnpj: null,
    orgaoSubRogadoRazaoSocial: null,
    orgaoSubRogadoPoderId: null,
    orgaoSubRogadoEsferaId: null,
    unidadeSubRogadaCodigo: null,
    unidadeSubRogadaNome: null,
    unidadeSubRogadaUfSigla: null,
    unidadeSubRogadaUfNome: null,
    unidadeSubRogadaMunicipioNome: null,
    unidadeSubRogadaCodigoIbge: null,
    amparoLegalCodigo: 80,
    amparoLegalNome: "Lei 14.133/2021, Art. 1º, § 2º",
    amparoLegalDescricao: "As contratações realizadas no exterior.",
    fontesOrcamentarias: [],
  });
});

test("converter achata órgão e unidade sub-rogados quando existem", () => {
  const resultado = edital.converter({
    ...itemPncp,
    orgaoSubRogado: {
      cnpj: "00394460000141",
      razaoSocial: "MINISTERIO DA FAZENDA",
      poderId: "E",
      esferaId: "F",
    },
    unidadeSubRogada: {
      ufNome: "Distrito Federal",
      ufSigla: "DF",
      municipioNome: "Brasília",
      codigoUnidade: "170001",
      nomeUnidade: "UNIDADE CENTRAL",
      codigoIbge: "5300108",
    },
  });

  expect(resultado).toMatchObject({
    orgaoSubRogadoCnpj: "00394460000141",
    orgaoSubRogadoRazaoSocial: "MINISTERIO DA FAZENDA",
    orgaoSubRogadoPoderId: "E",
    orgaoSubRogadoEsferaId: "F",
    unidadeSubRogadaCodigo: "170001",
    unidadeSubRogadaNome: "UNIDADE CENTRAL",
    unidadeSubRogadaUfSigla: "DF",
    unidadeSubRogadaUfNome: "Distrito Federal",
    unidadeSubRogadaMunicipioNome: "Brasília",
    unidadeSubRogadaCodigoIbge: "5300108",
  });
});

test("converter devolve as mesmas chaves mesmo com item vazio", () => {
  const completo = edital.converter(itemPncp);
  const vazio = edital.converter({});

  expect(Object.keys(vazio)).toEqual(Object.keys(completo));
  expect(vazio.numeroControlePNCP).toBeNull();
  expect(vazio.orgaoCnpj).toBeNull();
  expect(vazio.fontesOrcamentarias).toEqual([]);
});

test("valor 0 vira null", () => {
  const resultado = edital.converter({
    ...itemPncp,
    valorTotalEstimado: 0,
    valorTotalHomologado: 0,
  });

  expect(resultado.valorTotalEstimado).toBeNull();
  expect(resultado.valorTotalHomologado).toBeNull();
});

test("link vazio ou só com espaços vira null", () => {
  const resultado = edital.converter({
    ...itemPncp,
    linkSistemaOrigem: "",
    linkProcessoEletronico: " ",
  });

  expect(resultado.linkSistemaOrigem).toBeNull();
  expect(resultado.linkProcessoEletronico).toBeNull();
});

test("datas saem com o fuso de Brasília", () => {
  const resultado = edital.converter(itemPncp);

  expect(resultado.dataEncerramentoProposta).toBe("2026-11-24T16:00:00-03:00");
  // 16h em Brasília são 19h em UTC.
  expect(new Date(resultado.dataEncerramentoProposta).toISOString()).toBe(
    "2026-11-24T19:00:00.000Z",
  );
});

test("data ausente continua null", () => {
  const resultado = edital.converter({
    ...itemPncp,
    dataEncerramentoProposta: null,
  });

  expect(resultado.dataEncerramentoProposta).toBeNull();
});

// O prazo do itemPncp é 24/11/2026 às 16h de Brasília (19h em UTC).
const editalConvertido = edital.converter(itemPncp);

const editalSemPrazo = edital.converter({
  ...itemPncp,
  dataEncerramentoProposta: null,
});

describe("situacaoDoPrazo", () => {
  test("prazo de amanhã em diante: aberto", () => {
    const agora = new Date("2026-11-23T10:00:00-03:00");

    expect(edital.situacaoDoPrazo(editalConvertido, agora)).toBe("aberto");
  });

  test("prazo ainda hoje: fecha_hoje", () => {
    const agora = new Date("2026-11-24T08:00:00-03:00");

    expect(edital.situacaoDoPrazo(editalConvertido, agora)).toBe("fecha_hoje");
  });

  test("instante exato do prazo: fecha_hoje", () => {
    const agora = new Date("2026-11-24T16:00:00-03:00");

    expect(edital.situacaoDoPrazo(editalConvertido, agora)).toBe("fecha_hoje");
  });

  test("prazo passado: encerrado", () => {
    const agora = new Date("2026-11-24T16:00:01-03:00");

    expect(edital.situacaoDoPrazo(editalConvertido, agora)).toBe("encerrado");
  });

  test("sem prazo: sem_prazo", () => {
    expect(edital.situacaoDoPrazo(editalSemPrazo)).toBe("sem_prazo");
  });

  test("o dia de hoje é o de Brasília, não o de UTC", () => {
    // 23/11 às 22h em Brasília já é 24/11 em UTC, mas o prazo é só amanhã.
    const agora = new Date("2026-11-23T22:00:00-03:00");

    expect(edital.situacaoDoPrazo(editalConvertido, agora)).toBe("aberto");
  });
});

describe("estaAberto", () => {
  test("prazo futuro: está aberto", () => {
    const agora = new Date("2026-11-23T10:00:00-03:00");

    expect(edital.estaAberto(editalConvertido, agora)).toBe(true);
  });

  test("instante exato do prazo: ainda está aberto", () => {
    const agora = new Date("2026-11-24T16:00:00-03:00");

    expect(edital.estaAberto(editalConvertido, agora)).toBe(true);
  });

  test("prazo passado: não está aberto", () => {
    const agora = new Date("2026-11-24T16:00:01-03:00");

    expect(edital.estaAberto(editalConvertido, agora)).toBe(false);
  });

  test("compara no horário de Brasília, não em UTC", () => {
    // 17h em UTC são 14h em Brasília: ainda faltam 2 horas para o prazo.
    // Se o prazo fosse lido como UTC, o edital já estaria fechado.
    const agora = new Date("2026-11-24T17:00:00Z");

    expect(edital.estaAberto(editalConvertido, agora)).toBe(true);
  });

  test("sem prazo: continua aberto", () => {
    expect(edital.estaAberto(editalSemPrazo)).toBe(true);
  });

  test("sem informar agora, usa o relógio atual", () => {
    jest.useFakeTimers({ now: new Date("2026-11-25T00:00:00-03:00") });

    expect(edital.estaAberto(editalConvertido)).toBe(false);

    jest.useRealTimers();
  });
});
