// Como o aviso da sessão pública se escreve, no painel e no e-mail (issue
// #70). Puro: vai para o navegador (models/painel.js) e para o servidor
// (models/avisos.js).
//
// Eventos: convocacao (o pregoeiro pediu anexo, com prazo), recurso (abriu
// a janela de intenção de recurso), inabilitacao (a empresa foi
// inabilitada) e prazo_vencido (o prazo de uma convocação ou da janela
// passou sem o envio).

const FORMATO = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

// "01/12 às 14:30" (Brasília), ou null.
function prazoParaPessoa(prazo) {
  if (!prazo) return null;

  return FORMATO.format(new Date(prazo)).replace(", ", " às ");
}

function plural(quantidade, um, varios) {
  return `${quantidade} ${quantidade === 1 ? um : varios}`;
}

// { titulo, prazo, detalhe } do aviso. `prazo` vem escrito para a pessoa
// (o painel e o e-mail o põem em destaque).
function textoDaSessaoPublica({
  evento,
  prazo,
  assunto,
  documentos = [],
  tipo_da_pendencia,
}) {
  const quando = prazoParaPessoa(prazo);

  if (evento === "convocacao") {
    const tem = documentos.filter((documento) => documento.tem).length;
    const faltam = documentos.length - tem;
    const partes = [
      `O pregoeiro convocou a sua empresa: ${assunto ?? "anexo"}.`,
      tem > 0
        ? `O Shoyu tem ${plural(tem, "documento pedido", "documentos pedidos")} em dia e anexa com o seu aprovo.`
        : "O Shoyu não tem nenhum documento pedido em dia.",
      faltam > 0
        ? `${plural(faltam, "pedido fica", "pedidos ficam")} faltando: anexe você.`
        : null,
    ];

    return {
      titulo: "Convocação: anexar até o prazo",
      prazo: quando,
      detalhe: partes.filter(Boolean).join(" "),
    };
  }

  if (evento === "recurso") {
    return {
      titulo: "Janela de intenção de recurso aberta",
      prazo: quando,
      detalhe:
        "Se quiser recorrer, escreva o motivo e mande: o Shoyu registra a intenção na plataforma. Sem a sua ordem, nada é registrado.",
    };
  }

  if (evento === "inabilitacao") {
    return {
      titulo: "A sua empresa foi inabilitada",
      prazo: null,
      detalhe:
        "Foi o que a sessão pública mostrou. Se abrir a janela de intenção de recurso, o Shoyu avisa com o prazo.",
    };
  }

  return {
    titulo:
      tipo_da_pendencia === "recurso"
        ? "A janela de recurso fechou sem a intenção"
        : "O prazo da convocação acabou sem o anexo",
    prazo: quando,
    detalhe:
      "O Shoyu não enviou nada depois do prazo. Confira na plataforma o que fazer.",
  };
}

exports.textoDaSessaoPublica = textoDaSessaoPublica;
