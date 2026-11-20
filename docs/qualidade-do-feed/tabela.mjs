// Ferramenta de medição: imprime a tabela do README a partir do registro
// gravado por comparar-amostra.mjs.
// Uso: node docs/qualidade-do-feed/tabela.mjs docs/qualidade-do-feed/AAAA-MM-DD-registro.json
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const registro = require("./registro.js");

const registros = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

console.log(registro.cabecalhoDaTabela());
for (const r of registros) console.log(registro.linhaDaTabela(r));
