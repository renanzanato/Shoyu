const arquivoPrincipal = require("../../../models/arquivo-principal.js");
const documento = require("../../../infra/documento.js");
const edital = require("../../../models/edital.js");

function arquivo(campos = {}) {
  return {
    sequencial_documento: 1,
    titulo: "anexo.pdf",
    tipo_documento_id: 2,
    tipo_documento_nome: "Edital",
    url: "https://pncp.gov.br/arquivos/1",
    data_publicacao_pncp: "2026-10-01T10:00:00.000Z",
    ...campos,
  };
}

describe("encapsulamento da classificação de arquivo principal", () => {
  test("não vaza códigos numéricos ou constantes internas de prioridade", () => {
    expect(documento).not.toHaveProperty("prioridadeDoNome");
    expect(arquivoPrincipal).not.toHaveProperty("prioridadeDoNome");
    expect(arquivoPrincipal).not.toHaveProperty("prioridadeDoTitulo");
    expect(arquivoPrincipal).not.toHaveProperty("TIPOS_DO_ARQUIVO_PRINCIPAL");
    expect(edital).not.toHaveProperty("TIPOS_DO_ARQUIVO_PRINCIPAL");
    expect(typeof edital.ehAnexoSecundario).toBe("function");
  });
});

describe("ehAnexoSecundario", () => {
  test.each([
    "Minuta do Contrato.pdf",
    "Minuta do Edital - anexo.pdf",
    "Projeto Básico.pdf",
    "planilha-de-precos.xlsx",
    "MODELO_DE_PROPOSTA.docx",
    "Prancha 01 - Arquitetura.pdf",
    "Orçamento Estimado.pdf",
    "ORÇAMENTO_2026.xlsx",
    "Memorial Descritivo.pdf",
    "pasta/Minuta_Contrato.pdf",
  ])("classifica %p como anexo secundário", (titulo) => {
    expect(arquivoPrincipal.ehAnexoSecundario(titulo)).toBe(true);
    expect(arquivoPrincipal.ehAnexoSecundario({ titulo })).toBe(true);
    expect(edital.ehAnexoSecundario({ titulo })).toBe(true);
  });

  test.each([
    "Edital PE 12-2026.pdf",
    "Termo de Referência.pdf",
    "termo-de-referencia.pdf",
    "12.tr.pdf",
    "Aviso de Contratação Direta.pdf",
    "anexo-geral.pdf",
    "minutas/Edital PE 12-2026.pdf",
    "projetos/Termo de Referência.pdf",
    "",
    null,
    undefined,
  ])("não classifica %p como anexo secundário", (titulo) => {
    expect(arquivoPrincipal.ehAnexoSecundario(titulo)).toBe(false);
    expect(arquivoPrincipal.ehAnexoSecundario({ titulo })).toBe(false);
    expect(edital.ehAnexoSecundario({ titulo })).toBe(false);
  });
});

describe("compararTitulos", () => {
  test("ordena edital < termo de referência/tr/aviso < outros < anexos secundários", () => {
    const titulos = [
      "Orçamento estimado.pdf",
      "contrato.pdf",
      "Anexo I - Termo de Referência.pdf",
      "Minuta do Edital.pdf",
      "minutas/EDITAL PE 12-2026.pdf",
      "12.tr.pdf",
      "termo-de-referencia.pdf",
      "ANEXO_TR_01.pdf",
      "Aviso de dispensa.pdf",
      "extrato.pdf",
    ];

    const ordenados = [...titulos].sort(arquivoPrincipal.compararTitulos);

    expect(ordenados[0]).toBe("minutas/EDITAL PE 12-2026.pdf");
    expect(ordenados.slice(1, 6)).toEqual([
      "Anexo I - Termo de Referência.pdf",
      "12.tr.pdf",
      "termo-de-referencia.pdf",
      "ANEXO_TR_01.pdf",
      "Aviso de dispensa.pdf",
    ]);
    expect(ordenados.slice(6, 8)).toEqual(["contrato.pdf", "extrato.pdf"]);
    expect(ordenados.slice(8)).toEqual([
      "Orçamento estimado.pdf",
      "Minuta do Edital.pdf",
    ]);
  });
});

describe("escolher", () => {
  test("lista vazia ou ausente devolve null", () => {
    expect(arquivoPrincipal.escolher([])).toBeNull();
    expect(arquivoPrincipal.escolher(null)).toBeNull();
  });

  test("desempata primeiro pelo tipo de documento: Edital (2) > Aviso (1) > TR (4) > outros", () => {
    const lista = [
      arquivo({
        sequencial_documento: 4,
        tipo_documento_id: 16,
        tipo_documento_nome: "Outros",
        titulo: "edital-completo.pdf",
        url: "https://pncp.gov.br/arq/4",
        data_publicacao_pncp: "2026-10-10T10:00:00.000Z",
      }),
      arquivo({
        sequencial_documento: 3,
        tipo_documento_id: 4,
        tipo_documento_nome: "Termo de Referência",
        titulo: "edital-tr.pdf",
        url: "https://pncp.gov.br/arq/3",
        data_publicacao_pncp: "2026-10-09T10:00:00.000Z",
      }),
      arquivo({
        sequencial_documento: 2,
        tipo_documento_id: 1,
        tipo_documento_nome: "Aviso de Contratação Direta",
        titulo: "edital-aviso.pdf",
        url: "https://pncp.gov.br/arq/2",
        data_publicacao_pncp: "2026-10-08T10:00:00.000Z",
      }),
      arquivo({
        sequencial_documento: 1,
        tipo_documento_id: 2,
        tipo_documento_nome: "Edital",
        titulo: "planilha.xlsx",
        url: "https://pncp.gov.br/arq/1",
        data_publicacao_pncp: "2026-10-01T10:00:00.000Z",
      }),
    ];
    const copiaOriginal = [...lista];

    expect(arquivoPrincipal.escolher(lista)).toEqual({
      titulo: "planilha.xlsx",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/arq/1",
    });
    expect(lista).toEqual(copiaOriginal);
  });

  test("no mesmo tipo, prioriza o título antes da data e do sequencial", () => {
    const lista = [
      arquivo({
        sequencial_documento: 4,
        titulo: "Planilha Orçamentária.pdf",
        url: "https://pncp.gov.br/arq/4",
        data_publicacao_pncp: "2026-10-05T10:00:00.000Z",
      }),
      arquivo({
        sequencial_documento: 3,
        titulo: "Minuta do Edital.pdf",
        url: "https://pncp.gov.br/arq/3",
        data_publicacao_pncp: "2026-10-04T10:00:00.000Z",
      }),
      arquivo({
        sequencial_documento: 2,
        titulo: "Termo de Referência.pdf",
        url: "https://pncp.gov.br/arq/2",
        data_publicacao_pncp: "2026-10-03T10:00:00.000Z",
      }),
      arquivo({
        sequencial_documento: 1,
        titulo: "EDITAL PE 12-2026.pdf",
        url: "https://pncp.gov.br/arq/1",
        data_publicacao_pncp: "2026-10-01T10:00:00.000Z",
      }),
    ];

    expect(arquivoPrincipal.escolher(lista)).toEqual({
      titulo: "EDITAL PE 12-2026.pdf",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/arq/1",
    });
  });

  test("mesmo tipo e mesma prioridade de título: mais recente vence, com data nula por último", () => {
    const lista = [
      arquivo({
        sequencial_documento: 3,
        titulo: "edital-sem-data.pdf",
        url: "https://pncp.gov.br/arq/3",
        data_publicacao_pncp: null,
      }),
      arquivo({
        sequencial_documento: 1,
        titulo: "edital-antigo.pdf",
        url: "https://pncp.gov.br/arq/1",
        data_publicacao_pncp: "2026-10-01T10:00:00.000Z",
      }),
      arquivo({
        sequencial_documento: 2,
        titulo: "edital-retificado.pdf",
        url: "https://pncp.gov.br/arq/2",
        data_publicacao_pncp: "2026-10-02T10:00:00.000Z",
      }),
    ];

    expect(arquivoPrincipal.escolher(lista).titulo).toBe(
      "edital-retificado.pdf",
    );
  });

  test("empate de tipo, título e data: vence o maior sequencial_documento", () => {
    const lista = [
      arquivo({
        sequencial_documento: 2,
        titulo: "edital-v1.pdf",
        url: "https://pncp.gov.br/arq/2",
        data_publicacao_pncp: "2026-10-01T10:00:00.000Z",
      }),
      arquivo({
        sequencial_documento: 5,
        titulo: "edital-v2.pdf",
        url: "https://pncp.gov.br/arq/5",
        data_publicacao_pncp: "2026-10-01T10:00:00.000Z",
      }),
      arquivo({
        sequencial_documento: 3,
        titulo: "edital-v3.pdf",
        url: "https://pncp.gov.br/arq/3",
        data_publicacao_pncp: "2026-10-01T10:00:00.000Z",
      }),
    ];

    expect(arquivoPrincipal.escolher(lista).titulo).toBe("edital-v2.pdf");
  });
});
