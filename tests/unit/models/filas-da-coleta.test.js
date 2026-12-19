const fs = require("fs");
const path = require("path");
const filas = require("models/filas-da-coleta");
describe("filas da coleta", () => {
  test("classifica frescor e fundo", () => {
    expect(
      filas.resumirFilas([
        {
          modo: "incremental",
          iniciada_em: "2026-12-19T11:00:00Z",
          finalizada_em: "2026-12-19T11:10:00Z",
          erros: 0,
        },
      ]).frescor.estado,
    ).toBe("ok");

    expect(
      filas.resumirFilas([
        {
          modo: "completa",
          iniciada_em: "2026-12-19T11:00:00Z",
          finalizada_em: "2026-12-19T11:10:00Z",
          erros: 0,
        },
      ]).fundo.estado,
    ).toBe("ok");
  });
  test("falha do fundo nao mistura com frescor", () => {
    const resumo = filas.resumirFilas(
      [
        {
          modo: "incremental",
          iniciada_em: "2026-12-19T11:30:00Z",
          finalizada_em: "2026-12-19T11:40:00Z",
          erros: 0,
          total_registros: 10,
          total_paginas: 2,
          itens: 3,
          chamadas: 4,
        },
        {
          modo: "completa",
          iniciada_em: "2026-12-19T08:00:00Z",
          finalizada_em: "2026-12-19T09:00:00Z",
          erros: 2,
        },
      ],
      new Date("2026-12-19T12:00:00Z"),
    );
    expect(resumo.frescor.estado).toBe("ok");
    expect(resumo.frescor.atraso_minutos).toBe(20);
    expect(resumo.frescor.evidencia).toEqual({
      modo: "incremental",
      registros: 10,
      paginas: 2,
      itens: 3,
      chamadas: 4,
    });
    expect(resumo.fundo.estado).toBe("falhou");
    expect(resumo.fundo.erros_ultima_execucao).toBe(2);
    expect(resumo.fundo.ultima_coleta_integra_em).toBeNull();
  });
  test("workflow tem grupo por fila", () => {
    const yaml = fs.readFileSync(
      path.join(process.cwd(), ".github/workflows/coleta.yaml"),
      "utf8",
    );
    expect(yaml).toContain("coleta-frescor");
    expect(yaml).toContain("coleta-fundo");
  });
});

test("evidencia lista execucoes recentes com falha registrada", () => {
  const { resumirFilas } = require("../../../models/filas-da-coleta");
  const r = resumirFilas(
    [
      {
        modo: "incremental",
        iniciada_em: "2026-12-19T10:00:00Z",
        finalizada_em: "2026-12-19T10:05:00Z",
        interrompida: false,
        erros: 2,
        total_registros: 10,
        total_paginas: 1,
        itens: 3,
        chamadas: 4,
      },
      {
        modo: "incremental",
        iniciada_em: "2026-12-19T09:00:00Z",
        finalizada_em: "2026-12-19T09:04:00Z",
        interrompida: false,
        erros: 0,
        total_registros: 20,
        total_paginas: 2,
        itens: 5,
        chamadas: 6,
      },
    ],
    new Date("2026-12-19T11:00:00Z"),
  );
  expect(r.frescor.execucoes).toHaveLength(2);
  expect(r.frescor.execucoes[0]).toMatchObject({
    modo: "incremental",
    estado: "falhou",
    erros: 2,
    registros: 10,
    chamadas: 4,
  });
  expect(r.frescor.execucoes[1].estado).toBe("integra");
});
