const database = require("../infra/database.js");
const empresaDoUsuario = require("./empresa-do-usuario.js");

// O histórico das ações do Shoyu na plataforma (issue #97, ADR 0003, "Tudo
// fica gravado"): cada passo no Compras.gov.br e no gov.br, com a foto da
// tela (a credencial sai coberta, infra/compras-gov.js).
//
// É de quem entregou a credencial, para a empresa que ele acompanha. Fica
// depois que a credencial é apagada e sai quando o Usuário troca de empresa
// ou deixa de acompanhar (models/empresa-do-usuario.js).

// O que o painel diz de cada ação.
const DESCRICOES = {
  abriu_a_entrada: "Abriu a entrada do fornecedor no Compras.gov.br",
  abriu_o_perfil_do_fornecedor: "Abriu o perfil Fornecedor Brasileiro",
  entrou_com_govbr: "Clicou em Entrar com gov.br",
  preencheu_o_cpf: "Preencheu o CPF e continuou",
  preencheu_a_senha: "Preencheu a senha e entrou",
  pediu_aprovacao: "O gov.br pediu a sua aprovação no app gov.br",
  pediu_codigo: "O gov.br pediu o código do app gov.br",
  digitou_o_codigo: "Digitou o código que você mandou",
  escolheu_a_empresa: "Escolheu a sua empresa",
  entrou_como_empresa: "Entrou no Compras.gov.br como a sua empresa",
  chamou_voce: "Parou e chamou você para resolver na tela ao vivo",
  parou: "Parou e chamou você",
  // A sessão pública (issue #70).
  abriu_as_participacoes: "Abriu as suas participações",
  leu_a_sessao_publica: "Leu a sessão pública da compra",
  escolheu_os_anexos: "Escolheu os documentos que você aprovou",
  anexou_documentos: "Anexou os documentos na convocação",
  escreveu_o_motivo: "Escreveu o motivo que você mandou",
  registrou_intencao_de_recurso: "Registrou a intenção de recurso",
  prazo_encerrado: "A plataforma disse que o prazo acabou",
  // A resposta ao pregoeiro (issue #85).
  escreveu_a_resposta: "Escreveu a resposta que você aprovou",
  respondeu_ao_pregoeiro: "Mandou a resposta ao pregoeiro",
  campo_de_resposta_fechado:
    "O campo de resposta estava fechado: nada foi enviado",
  // O envio da Proposta (issue #90).
  aceitou_o_termo: "Aceitou o Termo e as declarações que você aprovou",
  preencheu_a_proposta: "Preencheu a Proposta que você aprovou",
  enviou_a_proposta: "Enviou a Proposta: o comprovante da plataforma",
  // A nova Aprovação (issue #91).
  substituiu_a_proposta:
    "Trocou a Proposta enviada pela versão nova: o comprovante da plataforma",
  // O Piso como valor final mínimo do lance automático (issue #92).
  cadastrou_o_lance_automatico:
    "Cadastrou o lance automático com o Piso de cada item",
  // O Piso mudado durante a disputa (issue #93).
  mudou_o_piso:
    "Mudou o valor final mínimo do lance automático para o Piso novo",
  cadastro_encerrado:
    "A plataforma não aceita mais mudança na Proposta: nada foi enviado",
};

// Quantas ações ficam por Usuário e empresa: as mais antigas saem.
const ACOES_GUARDADAS = 200;
// Quantas o painel mostra.
const ACOES_NO_PAINEL = 50;
// O que o Shoyu fez por ordem da pessoa (issue #70): nunca sai nem some do
// painel atrás das leituras de 5 em 5 minutos. Cada uma vem de um "aprovo",
// então são poucas.
const ACOES_POR_ORDEM = [
  "escolheu_os_anexos",
  "anexou_documentos",
  "escreveu_o_motivo",
  "registrou_intencao_de_recurso",
  "prazo_encerrado",
  "escreveu_a_resposta",
  "respondeu_ao_pregoeiro",
  "campo_de_resposta_fechado",
  "aceitou_o_termo",
  "preencheu_a_proposta",
  "enviou_a_proposta",
  "substituiu_a_proposta",
  "cadastrou_o_lance_automatico",
  "mudou_o_piso",
  "cadastro_encerrado",
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function paraResposta(linha) {
  return {
    id: linha.id,
    acao: linha.acao,
    descricao: DESCRICOES[linha.acao] ?? linha.acao,
    detalhe: linha.detalhe,
    endereco: linha.endereco,
    tem_tela: linha.tem_tela,
    feita_em: linha.feita_em,
  };
}

// Grava uma ação da Sessão na plataforma. A mesma ação seguida, na mesma
// sessão, não se repete: o painel pergunta de novo a cada tantos segundos
// enquanto espera a aprovação no celular.
async function registrar(
  { sessaoId, usuarioId, empresaId },
  { acao, detalhe = null, endereco = null, tela = null },
) {
  if (!Object.hasOwn(DESCRICOES, acao)) {
    throw new Error(`Ação desconhecida no histórico: ${acao}.`);
  }

  await database.query({
    text: `
      INSERT INTO acoes_na_plataforma
        (usuario_id, empresa_id, sessao_id, acao, detalhe, endereco, tela)
      SELECT $1, $2, $3, $4, $5, $6, $7
      WHERE NOT EXISTS (
        SELECT 1 FROM (
          SELECT acao, detalhe FROM acoes_na_plataforma
          WHERE sessao_id = $3
          ORDER BY feita_em DESC, id DESC
          LIMIT 1
        ) ultima
        WHERE ultima.acao = $4 AND ultima.detalhe IS NOT DISTINCT FROM $5
      );
    `,
    values: [usuarioId, empresaId, sessaoId, acao, detalhe, endereco, tela],
  });
  await database.query({
    text: `
      DELETE FROM acoes_na_plataforma
      WHERE id IN (
        SELECT id FROM acoes_na_plataforma
        WHERE usuario_id = $1 AND empresa_id = $2 AND acao <> ALL($4)
        ORDER BY feita_em DESC, id DESC
        OFFSET $3
      );
    `,
    values: [usuarioId, empresaId, ACOES_GUARDADAS, ACOES_POR_ORDEM],
  });
}

// As últimas ações na empresa que o Usuário acompanha, com todas as feitas
// por ordem da pessoa, da mais nova para a mais velha, sem as fotos (cada uma vem pela rota dela).
async function listar(usuarioId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const resultado = await database.query({
    text: `
      SELECT id, acao, detalhe, endereco, feita_em, tela IS NOT NULL AS tem_tela
      FROM acoes_na_plataforma
      WHERE usuario_id = $1 AND empresa_id = $2
        AND (
          acao = ANY($4)
          OR id IN (
            SELECT id FROM acoes_na_plataforma
            WHERE usuario_id = $1 AND empresa_id = $2
            ORDER BY feita_em DESC, id DESC
            LIMIT $3
          )
        )
      ORDER BY feita_em DESC, id DESC;
    `,
    values: [usuarioId, empresa.id, ACOES_NO_PAINEL, ACOES_POR_ORDEM],
  });

  return resultado.rows.map(paraResposta);
}

// A foto da tela de uma ação (JPEG), ou null: só de quem entregou a
// credencial, na empresa que ele acompanha agora.
async function tela(usuarioId, acaoId) {
  if (typeof acaoId !== "string" || !UUID.test(acaoId)) return null;

  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const resultado = await database.query({
    text: `
      SELECT tela FROM acoes_na_plataforma
      WHERE id = $1 AND usuario_id = $2 AND empresa_id = $3;
    `,
    values: [acaoId, usuarioId, empresa.id],
  });

  return resultado.rows[0]?.tela ?? null;
}

module.exports = {
  registrar,
  listar,
  tela,
  ErroSemEmpresaAcompanhada: empresaDoUsuario.ErroSemEmpresaAcompanhada,
};
