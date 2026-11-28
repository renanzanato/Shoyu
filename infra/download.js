// Cabeçalhos HTTP de download de arquivo, para as rotas da API.

// O Content-Disposition do download: o nome em ASCII para os navegadores
// antigos e o nome inteiro em UTF-8 (RFC 6266).
function cabecalhoDoDownload(nomeArquivo) {
  const ascii = nomeArquivo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "_");
  const utf8 = encodeURIComponent(nomeArquivo).replace(
    /['()*!]/g,
    (caractere) => `%${caractere.charCodeAt(0).toString(16).toUpperCase()}`,
  );

  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

exports.cabecalhoDoDownload = cabecalhoDoDownload;
