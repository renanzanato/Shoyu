// Como o aviso da Sessão na plataforma se escreve, no painel e no e-mail
// (issue #98). Puro: vai para o navegador (models/painel.js) e para o
// servidor (models/avisos.js), sem a regra se repetir.

const LINK_DO_ACESSO = "/app#acesso";

// { titulo, detalhe } do aviso. `motivo` já vem escrito para a pessoa
// (models/sessao-na-plataforma.js).
function textoDaSessao({ estado, motivo }) {
  if (estado === "aguardando_pessoa") {
    return {
      titulo: "O Shoyu precisa de você no Compras.gov.br",
      detalhe:
        `${motivo ?? ""} Resolva pela tela ao vivo, na aba Acesso, e ele continua de onde parou.`.trim(),
    };
  }

  if (estado === "aguardando_codigo") {
    return {
      titulo: "O gov.br pediu o código do app gov.br",
      detalhe:
        "O Shoyu parou e espera você: na aba Acesso, mande o código que aparece no app gov.br, ou resolva pela tela ao vivo.",
    };
  }

  return {
    titulo: "O Shoyu parou no Compras.gov.br",
    detalhe:
      `${motivo ?? ""} Ele não repete nada sozinho: veja na aba Acesso.`.trim(),
  };
}

exports.LINK_DO_ACESSO = LINK_DO_ACESSO;
exports.textoDaSessao = textoDaSessao;
