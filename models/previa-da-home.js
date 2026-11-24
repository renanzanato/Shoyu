// A consulta da Home pública (/): cadastra a empresa pelo CNPJ (POST
// /api/v1/empresas) e traz só as 3 primeiras Oportunidades dela (GET
// /api/v1/empresas/<cnpj>/oportunidades), com o total real. A lista
// completa fica no painel (/app), para quem entra (ADR 0001).
// Roda no navegador; o fetch vem de fora para os testes simularem a API.

import busca from "models/busca-por-cnpj.js";
import {
  classeDoEncaixe,
  descricaoDaEmpresa,
  elegibilidadeDoEdital,
  nomeDaEmpresa,
  prazoCurto,
  tituloDoEdital,
  valorCurto,
} from "models/painel.js";

export const TAMANHO_DA_PREVIA = 3;

// A Elegibilidade com motivo e Fonte, a mesma do painel
// (elegibilidadeDoEdital): fora do escopo das regras, "Prazo aberto no PNCP".
function elegibilidadeDe(edital) {
  const { status, texto, motivo, fonte } = elegibilidadeDoEdital(edital);

  return { status, texto, motivo, fonte };
}

function oportunidade(edital) {
  const nota = edital.nota ?? 0;

  return {
    id: edital.id,
    titulo: tituloDoEdital(edital),
    orgao: edital.orgao_razao_social ?? "Órgão não informado",
    valor: valorCurto(edital.valor_total_estimado),
    prazo: edital.data_encerramento_proposta
      ? `até ${prazoCurto(edital.data_encerramento_proposta)}`
      : "sem prazo",
    encaixe: { nota, classe: classeDoEncaixe(nota) },
    elegibilidade: elegibilidadeDe(edital),
  };
}

// Devolve o que a Home mostra:
// - "encontrou": { empresa: { cnpj, nome, atividade }, aviso, total,
//   oportunidades } (no máximo 3)
// - "sem_editais": { empresa, aviso, total: 0, oportunidades: [], mensagem }
// - "cnpj_invalido", "nao_encontrada" ou "erro": { mensagem }
export async function consultarPrevia(cnpj, { fetch }) {
  const resultado = await busca.buscarOportunidades(cnpj, {
    fetch,
    porPagina: TAMANHO_DA_PREVIA,
  });

  if (!resultado.empresa) {
    return { estado: resultado.estado, mensagem: resultado.mensagem };
  }

  const empresa = {
    cnpj: resultado.empresa.cnpj,
    nome: nomeDaEmpresa(resultado.empresa),
    atividade: descricaoDaEmpresa(resultado.empresa),
  };

  if (resultado.estado === "sem_editais") {
    return {
      estado: "sem_editais",
      empresa,
      aviso: resultado.aviso ?? null,
      total: 0,
      oportunidades: [],
      mensagem: resultado.mensagem,
    };
  }

  return {
    estado: "encontrou",
    empresa,
    aviso: resultado.aviso ?? null,
    total: resultado.total,
    oportunidades: resultado.editais
      .slice(0, TAMANHO_DA_PREVIA)
      .map(oportunidade),
  };
}
