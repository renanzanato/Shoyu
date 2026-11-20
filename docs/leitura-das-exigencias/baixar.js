// Baixa todos os arquivos dos editais da amostra, guarda o original e o texto
// extraído pelo extrator do Shoyu (página por página).
const fs = require("node:fs");
const path = require("node:path");
process.chdir("/workspaces/Shoyu");
const database = require("/workspaces/Shoyu/infra/database.js");
const documento = require("/workspaces/Shoyu/infra/documento.js");
const SAIDA = process.argv[2];
const IDS = process.argv.slice(3);

(async () => {
  for (const id of IDS) {
    const dir = path.join(SAIDA, id.slice(0, 8));
    fs.mkdirSync(dir, { recursive: true });
    const {
      rows: [e],
    } = await database.query({
      text: "select numero_controle_pncp, objeto_compra, modalidade_nome, exigencias from editais where id=$1",
      values: [id],
    });
    fs.writeFileSync(
      path.join(dir, "shoyu-atual.json"),
      JSON.stringify(e.exigencias, null, 1),
    );
    const { rows } = await database.query({
      text: "select sequencial_documento seq, tipo_documento_id tipo, tipo_documento_nome, titulo, url, data_publicacao_pncp from arquivos where edital_id=$1 order by sequencial_documento",
      values: [id],
    });
    const indice = { id, ...e, exigencias: undefined, arquivos: [] };
    for (const a of rows) {
      const reg = {
        ...a,
        paginas: null,
        erro: null,
        paginas_com_ocr: null,
        no_zip: null,
      };
      try {
        const bytes = await documento.baixar(a.url);
        fs.writeFileSync(path.join(dir, `${a.seq}.bin`), Buffer.from(bytes));
        try {
          const x = await documento.extrairTexto(bytes);
          reg.paginas = x.paginas.length;
          reg.paginas_com_ocr = x.paginasComOcr;
          reg.no_zip = x.arquivoNoZip;
          fs.writeFileSync(
            path.join(dir, `${a.seq}.txt`),
            x.paginas.map((p, i) => `=== PÁGINA ${i + 1} ===\n${p}`).join("\n"),
          );
        } catch (err) {
          reg.erro = `${err.motivo || ""} ${err.message}`;
        }
      } catch (err) {
        reg.erro = `download: ${err.motivo || ""} ${err.message}`;
      }
      indice.arquivos.push(reg);
      console.log(
        id.slice(0, 8),
        a.seq,
        a.tipo,
        (a.titulo || "").slice(0, 40),
        reg.paginas ?? reg.erro,
      );
    }
    fs.writeFileSync(
      path.join(dir, "indice.json"),
      JSON.stringify(indice, null, 1),
    );
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
