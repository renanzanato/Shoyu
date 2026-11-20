// Ferramenta de medição (não é código da aplicação): aplica de novo as
// regras de registro.js a um registro já gravado, sem consultar o PNCP de
// novo. A fase no PNCP sai dos dados gravados; a fase na origem, das
// páginas abertas no navegador de novo (origem-no-navegador.cjs), quando a
// pasta traz a página do edital. A decisão do Shoyu fica como estava.
//
// Uso:
//   node docs/qualidade-do-feed/reprocessar-registro.mjs \
//     docs/qualidade-do-feed/2026-11-20-registro.json \
//     tests/fixtures/qualidade-do-feed/origem-2026-11-20
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const registro = require("./registro.js");

const [, , arquivo, pastaDaOrigem] = process.argv;

// modalidadeId do PNCP pelo nome que o registro guarda.
const MODALIDADES = {
  "Pregão - Eletrônico": 6,
  "Concorrência - Eletrônica": 4,
  Dispensa: 8,
  Credenciamento: 12,
};

const registros = JSON.parse(fs.readFileSync(arquivo, "utf8"));

for (const r of registros) {
  const antes = `${r.pncp.fase}/${r.origem.fase}/${r.fase_observada.fase}`;

  r.pncp.modalidade_id ??= MODALIDADES[r.modalidade] ?? null;
  const { fase, motivo } = registro.faseNoPncp(r.pncp, r.pncp.verificado_em);
  r.pncp.fase = fase;
  r.pncp.motivo = motivo;

  const pagina = path.join(
    pastaDaOrigem,
    `${r.numero_controle_pncp.replace("/", "-")}.json`,
  );

  if (r.origem.como === "navegador" && fs.existsSync(pagina)) {
    const lida = JSON.parse(fs.readFileSync(pagina, "utf8"));
    const resultado = registro.resultadoDaOrigem(lida);
    const naPagina =
      resultado === "lida"
        ? registro.faseNoTexto(lida.texto)
        : { fase: "desconhecida", trecho: null, motivo: null };

    Object.assign(r.origem, {
      verificado_em: lida.verificado_em,
      status_http: typeof lida.status === "number" ? lida.status : null,
      resultado,
      fase: naPagina.fase,
      texto: naPagina.trecho ?? naPagina.motivo ?? lida.titulo ?? null,
      encerramento:
        resultado === "lida" ? registro.encerramentoNoTexto(lida.texto) : null,
    });
  } else if (
    r.origem.como === "navegador" &&
    r.origem.resultado === "lida" &&
    !registro.FASES_CONFIRMADAS.includes(r.origem.fase)
  ) {
    r.origem.fase = "nao_confirmada";
  }

  r.fase_observada = registro.faseObservada(r);

  const depois = `${r.pncp.fase}/${r.origem.fase}/${r.fase_observada.fase}`;

  if (antes !== depois) {
    console.error(`${r.numero_controle_pncp} ${antes} -> ${depois}`);
  }
}

fs.writeFileSync(arquivo, `${JSON.stringify(registros, null, 2)}\n`);
