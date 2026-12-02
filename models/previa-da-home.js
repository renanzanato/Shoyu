// A Prévia da Home pública, montada no servidor para o site em Astro (ADR
// 0004): cadastra a empresa pelo CNPJ e devolve no máximo TAMANHO_DA_PREVIA
// Oportunidades, já no formato da tela, com o total real. Cada IP faz até
// PREVIAS_POR_DIA consultas por dia de Brasília; quem passa recebe o convite
// para criar a conta.

import { createHash } from "node:crypto";
import database from "infra/database.js";
import catalogo from "models/catalogo.js";
import { MENSAGENS_DA_PREVIA, TAMANHO_DA_PREVIA } from "models/cliente.js";
import empresa from "models/empresa.js";
import oportunidade from "models/oportunidade.js";
import { formatarPreviaDaHome } from "models/painel.js";

const FUSO = "America/Sao_Paulo";

const MENSAGEM_DO_LIMITE =
  "Você já fez as consultas grátis de hoje. Crie a conta grátis para ver todas as oportunidades da empresa.";

export class ErroLimiteDaPrevia extends Error {
  constructor(segundosParaTentarDeNovo) {
    super(MENSAGEM_DO_LIMITE);
    this.segundosParaTentarDeNovo = segundosParaTentarDeNovo;
  }
}

function previasPorDia() {
  return Number(process.env.PREVIAS_POR_DIA ?? 5);
}

// O IP de quem pediu. Atrás de um proxy (CONFIAR_NO_PROXY=1), vale o último
// endereço do X-Forwarded-For, o que o proxy acrescentou: os anteriores vêm
// do próprio navegador e podem ser inventados. Sem proxy, o cabeçalho é
// ignorado pelo mesmo motivo.
export function ipDaRequisicao(request) {
  const encaminhado = request.headers?.["x-forwarded-for"];

  if (process.env.CONFIAR_NO_PROXY === "1" && encaminhado) {
    const enderecos = String(encaminhado)
      .split(",")
      .map((endereco) => endereco.trim())
      .filter(Boolean);

    if (enderecos.length > 0) return enderecos.at(-1);
  }

  return request.socket?.remoteAddress ?? "desconhecido";
}

function diaEmBrasilia(agora) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(agora);
}

// Segundos até a meia-noite de Brasília, quando o limite volta a zero.
function segundosAteAmanha(agora) {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: FUSO,
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(agora)
      .map(({ type, value }) => [type, Number(value)]),
  );
  const passados = partes.hour * 3600 + partes.minute * 60 + partes.second;

  return 24 * 3600 - passados;
}

// Conta a consulta do IP no dia e recusa a que passar do limite. A contagem
// e a conferência são uma instrução só, então dois pedidos ao mesmo tempo não
// passam juntos do limite.
async function registrarConsulta(ip, agora) {
  const dia = diaEmBrasilia(agora);
  const ipHash = createHash("sha256").update(ip).digest("hex");

  await database.query({
    text: "DELETE FROM consultas_da_previa WHERE dia < $1;",
    values: [dia],
  });
  const { rows } = await database.query({
    text: `
      INSERT INTO consultas_da_previa (ip_hash, dia, quantidade)
      VALUES ($1, $2, 1)
      ON CONFLICT (ip_hash, dia)
      DO UPDATE SET quantidade = consultas_da_previa.quantidade + 1
      RETURNING quantidade;
    `,
    values: [ipHash, dia],
  });

  if (rows[0].quantidade > previasPorDia()) {
    throw new ErroLimiteDaPrevia(segundosAteAmanha(agora));
  }
}

// CNPJ sem os 14 caracteres: a rota responde sem consultar nem contar.
export function cnpjCompleto(cnpj) {
  return String(cnpj ?? "").replace(/[^A-Za-z0-9]/g, "").length === 14;
}

// A Prévia da empresa, no mesmo formato que a Home do Next monta no navegador
// (consultarPrevia em models/cliente.js). Os erros da consulta de CNPJ e o
// ErroLimiteDaPrevia sobem para a rota.
export async function consultar(cnpj, { ip, agora = new Date() }) {
  // CNPJ com dígito errado é recusado antes de contar no limite.
  empresa.validarCnpj(cnpj);
  await registrarConsulta(ip, agora);

  const convertida = await empresa.consultar(cnpj);
  const { empresa: salva } = await empresa.salvar(convertida);
  const resultado = await oportunidade.listar(salva, {
    pagina: 1,
    porPagina: TAMANHO_DA_PREVIA,
    agora,
  });

  // O formatador da prévia lê o que a API devolve ao navegador: a ida e
  // volta pelo JSON deixa as datas e os ramos no mesmo formato.
  const comoNaApi = JSON.parse(
    JSON.stringify({
      cadastro: {
        empresa: empresa.paraResposta(salva),
        aviso: empresa.avisoDaSituacao(salva),
      },
      oportunidades: {
        total: resultado.total,
        motivo_da_lista_vazia: resultado.motivoDaListaVazia,
        editais: resultado.editais.map((encontrado) => ({
          ...encontrado,
          ramos: catalogo.ramosComNome(encontrado.ramos),
        })),
      },
    }),
  );

  return formatarPreviaDaHome(
    comoNaApi.cadastro,
    comoNaApi.oportunidades,
    TAMANHO_DA_PREVIA,
    MENSAGENS_DA_PREVIA.semEditais,
  );
}
