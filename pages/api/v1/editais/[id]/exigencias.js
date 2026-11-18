import ia from "infra/ia.js";
import exigencias from "models/exigencias.js";

// POST /api/v1/editais/<id>/exigencias
//
// Lê com IA o que o edital exige da empresa (certidões, atestados, balanço,
// amostra...) e devolve. Na primeira vez baixa o arquivo principal e chama
// a IA; depois devolve o que ficou guardado (ver models/exigencias.js). É
// POST porque pode gastar a IA: um link ou robô que só abre a página não
// dispara a leitura.

// Baixar, ler o PDF e esperar a IA (às vezes duas vezes) leva minutos num
// edital longo.
export const config = { maxDuration: 300 };

const ERROS_DA_IA = [
  [
    ia.ErroIaNaoConfigurada,
    "A leitura do edital com IA não está disponível agora.",
  ],
  [
    ia.ErroLimiteDaIa,
    "A IA recebeu muitos pedidos agora. Tente de novo em alguns minutos.",
  ],
  [
    ia.ErroIaIndisponivel,
    "Não conseguimos ler o edital agora. Tente de novo em alguns minutos.",
  ],
];

async function lerExigencias(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  let lidas;

  try {
    lidas = await exigencias.ler(request.query.id);
  } catch (erro) {
    const conhecido = ERROS_DA_IA.find(([Classe]) => erro instanceof Classe);

    if (!conhecido) throw erro;

    return response.status(503).json({ erro: conhecido[1] });
  }

  if (lidas === null) {
    return response.status(404).json({ erro: "Edital não encontrado." });
  }

  response.status(200).json(lidas);
}

export default lerExigencias;
