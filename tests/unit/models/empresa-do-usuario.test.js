const {
  ErroDocumentoInvalido,
  validarEnvio,
} = require("../../../models/empresa-do-usuario.js");
const { TAMANHO_MAXIMO_DO_PDF } = require("../../../models/prontidao.js");

function pdf(texto = "certidao", tamanho = 0) {
  const inicio = Buffer.from(`%PDF-1.4\n${texto}\n`);

  return tamanho > inicio.length
    ? Buffer.concat([inicio, Buffer.alloc(tamanho - inicio.length, 32)])
    : inicio;
}

describe("validarEnvio (regras de domínio sem status HTTP)", () => {
  test("aceita PDF válido com validade para certidão e normaliza nome com pasta", () => {
    const resultado = validarEnvio({
      tipo: "certidao_federal",
      arquivo: pdf(),
      nome: 'C:\\Users\\fulano\\CND "federal".pdf',
      validade: "2027-03-31",
    });

    expect(resultado).toEqual({
      tipo: "certidao_federal",
      arquivo: pdf(),
      nomeArquivo: "CND federal.pdf",
      validade: "2027-03-31",
    });
  });

  test("documento sem validade ignora validade informada e usa nome padrão quando vazio", () => {
    const resultado = validarEnvio({
      tipo: "balanco",
      arquivo: pdf(),
      nome: "",
      validade: "2020-01-01",
    });

    expect(resultado).toMatchObject({
      tipo: "balanco",
      nomeArquivo: "balanco.pdf",
      validade: null,
    });
  });

  test("aceita exatamente o limite de 5 MB", () => {
    const resultado = validarEnvio({
      tipo: "balanco",
      arquivo: pdf("limite", TAMANHO_MAXIMO_DO_PDF),
      nome: "balanco.pdf",
    });

    expect(resultado.arquivo.length).toBe(TAMANHO_MAXIMO_DO_PDF);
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
    (_, envio, motivo) => {
      let capturado;
      try {
        validarEnvio(envio);
      } catch (erro) {
        capturado = erro;
      }

      expect(capturado).toBeInstanceOf(ErroDocumentoInvalido);
      expect(capturado.motivo).toBe(motivo);
      expect(capturado.status).toBeUndefined();
    },
  );
});
