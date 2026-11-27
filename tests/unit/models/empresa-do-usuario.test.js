const {
  ErroDocumentoInvalido,
  enviarDocumento,
} = require("../../../models/empresa-do-usuario.js");
const { TAMANHO_MAXIMO_DO_PDF } = require("../../../models/prontidao.js");

function pdf(texto = "certidao", tamanho = 0) {
  const inicio = Buffer.from(`%PDF-1.4\n${texto}\n`);

  return tamanho > inicio.length
    ? Buffer.concat([inicio, Buffer.alloc(tamanho - inicio.length, 32)])
    : inicio;
}

describe("enviarDocumento (regras de domínio sem status HTTP)", () => {
  test("aceita exatamente o limite de 5 MB: a recusa não é do arquivo", async () => {
    const erro = await enviarDocumento("usuario-inexistente", {
      tipo: "balanco",
      arquivo: pdf("limite", TAMANHO_MAXIMO_DO_PDF),
      nome: "balanco.pdf",
    }).catch((capturado) => capturado);

    expect(erro).not.toBeInstanceOf(ErroDocumentoInvalido);
  });

  test.each([
    [
      "tipo desconhecido",
      { tipo: "passaporte", arquivo: pdf(), nome: "x.pdf" },
      "tipo_desconhecido",
    ],
    [
      "documento que não é guardado na empresa",
      { tipo: "garantia", arquivo: pdf(), nome: "x.pdf" },
      "tipo_desconhecido",
    ],
    [
      "arquivo vazio",
      { tipo: "balanco", arquivo: Buffer.alloc(0), nome: "x.pdf" },
      "arquivo_vazio",
    ],
    [
      "arquivo acima de 5 MB",
      {
        tipo: "balanco",
        arquivo: pdf("grande", TAMANHO_MAXIMO_DO_PDF + 1),
        nome: "x.pdf",
      },
      "arquivo_grande_demais",
    ],
    [
      "não é PDF",
      {
        tipo: "balanco",
        arquivo: Buffer.from("PK\u0003\u0004 planilha"),
        nome: "x.pdf",
      },
      "nao_eh_pdf",
    ],
    [
      "certidão sem validade",
      { tipo: "certidao_federal", arquivo: pdf(), nome: "cnd.pdf" },
      "validade_invalida",
    ],
    [
      "certidão com validade inexistente",
      {
        tipo: "certidao_federal",
        arquivo: pdf(),
        nome: "cnd.pdf",
        validade: "2027-02-30",
      },
      "validade_invalida",
    ],
  ])(
    "recusa %s com motivo de domínio (sem status HTTP)",
    async (_, envio, motivo) => {
      const capturado = await enviarDocumento(
        "usuario-inexistente",
        envio,
      ).catch((erro) => erro);

      expect(capturado).toBeInstanceOf(ErroDocumentoInvalido);
      expect(capturado.motivo).toBe(motivo);
      expect(capturado.status).toBeUndefined();
    },
  );
});
