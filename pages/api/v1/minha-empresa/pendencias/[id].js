import sessaoPublica from "models/sessao-publica.js";
import sessao from "models/sessao.js";

// O "aprovo" da pessoa a uma pendência da sessão pública (issue #70, ADR
// 0003). Só com ele o Shoyu age no Compras.gov.br, uma vez só.
//
// POST /api/v1/minha-empresa/pendencias/<pendencia_id>
//   Convocação: { documentos: ["certidao_trabalhista", ...] }, os pedidos
//   que o Shoyu tem em dia e a pessoa aprovou. Ele anexa só esses.
//   Janela de recurso: { motivo: "..." }, escrito pela pessoa. Ele registra
//   a intenção com esse motivo.
//   Mensagem do pregoeiro (#85): { texto: "..." }, a resposta aprovada. Ele
//   escreve esse texto, exatamente, no chat; com o campo de resposta
//   fechado, nada sai (409) e o texto fica no aviso.
//   200 { pendencia }: estado "enviada", ou "falhou" se a sessão parou no
//   meio (ela já chamou a pessoa; o Shoyu não repete).
//   409 com o prazo vencido (nada sai, e vira Aviso), já enviada, ou sem a
//   Sessão na plataforma pronta. 400 com o pedido inválido. 503 se o cofre
//   ou o navegador não estão configurados (nada sai). 404 se a
//   pendência não é da empresa de quem entrou.

async function rotaDaPendencia(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para aprovar o envio." });
  }

  try {
    const pendencia = await sessaoPublica.aprovar(
      quem.id,
      request.query.id,
      request.body ?? {},
    );

    if (!pendencia) {
      return response.status(404).json({ erro: "Pendência não encontrada." });
    }

    return response.status(200).json({ pendencia });
  } catch (erro) {
    if (erro instanceof sessaoPublica.ErroSemEmpresaAcompanhada) {
      return response.status(409).json({
        erro: "Escolha a sua empresa antes de aprovar o envio.",
      });
    }

    if (erro instanceof sessaoPublica.ErroPrazoVencido) {
      return response.status(409).json({ erro: erro.message, vencida: true });
    }

    if (erro instanceof sessaoPublica.ErroDaPendencia) {
      return response.status(erro.conflito ? 409 : 400).json({
        erro: erro.message,
      });
    }

    // Configuração (cofre ou navegador): o detalhe fica no log do servidor.
    if (
      erro instanceof sessaoPublica.ErroSemNavegador ||
      erro instanceof sessaoPublica.ErroDoCofre
    ) {
      console.error(erro.message);

      return response.status(503).json({
        erro: "O Shoyu não consegue entrar no Compras.gov.br agora: nada foi enviado. Tente de novo mais tarde.",
      });
    }

    throw erro;
  }
}

export default rotaDaPendencia;
