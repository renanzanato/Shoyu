const ia = require("../infra/ia.js");
const { MAXIMO_DA_RESPOSTA } = require("./textos-da-sessao-publica.js");

// O rascunho da resposta à mensagem do pregoeiro para a empresa (issue #85).
// A pessoa edita e aprova: só o texto dela sai (models/sessao-publica.js).
// Vai para a IA só o que é público: a mensagem do chat, o objeto e o órgão
// do edital e o nome da empresa.

const INSTRUCOES = `Você ajuda uma empresa brasileira num pregão eletrônico do Compras.gov.br.
O pregoeiro escreveu no chat para a empresa. Escreva um rascunho curto da resposta, em português formal, que a pessoa da empresa vai revisar antes de mandar.
- Responda só ao que o pregoeiro perguntou ou pediu.
- Não invente fatos, marcas, valores, prazos nem documentos: onde faltar um dado, escreva [completar].
- Não assuma compromisso em nome da empresa.
- No máximo 600 caracteres.
Responda em JSON: {"resposta": "..."}.`;

const ESQUEMA = {
  type: "object",
  properties: { resposta: { type: "string" } },
  required: ["resposta"],
  additionalProperties: false,
};

// O rascunho, ou null: sem a IA configurada, ou se ela falhou (a pessoa
// escreve a resposta, e a leitura da sessão segue).
async function sugerir({ mensagem, objeto, orgao, empresa }) {
  if (!ia.configurada()) return null;

  try {
    const { dados } = await ia.gerarJson({
      instrucoes: INSTRUCOES,
      entrada: {
        mensagem_do_pregoeiro: mensagem,
        objeto: objeto ?? null,
        orgao: orgao ?? null,
        empresa: empresa ?? null,
      },
      esquema: ESQUEMA,
    });
    const resposta =
      typeof dados?.resposta === "string" ? dados.resposta.trim() : "";

    return resposta === "" ? null : resposta.slice(0, MAXIMO_DA_RESPOSTA);
  } catch (erro) {
    // Só o tipo: a mensagem do provedor não interessa à pessoa.
    console.error(`A sugestão de resposta ao pregoeiro falhou: ${erro.name}`);

    return null;
  }
}

exports.sugerir = sugerir;
