// O que a empresa marcou no checklist ("tenho", validade), guardado só no
// navegador (localStorage), por CNPJ, e válido para todos os editais. Vale
// para quem não entrou e para as empresas que a pessoa não acompanha: a
// empresa acompanhada guarda as marcações no Shoyu, por usuário
// (models/minha-empresa.js decide onde cada uma mora).
//
// No servidor, em janela anônima ou com o armazenamento bloqueado, o
// localStorage falta ou lança erro: tudo segue funcionando, só sem lembrar.

function chave(cnpj) {
  return `shoyu:documentos:${cnpj}`;
}

// { [documento]: { tem, validade } }, ou {} se não houver ou estiver
// estragado.
function ler(cnpj) {
  try {
    const salvo = JSON.parse(globalThis.localStorage.getItem(chave(cnpj)));

    return salvo && typeof salvo === "object" ? salvo : {};
  } catch {
    return {};
  }
}

function guardar(cnpj, marcados) {
  try {
    globalThis.localStorage.setItem(chave(cnpj), JSON.stringify(marcados));
  } catch {
    // Sem armazenamento: a marcação vale até fechar a página.
  }
}

exports.ler = ler;
exports.guardar = guardar;
