// Monta PDFs pequenos para os testes, sem depender de arquivo baixado. A
// fonte é miúda para linhas longas caberem na página: o leitor de PDF ignora
// o texto que passa da borda.
// Cada página recebe um texto (as quebras de linha viram linhas no PDF);
// uma página com texto vazio fica sem texto nenhum, como um PDF escaneado.
// Os acentos vão em WinAnsi (latin1), que a fonte Helvetica do PDF entende.

function escapar(linha) {
  return linha.replace(/[\\()]/g, (caractere) => `\\${caractere}`);
}

function conteudoDaPagina(texto) {
  if (texto === "") return "";

  const linhas = texto
    .split("\n")
    .map((linha) => `(${escapar(linha)}) Tj 0 -8 Td`)
    .join("\n");

  return `BT /F1 5 Tf 20 820 Td\n${linhas}\nET`;
}

function criarPdf(paginas) {
  const objetos = [];
  const fonte = 3;
  const primeiraPagina = 4;

  objetos[1] = "<< /Type /Catalog /Pages 2 0 R >>";

  const filhos = paginas
    .map((_, indice) => `${primeiraPagina + indice * 2} 0 R`)
    .join(" ");

  objetos[2] = `<< /Type /Pages /Kids [${filhos}] /Count ${paginas.length} >>`;
  objetos[fonte] =
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";

  paginas.forEach((texto, indice) => {
    const pagina = primeiraPagina + indice * 2;
    const conteudo = conteudoDaPagina(texto);

    objetos[pagina] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
      `/Resources << /Font << /F1 ${fonte} 0 R >> >> /Contents ${pagina + 1} 0 R >>`;
    objetos[pagina + 1] =
      `<< /Length ${Buffer.byteLength(conteudo, "latin1")} >>\nstream\n${conteudo}\nendstream`;
  });

  let pdf = "%PDF-1.4\n";
  const posicoes = [];

  for (let numero = 1; numero < objetos.length; numero++) {
    posicoes[numero] = Buffer.byteLength(pdf, "latin1");
    pdf += `${numero} 0 obj\n${objetos[numero]}\nendobj\n`;
  }

  const inicioDaTabela = Buffer.byteLength(pdf, "latin1");

  pdf += `xref\n0 ${objetos.length}\n0000000000 65535 f \n`;

  for (let numero = 1; numero < objetos.length; numero++) {
    pdf += `${String(posicoes[numero]).padStart(10, "0")} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size ${objetos.length} /Root 1 0 R >>\nstartxref\n${inicioDaTabela}\n%%EOF\n`;

  return new Uint8Array(Buffer.from(pdf, "latin1"));
}

module.exports = { criarPdf };
