const fs = require("node:fs");
const path = require("node:path");
const faseNaOrigem = require("../../../models/fase-na-origem.js");

// Páginas reais das plataformas de origem, baixadas em 20/11/2026 (sem os
// scripts, estilos e ícones). O PNCP dizia "Divulgada" para quase todas.
function pagina(nome) {
  return fs.readFileSync(
    path.join(__dirname, "../../fixtures/origem", `${nome}.html`),
    "utf8",
  );
}

const PCP =
  "https://www.portaldecompraspublicas.com.br/processos/MG/Consorcio-1158/CPMP-2-2026-2026-505959";
const PCP_SEM_WWW =
  "https://portaldecompraspublicas.com.br/processos/MG/Municipio-1924/RPE-20-2024-2024-31";
const BLL =
  "https://bllcompras.com/Process/ProcessView?param1=[gkz]pNSoacj6DdehOd";
const BNC = "https://bnccompras.com/Process/ProcessView?param1=[gkz]BwCJQ7WB";

describe("plataforma", () => {
  test.each([
    [PCP, "portal_de_compras_publicas", "Portal de Compras Públicas"],
    [PCP_SEM_WWW, "portal_de_compras_publicas", "Portal de Compras Públicas"],
    [BLL, "bll", "BLL Compras"],
    [BNC, "bnc", "BNC Compras"],
  ])("%s", (link, id, nome) => {
    expect(faseNaOrigem.plataforma(link)).toEqual({ id, nome });
  });

  test.each([
    [
      "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras",
    ],
    ["https://licitanet.com.br/sessao/195943"],
    ["portaldecompraspublicas.com.br/processos/1"],
    ["https://portaldecompraspublicas.com.br.golpe.com/processos/1"],
    [""],
    [null],
  ])("não lida: %s", (link) => {
    expect(faseNaOrigem.plataforma(link)).toBeNull();
  });
});

describe("Portal de Compras Públicas", () => {
  test("recebendo propostas: aberta, com o limite para propostas", () => {
    expect(faseNaOrigem.ler(PCP, pagina("pcp-recebendo-propostas"))).toEqual({
      fase: "aberta",
      texto: "Recebendo propostas",
      // 23/11/2026 às 11:59 em Brasília.
      encerramento: new Date("2026-11-23T14:59:00Z"),
    });
  });

  test("aguardando o início do recebimento: aberta", () => {
    const lida = faseNaOrigem.ler(PCP, pagina("pcp-aguardando-recebimento"));

    expect(lida.fase).toBe("aberta");
    expect(lida.texto).toBe("Aguardando início de recebimento de propostas");
    expect(lida.encerramento).toEqual(new Date("2026-12-07T15:00:00Z"));
  });

  test("pré-qualificação iniciada: aberta", () => {
    const lida = faseNaOrigem.ler(
      PCP_SEM_WWW,
      pagina("pcp-pre-qualificacao-iniciada"),
    );

    expect(lida.fase).toBe("aberta");
    expect(lida.texto).toBe("Pré Qualificação Iniciada");
  });

  test.each([
    ["pcp-cancelado", "Cancelado"],
    ["pcp-processo-finalizado", "Processo Finalizado"],
    ["pcp-sessao-publica-iniciada", "Sessão pública iniciada"],
  ])("%s: encerrada, com o texto da plataforma", (nome, texto) => {
    const lida = faseNaOrigem.ler(PCP, pagina(nome));

    expect(lida.fase).toBe("encerrada");
    expect(lida.texto).toBe(texto);
  });

  test("credenciamento com a sessão pública iniciada: aberta até o fim do credenciamento", () => {
    // No credenciamento, a sessão iniciada é o período de credenciar
    // (real, Jacareí, 20/11/2026).
    expect(
      faseNaOrigem.ler(
        PCP_SEM_WWW,
        pagina("pcp-credenciamento-sessao-iniciada"),
      ),
    ).toEqual({
      fase: "aberta",
      texto: "Sessão pública iniciada",
      encerramento: new Date("2026-11-24T23:00:00Z"),
    });
  });

  test("aguardando o início da sessão pública: o prazo das propostas acabou", () => {
    const html = pagina("pcp-recebendo-propostas").replace(
      "Recebendo propostas",
      "Aguardando Início da Sessão Pública",
    );

    expect(faseNaOrigem.ler(PCP, html).fase).toBe("encerrada");
  });

  test("processo finalizado: o limite de 2024 que a página mostra", () => {
    expect(
      faseNaOrigem.ler(PCP, pagina("pcp-processo-finalizado")).encerramento,
    ).toEqual(new Date("2024-07-15T14:50:00Z"));
  });
});

describe("BLL e BNC", () => {
  test("recepção de propostas: aberta, com o fim do recebimento", () => {
    expect(faseNaOrigem.ler(BLL, pagina("bll-recepcao-de-propostas"))).toEqual({
      fase: "aberta",
      texto: "RECEPÇÃO DE PROPOSTAS",
      encerramento: new Date("2026-11-23T15:00:00Z"),
    });
  });

  test("em finalização: encerrada", () => {
    const html = pagina("bll-homologado").replace(
      /value="HOMOLOGADO"/,
      'value="EM FINALIZA&#199;&#195;O"',
    );

    expect(faseNaOrigem.ler(BLL, html)).toMatchObject({
      fase: "encerrada",
      texto: "EM FINALIZAÇÃO",
    });
  });

  test("suspenso: suspensa", () => {
    const lida = faseNaOrigem.ler(BLL, pagina("bll-suspenso"));

    expect(lida.fase).toBe("suspensa");
    expect(lida.texto).toBe("SUSPENSO");
  });

  test.each([
    ["bll-homologado", "HOMOLOGADO"],
    ["bll-habilitacao", "HABILITAÇÃO"],
  ])("%s: encerrada", (nome, texto) => {
    const lida = faseNaOrigem.ler(BNC, pagina(nome));

    expect(lida.fase).toBe("encerrada");
    expect(lida.texto).toBe(texto);
  });
});

describe("o que não dá para ler não decide nada", () => {
  test("página sem a fase (mudou de formato, erro, captcha): desconhecida", () => {
    expect(faseNaOrigem.ler(PCP, "<html><body>Erro 500</body></html>")).toEqual(
      { fase: "desconhecida", texto: null, encerramento: null },
    );
    expect(
      faseNaOrigem.ler(BLL, "<html><body>Just a moment...</body></html>"),
    ).toEqual({ fase: "desconhecida", texto: null, encerramento: null });
  });

  test("fase que o Shoyu ainda não conhece: desconhecida, mas guarda o texto", () => {
    const html = pagina("pcp-recebendo-propostas").replace(
      "Recebendo propostas",
      "Fase nova da plataforma",
    );

    expect(faseNaOrigem.ler(PCP, html)).toMatchObject({
      fase: "desconhecida",
      texto: "Fase nova da plataforma",
    });
  });

  test("link de plataforma não lida: desconhecida", () => {
    expect(faseNaOrigem.ler("https://licitanet.com.br/sessao/1", "x")).toEqual({
      fase: "desconhecida",
      texto: null,
      encerramento: null,
    });
  });
});
