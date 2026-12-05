const database = require("../infra/database.js");
const comprasGov = require("../infra/compras-gov.js");
const funil = require("./funil.js");
const kit = require("./kit.js");
const rascunhoDaProposta = require("./rascunho-da-proposta.js");
const sessaoNaPlataforma = require("./sessao-na-plataforma.js");

// O envio da Proposta (issue #90, ADR 0003): para quem tem a credencial
// guardada, o "aprovo" dispara o envio. O Shoyu cadastra a versão aprovada
// no Compras.gov.br, com os documentos em dia do kit, guarda o comprovante
// da plataforma no histórico (models/acoes-na-plataforma.js) e move o
// Funil para Proposta enviada, como quem moveu = Shoyu. Quem não tem
// credencial continua no envio guiado da página de proposta.
//
// - Só a versão aprovada, e só se a Aprovação vale para a versão atual.
// - Uma vez só: enviada ou falhou, o Shoyu não envia de novo. Trocar a
//   Proposta enviada é outra coisa (issue #91).
// - Sem envio pela metade: tudo é preenchido e conferido antes do clique em
//   salvar (infra/compras-gov.js). Parou antes do clique: nada saiu, e a
//   pessoa pode aprovar de novo. Parou depois: falhou, e o Shoyu não repete
//   no escuro. Nos dois casos, a Sessão na plataforma para e chama a pessoa
//   com um Aviso (models/sessao-na-plataforma.js).

// Por que nada foi enviado, para a pessoa.
const MOTIVOS = {
  fora_do_compras_gov:
    "Este edital não é do Compras.gov.br: envie a Proposta pelo caminho guiado.",
  sem_envio:
    "O envio pelo Shoyu não está disponível agora: envie a Proposta pelo caminho guiado.",
  ocupada:
    "O Shoyu está usando a plataforma agora. Aprove de novo em instantes.",
  sem_sessao:
    "O Shoyu não está conectado ao Compras.gov.br: entre na aba Acesso e aprove de novo.",
  nao_comecou:
    "O Shoyu não conseguiu entrar no Compras.gov.br e nada foi enviado: veja a aba Acesso e aprove de novo.",
  parou_antes:
    "O Shoyu parou antes de enviar e nada foi enviado: veja o histórico na aba Acesso e aprove de novo.",
};

function naoEnviada(motivo) {
  return {
    estado: "nao_enviada",
    mensagem: MOTIVOS[motivo],
    enviado_em: null,
    comprovante: null,
  };
}

async function temCredencial(usuarioId, empresaId) {
  const resultado = await database.query({
    text: "SELECT 1 FROM credenciais WHERE usuario_id = $1 AND empresa_id = $2;",
    values: [usuarioId, empresaId],
  });

  return resultado.rows.length > 0;
}

// Só um envio passa daqui: outro, ao mesmo tempo, encontra o estado já
// mudado. Devolve a linha tomada, ou null.
async function tomar(linha) {
  const resultado = await database.query({
    text: `
      UPDATE rascunhos_da_proposta
      SET envio_estado = 'enviando', envio_versao = aprovacao
      WHERE usuario_id = $1 AND edital_id = $2
        AND envio_estado IS NULL AND aprovado_em = $3
      RETURNING *;
    `,
    values: [linha.usuario_id, linha.edital_id, linha.aprovado_em],
  });

  return resultado.rows[0] ?? null;
}

async function terminar(linha, { estado, comprovante = null }) {
  const resultado = await database.query({
    text: `
      UPDATE rascunhos_da_proposta
      SET envio_estado = $3,
        envio_versao = CASE WHEN $3::text IS NULL THEN NULL ELSE envio_versao END,
        enviado_em = CASE WHEN $3 = 'enviada' THEN now() ELSE NULL END,
        envio_comprovante = $4
      WHERE usuario_id = $1 AND edital_id = $2
      RETURNING *;
    `,
    values: [linha.usuario_id, linha.edital_id, estado, comprovante],
  });

  return resultado.rows[0];
}

// A versão aprovada declara ME/EPP quando traz a declaração de ME/EPP
// (models/declaracoes.js).
function declaraMeEpp(aprovacao) {
  return aprovacao.declaracoes.some(({ titulo }) =>
    /microempresa ou empresa de pequeno porte/i.test(titulo),
  );
}

// Envia a versão aprovada, logo depois do "aprovo". Devolve o envio para a
// resposta ({ estado, mensagem, enviado_em, comprovante }), ou null quando
// não cabe ao Shoyu enviar: sem credencial (envio guiado) ou sem Aprovação
// da versão atual.
async function depoisDoAprovo(usuarioId, editalId) {
  const aprovada = await rascunhoDaProposta.aprovadaParaEnviar(
    usuarioId,
    editalId,
  );

  if (!aprovada) return null;

  const { empresa, linha, aprovacao } = aprovada;

  if (!(await temCredencial(usuarioId, empresa.id))) return null;

  // Já enviada, enviando ou falhou: não envia de novo.
  if (linha.envio_estado) return rascunhoDaProposta.envioParaResposta(linha);

  const compra = comprasGov.compraDoLink(linha.link_sistema_origem);

  if (!compra) return naoEnviada("fora_do_compras_gov");
  if (!comprasGov.envioConfigurado()) return naoEnviada("sem_envio");

  const tomada = await tomar(linha);

  if (!tomada) {
    const agora = await rascunhoDaProposta.aprovadaParaEnviar(
      usuarioId,
      editalId,
    );

    return agora ? rascunhoDaProposta.envioParaResposta(agora.linha) : null;
  }

  let salvou = false;
  let operacao;

  try {
    const arquivos = [
      ...(await kit.emDiaParaAnexar(usuarioId, empresa)).values(),
    ];

    operacao = await sessaoNaPlataforma.operar(
      { usuarioId, empresaId: empresa.id, cnpj: empresa.cnpj },
      (pagina, registrar, { cpf }) =>
        comprasGov.cadastrarProposta(pagina, {
          compra,
          cnpj: empresa.cnpj,
          cpf,
          itens: aprovacao.itens.filter((item) => item.preco !== null),
          meEpp: declaraMeEpp(aprovacao),
          arquivos,
          registrar,
          aoSalvar: () => {
            salvou = true;
          },
        }),
    );
  } catch (erro) {
    // Configuração (cofre ou navegador) antes de a sessão andar: nada
    // chegou à plataforma. Só o tipo no log: nada da credencial.
    console.error(`O envio da Proposta não começou: ${erro.name}`);
    await terminar(tomada, { estado: null });

    return naoEnviada("sem_envio");
  }

  if (!operacao.feito && (operacao.motivo !== "parou" || !salvou)) {
    await terminar(tomada, { estado: null });

    return naoEnviada(
      operacao.motivo === "parou" ? "parou_antes" : operacao.motivo,
    );
  }

  if (!operacao.feito) {
    return rascunhoDaProposta.envioParaResposta(
      await terminar(tomada, { estado: "falhou" }),
    );
  }

  const enviada = await terminar(tomada, {
    estado: "enviada",
    comprovante: operacao.retorno.comprovante,
  });
  await funil.registrarPropostaEnviada(
    { usuarioId, empresaId: empresa.id, editalId },
    { fonte: linha.link_sistema_origem },
  );

  return rascunhoDaProposta.envioParaResposta(enviada);
}

module.exports = { depoisDoAprovo };
