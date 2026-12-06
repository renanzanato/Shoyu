const http = require("node:http");
const crypto = require("node:crypto");

// Um gov.br e um Compras.gov.br de mentira, em duas portas locais, para a
// Sessão na plataforma (issue #96) rodar num navegador de verdade sem tocar
// nos sites de verdade. As telas têm os campos que infra/compras-gov.js
// procura.
//
// O que o teste controla:
// - cpf, senha: a credencial que o gov.br aceita.
// - segundoFator: "aprovacao" (aprovar no app) ou "codigo"; codigo é o do app.
// - captcha: true mostra o desafio anti-robô no lugar do CPF.
// - resolverCaptcha(): a pessoa resolve o desafio (pela tela ao vivo); a
//   tela anda sozinha para o CPF, como o widget de verdade.
// - telaEstranha: true troca a tela depois da senha por uma que o Shoyu não
//   conhece.
// - cnpjs: as empresas que o CPF representa no Compras.gov.br.
// - semAcessoDeFornecedor: true faz o Compras.gov.br devolver o CPF, na
//   volta do gov.br, para a tela "Prezado Usuário" (ajudaSicaf.asp).
// - aprovar(): a pessoa aprova no celular.
// - derrubarSessoes(): o Compras.gov.br derruba todos os logins.
// - falharAoSalvarProposta: true faz o Cadastrar propostas responder sem
//   confirmar e sem guardar nada; trocarValorDaProposta: true guarda o
//   primeiro item com outro valor (issue #90), e trocarMinimoDaProposta,
//   com outro valor final mínimo (issue #92).
// O que o teste confere:
// - pedidosDeSegundoFator, dispositivosConfiaveis, preenchimentos (cada
//   tela que recebeu um campo).
// - propostas (o que o Cadastrar propostas guardou) e
//   salvamentosDeProposta (cada clique em salvar, guardado ou não).

// Cores para o teste da foto da tela (issue #97): os campos de credencial e
// o CPF escrito na tela são verdes; o bloco de controle, azul. Na foto, o
// azul aparece (a foto é de verdade) e o verde não (a credencial saiu
// coberta).
const ESTILO = `<style>
  body { margin: 0; font: 16px sans-serif; }
  #controle { width: 120px; height: 60px; background: #0000ff; }
  input[type="password"], #accountId, #otpInput, .cpf-na-tela {
    display: block; width: 240px; height: 40px; background: #00ff00;
    color: #00ff00; border: 0;
  }
</style>`;

function html(titulo, corpo) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${titulo}</title>${ESTILO}</head><body><div id="controle"></div>${corpo}</body></html>`;
}

function formatar(cnpj) {
  return cnpj.replace(
    /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
    "$1.$2.$3/$4-$5",
  );
}

function formatarCpf(cpf) {
  return cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
}

async function lerFormulario(request) {
  let texto = "";
  for await (const parte of request) texto += parte;

  return Object.fromEntries(new URLSearchParams(texto));
}

function cookies(request) {
  return Object.fromEntries(
    (request.headers.cookie ?? "")
      .split(/;\s*/)
      .filter(Boolean)
      .map((par) => par.split("=")),
  );
}

function responder(response, status, corpo, cabecalhos = {}) {
  response.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    ...cabecalhos,
  });
  response.end(corpo);
}

function redirecionar(response, para, cabecalhos = {}) {
  response.writeHead(303, { location: para, ...cabecalhos });
  response.end();
}

function ouvir(servidor) {
  return new Promise((resolve) => {
    servidor.listen(0, "127.0.0.1", () => resolve(servidor.address().port));
  });
}

async function criarPlataformaSimulada() {
  const estado = {
    cpf: "52998224725",
    senha: "senha-de-mentira-do-teste-96",
    segundoFator: "aprovacao",
    codigo: "123456",
    captcha: false,
    telaEstranha: false,
    cnpjs: [],
    semAcessoDeFornecedor: false,
    pedidosDeSegundoFator: 0,
    dispositivosConfiaveis: 0,
    preenchimentos: [],
    pedidos: new Set(),
    aprovadas: new Set(),
    confiaveis: new Set(),
    sessoes: new Map(),
    // A sessão pública (issue #70): as compras, pelo número de 17 dígitos
    // do Compras.gov.br; e o que o Shoyu leu e fez nelas.
    compras: new Map(),
    leituras: [],
    anexos: [],
    intencoes: [],
    respostas: [],
    // O Cadastrar propostas (issue #90): cada envio que a plataforma
    // guardou, com o que chegou.
    propostas: [],
    salvamentosDeProposta: 0,
    // Cada valor final mínimo mudado na disputa (issue #93).
    minimosAlterados: [],
    falharAoSalvarProposta: false,
    trocarValorDaProposta: false,
    trocarMinimoDaProposta: false,
  };

  let urlDoGovbr;
  let urlDoCompras;

  // --- gov.br ---------------------------------------------------------------

  function telaDoCpf(erro = "") {
    if (estado.captcha) {
      return html(
        "gov.br",
        `<h1>Confirme que você não é um robô</h1><iframe title="desafio" src="${urlDoGovbr}/hcaptcha.com/desafio"></iframe>
        <script>
          setInterval(async () => {
            const r = await fetch("/captcha-resolvido");
            if ((await r.text()) === "sim") location.reload();
          }, 300);
        </script>`,
      );
    }

    return html(
      "gov.br",
      `<h1>Identifique-se no gov.br</h1>${erro}<form method="post" action="/cpf">
        <label for="accountId">CPF</label><input id="accountId" name="cpf">
        <button id="enter-account-id" type="submit">Continuar</button></form>`,
    );
  }

  function telaDaSenha(cpf, erro = "") {
    return html(
      "gov.br",
      `<h1>Digite sua senha</h1><p class="cpf-na-tela">${formatarCpf(cpf)}</p>${erro}<form method="post" action="/senha">
        <input type="hidden" name="cpf" value="${cpf}">
        <label for="password">Senha</label><input id="password" name="senha" type="password">
        <button id="submit-button" type="submit">Entrar</button></form>`,
    );
  }

  const CONFIAR = `<label><input type="checkbox" name="confiar" value="sim"> Não solicitar novamente neste navegador</label>`;

  function telaDaAprovacao(pedido) {
    return html(
      "gov.br",
      `<h1>Verificação em duas etapas</h1>
      <p>Aprove a entrada no aplicativo gov.br do seu celular.</p>
      <form id="aprovacao" method="post" action="/concluir">
        <input type="hidden" name="pedido" value="${pedido}">${CONFIAR}</form>
      <script>
        setInterval(async () => {
          const r = await fetch("/aprovado?pedido=${pedido}");
          if ((await r.text()) === "sim") document.getElementById("aprovacao").submit();
        }, 300);
      </script>`,
    );
  }

  function telaDoCodigo(pedido, erro = "") {
    return html(
      "gov.br",
      `<h1>Verificação em duas etapas</h1>${erro}
      <p>Digite o código que aparece no aplicativo gov.br.</p>
      <form method="post" action="/concluir">
        <input type="hidden" name="pedido" value="${pedido}">
        <label for="otpInput">Código</label><input id="otpInput" name="codigo">
        ${CONFIAR}</form>`,
    );
  }

  function voltarAoCompras(response, cabecalhos = {}) {
    const ticket = crypto.randomUUID();
    estado.sessoes.set(ticket, { valida: false });
    redirecionar(
      response,
      `${urlDoCompras}/retorno?ticket=${ticket}`,
      cabecalhos,
    );
  }

  const govbr = http.createServer(async (request, response) => {
    const url = new URL(request.url, urlDoGovbr);

    if (url.pathname === "/login") return responder(response, 200, telaDoCpf());

    if (url.pathname === "/captcha-resolvido") {
      return responder(response, 200, estado.captcha ? "nao" : "sim");
    }

    if (url.pathname.startsWith("/hcaptcha.com")) {
      return responder(response, 200, html("desafio", "<p>desafio</p>"));
    }

    if (url.pathname === "/cpf" && request.method === "POST") {
      const { cpf } = await lerFormulario(request);
      estado.preenchimentos.push("cpf");

      if (cpf !== estado.cpf) {
        return responder(
          response,
          200,
          telaDoCpf("<p>CPF não encontrado.</p>"),
        );
      }

      return responder(response, 200, telaDaSenha(cpf));
    }

    if (url.pathname === "/senha" && request.method === "POST") {
      const { cpf, senha } = await lerFormulario(request);
      estado.preenchimentos.push("senha");

      if (cpf !== estado.cpf || senha !== estado.senha) {
        return responder(
          response,
          200,
          telaDaSenha(cpf, "<p>Usuário e/ou senha inválidos.</p>"),
        );
      }

      if (estado.telaEstranha) {
        return responder(
          response,
          200,
          html("gov.br", "<h1>Atualize os seus dados cadastrais</h1>"),
        );
      }

      if (estado.confiaveis.has(cookies(request).confiavel)) {
        return voltarAoCompras(response);
      }

      estado.pedidosDeSegundoFator++;
      const pedido = crypto.randomUUID();
      estado.pedidos.add(pedido);

      return responder(
        response,
        200,
        estado.segundoFator === "codigo"
          ? telaDoCodigo(pedido)
          : telaDaAprovacao(pedido),
      );
    }

    if (url.pathname === "/aprovado") {
      return responder(
        response,
        200,
        estado.aprovadas.has(url.searchParams.get("pedido")) ? "sim" : "nao",
      );
    }

    if (url.pathname === "/concluir" && request.method === "POST") {
      const { pedido, codigo, confiar } = await lerFormulario(request);

      if (estado.segundoFator === "codigo") {
        estado.preenchimentos.push("codigo");

        if (codigo !== estado.codigo) {
          return responder(
            response,
            200,
            telaDoCodigo(pedido, "<p>Código inválido.</p>"),
          );
        }
      }

      const cabecalhos = {};

      if (confiar === "sim") {
        const token = crypto.randomUUID();
        estado.confiaveis.add(token);
        estado.dispositivosConfiaveis++;
        cabecalhos["set-cookie"] =
          `confiavel=${token}; Max-Age=31536000; Path=/; HttpOnly`;
      }

      return voltarAoCompras(response, cabecalhos);
    }

    return responder(response, 404, html("gov.br", "<p>Não achei.</p>"));
  });

  // --- Compras.gov.br -------------------------------------------------------

  // --- A sessão pública (issue #70) ---------------------------------------
  //
  // Cada compra: as empresas que participam, a fase, o chat, a convocação
  // de anexo, a situação da empresa na habilitação e a janela de intenção de
  // recurso. As horas aparecem como na tela de verdade: "dd/mm/aaaa hh:mm",
  // no horário de Brasília.

  const HORA_DE_BRASILIA = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  function hora(data) {
    return HORA_DE_BRASILIA.format(new Date(data)).replace(",", "");
  }

  function escapar(texto) {
    return String(texto)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  }

  function cabecalhoDoFornecedor(sessao) {
    return `<p>Fornecedor: EMPRESA ${formatar(sessao.cnpj)}</p><a href="/sair">Sair</a>`;
  }

  function telaDasParticipacoes(sessao) {
    const linhas = [...estado.compras]
      .filter(([, compra]) => compra.participantes.includes(sessao.cnpj))
      .map(
        ([id, compra]) =>
          `<li><a href="/sessao-publica/${id}">Pregão eletrônico ${compra.numero}</a></li>`,
      )
      .join("");

    estado.leituras.push("participacoes");

    return html(
      "Compras.gov.br",
      `<h1>Minhas participações</h1>${cabecalhoDoFornecedor(sessao)}<ul id="participacoes">${linhas}</ul>`,
    );
  }

  function telaDaCompra(id, compra, sessao, resultado = "") {
    estado.leituras.push(id);
    const paraMim = (mensagem) =>
      mensagem.para === null || mensagem.para === sessao.cnpj;
    const mensagens = compra.mensagens
      .filter(paraMim)
      .map(
        (mensagem) =>
          `<li class="mensagem" data-id="${mensagem.id}">
            <span class="autor">${escapar(mensagem.autor)}</span>
            <span class="hora">${hora(mensagem.em)}</span>
            ${mensagem.para ? `<span class="destino">Para: EMPRESA ${formatar(mensagem.para)}</span>` : ""}
            <p class="texto">${escapar(mensagem.texto)}</p></li>`,
      )
      .join("");
    const convocacao =
      compra.convocacao?.para === sessao.cnpj
        ? `<section id="convocacao" data-id="${compra.convocacao.id}">
          <h2>Convocação de anexo: ${escapar(compra.convocacao.assunto)}</h2>
          <p class="prazo">Prazo para envio: ${hora(compra.convocacao.prazo)}</p>
          <ul class="pedidos">${compra.convocacao.pedidos.map((pedido) => `<li>${escapar(pedido)}</li>`).join("")}</ul>
          <form method="post" action="/sessao-publica/${id}/anexos" enctype="multipart/form-data">
            <label for="anexos">Anexos</label><input id="anexos" type="file" name="anexos" multiple>
            <button type="submit">Enviar anexos</button></form></section>`
        : "";
    const recurso = compra.recurso
      ? `<section id="recurso">
          <h2>Intenção de recurso</h2>
          <p class="prazo">Prazo para manifestação: ${hora(compra.recurso.ate)}</p>
          <form method="post" action="/sessao-publica/${id}/intencao-de-recurso">
            <label for="motivo">Motivo</label><textarea id="motivo" name="motivo"></textarea>
            <button type="submit">Registrar intenção de recurso</button></form></section>`
      : "";
    // O campo de resposta só abre para a empresa que o pregoeiro selecionou
    // (FAQ do Pregão Eletrônico, fornecedor).
    const resposta =
      compra.respostaAbertaPara === sessao.cnpj
        ? `<form id="resposta-ao-pregoeiro" method="post" action="/sessao-publica/${id}/mensagem">
            <label for="mensagem-ao-pregoeiro">Mensagem ao pregoeiro</label><textarea id="mensagem-ao-pregoeiro" name="texto"></textarea>
            <button type="submit">Enviar mensagem</button></form>`
        : "";
    // A tabela de lances na fase de disputa (issue #93). Suposta até mapear
    // a sala de disputa (issue #114): por item, o melhor lance, o lance da
    // empresa, a posição dela e o valor final mínimo do lance automático,
    // que ela muda ali mesmo.
    const lances = (compra.lances[sessao.cnpj] ?? [])
      .map(
        (lance) => `<tr data-item="${lance.numero}">
          <td class="numero-do-item">${lance.numero}</td>
          <td class="melhor-lance">R$ ${lance.melhor}</td>
          <td class="meu-lance">R$ ${lance.meu}</td>
          <td class="posicao">${lance.posicao}º</td>
          <td class="valor-final-minimo">${lance.minimo ? `R$ ${lance.minimo}` : ""}</td>
          <td><form method="post" action="/sessao-publica/${id}/valor-final-minimo">
            <input type="hidden" name="numero_item" value="${lance.numero}">
            <label for="minimo_${lance.numero}">Valor final mínimo do item ${lance.numero}</label><input id="minimo_${lance.numero}" name="minimo">
            <button type="submit">Alterar valor final mínimo</button></form></td></tr>`,
      )
      .join("");
    const tabelaDeLances = lances
      ? `<table id="lances"><tr><th>Item</th><th>Melhor lance</th><th>Seu lance</th><th>Posição</th><th>Valor final mínimo</th><th></th></tr>${lances}</table>`
      : "";
    const situacao = compra.situacao[sessao.cnpj]
      ? `<dt>Situação do fornecedor</dt><dd id="situacao-do-fornecedor">${compra.situacao[sessao.cnpj]}</dd>`
      : "";

    return html(
      "Compras.gov.br",
      `<h1>Sessão pública: pregão eletrônico ${compra.numero}</h1>${cabecalhoDoFornecedor(sessao)}
      ${resultado}
      <dl><dt>Fase</dt><dd id="fase-da-compra">${compra.fase}</dd>${situacao}</dl>
      ${tabelaDeLances}${convocacao}${recurso}
      <section id="mensagens"><h2>Mensagens</h2><ol>${mensagens}</ol>${resposta}</section>`,
    );
  }

  // Os arquivos de um formulário multipart: só os nomes e os tamanhos.
  async function arquivosDoFormulario(request) {
    const partes = [];
    for await (const parte of request) partes.push(parte);
    const corpo = Buffer.concat(partes).toString("latin1");

    return [
      ...corpo.matchAll(/filename="([^"]+)"[\s\S]*?\r\n\r\n([\s\S]*?)\r\n--/g),
    ].map(([, nome, conteudo]) => ({ nome, tamanho: conteudo.length }));
  }

  function aviso(texto) {
    return `<p class="resultado-da-acao" role="status">${escapar(texto)}</p>`;
  }

  async function agirNaCompra(request, response, id, compra, acao) {
    const sessao = sessaoDe(request);
    const agora = Date.now();
    let resultado;

    if (acao === "/anexos") {
      const arquivos = await arquivosDoFormulario(request);
      const convocacao = compra.convocacao;

      if (!convocacao || convocacao.para !== sessao.cnpj) {
        resultado = aviso("Não há convocação de anexo aberta.");
      } else if (new Date(convocacao.prazo).getTime() < agora) {
        resultado = aviso("Prazo encerrado para o envio de anexos.");
      } else {
        estado.anexos.push({ compra: id, cnpj: sessao.cnpj, arquivos });
        resultado = aviso("Anexos enviados com sucesso.");
      }
    } else if (acao === "/intencao-de-recurso") {
      const { motivo } = await lerFormulario(request);

      if (!compra.recurso || new Date(compra.recurso.ate).getTime() < agora) {
        resultado = aviso("Prazo encerrado para a intenção de recurso.");
      } else {
        estado.intencoes.push({ compra: id, cnpj: sessao.cnpj, motivo });
        resultado = aviso("Intenção de recurso registrada com sucesso.");
      }
    } else if (acao === "/valor-final-minimo") {
      const { numero_item: numero, minimo } = await lerFormulario(request);
      const lance = (compra.lances[sessao.cnpj] ?? []).find(
        (cada) => String(cada.numero) === numero,
      );
      const emNumero = (texto) =>
        Number(texto.replaceAll(".", "").replace(",", "."));

      if (!lance) {
        resultado = aviso("Item não encontrado na disputa.");
      } else if (emNumero(minimo) > emNumero(lance.meu)) {
        resultado = aviso(
          "O valor final mínimo não pode ser maior que o seu último lance.",
        );
      } else {
        lance.minimo = minimo;
        estado.minimosAlterados.push({
          compra: id,
          cnpj: sessao.cnpj,
          numero: lance.numero,
          minimo,
        });
        resultado = aviso("Valor final mínimo alterado com sucesso.");
      }
    } else if (acao === "/mensagem") {
      const { texto } = await lerFormulario(request);

      if (compra.respostaAbertaPara !== sessao.cnpj) {
        resultado = aviso("O campo de resposta não está habilitado.");
      } else {
        estado.respostas.push({ compra: id, cnpj: sessao.cnpj, texto });
        resultado = aviso("Mensagem enviada com sucesso.");
      }
    } else {
      return responder(
        response,
        404,
        html("Compras.gov.br", "<p>Não achei.</p>"),
      );
    }

    return responder(
      response,
      200,
      telaDaCompra(id, compra, sessao, resultado),
    );
  }

  // --- Cadastrar propostas (issue #90) -------------------------------------
  //
  // Do mapeamento (docs/compras-gov-telas, 23, 24 e 27): o #usuarioAtual
  // com a empresa no cabeçalho, o bloco "Termo/declarações" com a caixa
  // data-test="btn-aceitar-declaracoes" (os campos só abrem depois do
  // aceite), a declaração de ME/EPP e cada item com data-test="situacao-item",
  // "Proposta não cadastrada" e a seta data-test="btn-expandir-proposta".
  //
  // Suposto, até mapear a tela depois do aceite (issue #114): o valor
  // unitário, a marca e o valor final mínimo do lance automático (IN
  // SEGES/ME 73/2022, art. 19, II; issue #92) dentro do item expandido, os anexos da proposta e um
  // botão só, "Salvar propostas", que guarda tudo de uma vez.

  function enviadaPor(id, cnpj) {
    return estado.propostas.findLast(
      (proposta) => proposta.compra === id && proposta.cnpj === cnpj,
    );
  }

  function telaDoCadastroDePropostas(id, compra, sessao, resultado = "") {
    const enviada = enviadaPor(id, sessao.cnpj);
    // Já enviada: o Termo vem aceito e os campos, abertos e preenchidos.
    const fechado = enviada ? "" : " disabled";
    const cabecalho = `<header><div id="usuarioAtual"><p class="cpf-na-tela">${formatarCpf(estado.cpf)} - FULANO</p>
        <p>${formatar(sessao.cnpj)} - EMPRESA</p></div><a href="/sair">Sair</a></header>`;

    // Suposto (issue #114): depois da abertura da sessão, a tela não deixa
    // mais cadastrar nem alterar.
    if (compra.cadastroEncerrado) {
      return html(
        "Compras.gov.br",
        `${cabecalho}<h1>Cadastrar propostas</h1><p>Pregão eletrônico ${compra.numero}</p>
        <p class="aviso-da-compra">O prazo para cadastro e alteração de propostas foi encerrado.</p>`,
      );
    }
    const itens = compra.itens
      .map((item) => {
        const cadastrado = enviada?.itens.find(
          (proposto) => proposto.numero === item.numero,
        );
        const situacao = cadastrado
          ? `<span data-test="situacao-item">Proposta cadastrada</span>
            <span data-test="valor-proposta-item">R$ ${escapar(cadastrado.valor)}</span>
            <span data-test="marca-proposta-item">${escapar(cadastrado.marca)}</span>
            <span data-test="valor-final-minimo-item">${cadastrado.minimo ? `R$ ${escapar(cadastrado.minimo)}` : ""}</span>`
          : `<span data-test="situacao-item">Proposta não cadastrada</span>`;

        const valor = cadastrado ? ` value="${escapar(cadastrado.valor)}"` : "";
        const marca = cadastrado ? ` value="${escapar(cadastrado.marca)}"` : "";
        const minimo = cadastrado?.minimo
          ? ` value="${escapar(cadastrado.minimo)}"`
          : "";

        return `<div class="item-da-compra" data-item="${item.numero}">
          <span class="numero-do-item">${item.numero}</span> <span>${escapar(item.descricao)}</span>
          ${situacao}
          <button type="button" data-test="btn-expandir-proposta" aria-label="Expandir o item ${item.numero}"
            onclick="this.nextElementSibling.hidden = !this.nextElementSibling.hidden">v</button>
          <div class="proposta-do-item" hidden>
            <label for="valor_${item.numero}">Valor unitário</label><input id="valor_${item.numero}" name="valor_${item.numero}"${valor}${fechado}>
            <label for="marca_${item.numero}">Marca</label><input id="marca_${item.numero}" name="marca_${item.numero}"${marca}${fechado}>
            <label for="minimo_${item.numero}">Valor final mínimo (lance automático)</label><input id="minimo_${item.numero}" name="minimo_${item.numero}"${minimo}${fechado}>
          </div></div>`;
      })
      .join("");

    return html(
      "Compras.gov.br",
      `${cabecalho}
      <h1>Cadastrar propostas</h1><p>Pregão eletrônico ${compra.numero}</p>
      ${resultado}
      <form method="post" action="/cadastro-propostas?compra=${id}" enctype="multipart/form-data">
        <label>Termo/declarações</label>
        <div>É necessário o aceite do termo e a escolha do enquadramento adequado da(s) declaração(ões) abaixo para iniciar o cadastramento das propostas.</div>
        <p-checkbox data-test="btn-aceitar-declaracoes"><input type="checkbox" name="termo" value="sim" aria-label="Termo de Aceitação"${enviada ? " checked" : ""}
          onchange="for (const campo of document.querySelectorAll('[disabled]')) campo.disabled = !this.checked;"></p-checkbox>
        <a>Termo de Aceitação.</a><span>Declaro que cumpro e estou ciente de todas as declarações contidas no termo de aceitação.</span>
        <fieldset data-test="declaracao-me-epp"><legend>Declaração para fornecedores ME/EPP e equiparados</legend>
          <label><input type="radio" name="me_epp" value="sim"${enviada?.meEpp ? " checked" : ""}${fechado}> Sou ME/EPP ou equiparado</label>
          <label><input type="radio" name="me_epp" value="nao"${enviada && !enviada.meEpp ? " checked" : ""}${fechado}> Não sou ME/EPP</label></fieldset>
        <div>Itens</div>${itens}
        <label for="anexos">Anexos da proposta</label><input id="anexos" type="file" name="anexos" multiple${fechado}>
        <button type="submit"${fechado}>Salvar propostas</button>
      </form>`,
    );
  }

  // Os campos e os arquivos de um formulário multipart.
  async function formularioMultipart(request) {
    const partes = [];
    for await (const parte of request) partes.push(parte);
    const corpo = Buffer.concat(partes).toString("latin1");
    const campos = {};
    const arquivos = [];

    for (const [, nome, arquivo, conteudo] of corpo.matchAll(
      /name="([^"]+)"(?:; filename="([^"]*)")?[^\r]*\r\n(?:[^\r]+\r\n)*\r\n([\s\S]*?)\r\n--/g,
    )) {
      if (arquivo === undefined) {
        campos[nome] = Buffer.from(conteudo, "latin1").toString("utf8");
      } else if (arquivo) {
        arquivos.push({ nome: arquivo, tamanho: conteudo.length });
      }
    }

    return { campos, arquivos };
  }

  async function salvarPropostas(request, response, id, compra, sessao) {
    const { campos, arquivos } = await formularioMultipart(request);
    let resultado;
    estado.salvamentosDeProposta++;

    if (compra.cadastroEncerrado) {
      resultado = aviso(
        "O prazo para cadastro e alteração de propostas foi encerrado.",
      );
    } else if (estado.falharAoSalvarProposta) {
      resultado = `<p class="resultado-da-acao" role="alert">Erro inesperado. Tente novamente.</p>`;
    } else if (campos.termo !== "sim" || !campos.me_epp) {
      resultado = aviso(
        "É necessário o aceite do termo e a escolha do enquadramento.",
      );
    } else {
      const itens = compra.itens
        .filter((item) => campos[`valor_${item.numero}`])
        .map((item, indice) => ({
          numero: item.numero,
          valor:
            estado.trocarValorDaProposta && indice === 0
              ? "1,00"
              : campos[`valor_${item.numero}`],
          marca: campos[`marca_${item.numero}`] ?? "",
          // Em branco: sem lance automático no item (issue #92).
          minimo:
            estado.trocarMinimoDaProposta && indice === 0
              ? "1,00"
              : (campos[`minimo_${item.numero}`] ?? ""),
        }));

      estado.propostas.push({
        compra: id,
        cnpj: sessao.cnpj,
        termo: true,
        meEpp: campos.me_epp === "sim",
        itens,
        anexos: arquivos,
      });
      resultado = aviso("Propostas cadastradas com sucesso.");
    }

    return responder(
      response,
      200,
      telaDoCadastroDePropostas(id, compra, sessao, resultado),
    );
  }

  function sessaoDe(request) {
    const sessao = estado.sessoes.get(cookies(request).sessao_compras);

    return sessao?.valida ? sessao : null;
  }

  const compras = http.createServer(async (request, response) => {
    const url = new URL(request.url, urlDoCompras);
    const sessao = sessaoDe(request);

    if (url.pathname === "/entrada") {
      if (sessao?.cnpj) return redirecionar(response, "/area");

      // Como o loginPortal.asp de verdade (docs/compras-gov-telas, 06 e
      // 07): um cartão por perfil, e o "Entrar com Gov.br" só aparece
      // depois de abrir o cartão do Fornecedor Brasileiro.
      return responder(
        response,
        200,
        html(
          "Compras.gov.br",
          `<h1>Acesse sua Conta</h1><p>Selecione o perfil desejado.</p>
          <div class="perfil"><a href="#" onclick="document.getElementById('brasileiro').hidden = false; return false;">Fornecedor Brasileiro</a>
            <div id="brasileiro" hidden><a href="#">Ajuda</a> <a href="${urlDoGovbr}/login">Entrar com Gov.br</a></div></div>
          <div class="perfil"><a href="#">Fornecedor Estrangeiro</a></div>
          <div class="perfil"><a href="#">Governo</a></div>`,
        ),
      );
    }

    if (url.pathname === "/retorno") {
      const ticket = url.searchParams.get("ticket");
      const nova = estado.sessoes.get(ticket);

      if (!nova) return redirecionar(response, "/entrada");

      // Como o ajudaSicaf.asp de verdade (docs/compras-gov-telas, 09).
      if (estado.semAcessoDeFornecedor) {
        return responder(
          response,
          200,
          html(
            "Compras.gov.br",
            `<p>Prezado Usuário.</p>
            <p>Caso a sua Empresa já esteja credenciada para fornecer para o Governo, e você não consegue acessar o Compras.gov.br, entre em contato com o seu Usuário Administrador.</p>
            <p>Caso a sua Empresa ainda não esteja credenciada para fornecer para o Governo, acesse o SICAF e realize seu credenciamento.</p>
            <button type="button">Voltar</button> <button type="button">Credencie-se aqui</button>`,
          ),
        );
      }

      nova.valida = true;
      // Cookie de sessão: some quando o navegador fecha.
      const cabecalhos = {
        "set-cookie": `sessao_compras=${ticket}; Path=/; HttpOnly`,
      };

      if (estado.cnpjs.length === 1) {
        nova.cnpj = estado.cnpjs[0];

        return redirecionar(response, "/area", cabecalhos);
      }

      return redirecionar(response, "/escolher", cabecalhos);
    }

    if (url.pathname === "/escolher" && sessao) {
      const opcoes = estado.cnpjs
        .map(
          (cnpj) =>
            `<li><a href="/representar?cnpj=${cnpj}">EMPRESA ${formatar(cnpj)}</a></li>`,
        )
        .join("");

      return responder(
        response,
        200,
        html(
          "Compras.gov.br",
          `<h1>Selecione o fornecedor</h1><ul>${opcoes}</ul><a href="/sair">Sair</a>`,
        ),
      );
    }

    if (url.pathname === "/representar" && sessao) {
      sessao.cnpj = url.searchParams.get("cnpj");

      return redirecionar(response, "/area");
    }

    // Como o intro.htm de verdade (docs/compras-gov-telas, 15 a 18): uma
    // página de frames. A empresa, o CPF de quem entrou e o Sair ficam no
    // frame do cabeçalho; a página de cima não tem texto nenhum.
    if (url.pathname === "/area") {
      if (!sessao?.cnpj) return redirecionar(response, "/entrada");

      return responder(
        response,
        200,
        `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Compras.gov.br</title></head>
        <frameset rows="200,*"><frame name="cabecalho" src="/area/cabecalho"><frame name="principal" src="/area/principal"></frameset></html>`,
      );
    }

    if (url.pathname === "/area/cabecalho" && sessao?.cnpj) {
      return responder(
        response,
        200,
        html(
          "Compras.gov.br",
          `<p>Área de Trabalho do Fornecedor Brasileiro</p>
          <p>${formatar(sessao.cnpj)} - EMPRESA</p>
          <p class="cpf-na-tela">Usuário: ${formatarCpf(estado.cpf)} - FULANO</p>
          <nav><a href="#">Dados Cadastrais</a> <a href="#">Compras</a> <a href="/sair" target="_top">Sair</a></nav>`,
        ),
      );
    }

    if (url.pathname === "/area/principal" && sessao?.cnpj) {
      return responder(
        response,
        200,
        html("Compras.gov.br", "<h1>Seus Dados Cadastrais</h1>"),
      );
    }

    if (url.pathname === "/cadastro-propostas") {
      if (!sessao?.cnpj) return redirecionar(response, "/entrada");

      const id = url.searchParams.get("compra");
      const compra = estado.compras.get(id);

      if (!compra) {
        return responder(
          response,
          404,
          html("Compras.gov.br", "<p>Compra não encontrada.</p>"),
        );
      }

      if (request.method === "POST") {
        return salvarPropostas(request, response, id, compra, sessao);
      }

      return responder(
        response,
        200,
        telaDoCadastroDePropostas(id, compra, sessao),
      );
    }

    if (url.pathname.startsWith("/sessao-publica") && !sessao?.cnpj) {
      return redirecionar(response, "/entrada");
    }

    if (url.pathname === "/sessao-publica/participacoes") {
      return responder(response, 200, telaDasParticipacoes(sessao));
    }

    const daCompra = url.pathname.match(
      /^\/sessao-publica\/(\d{17})(\/[a-z-]+)?$/,
    );
    const compra = daCompra && estado.compras.get(daCompra[1]);

    if (compra && !compra.participantes.includes(sessao.cnpj)) {
      return responder(
        response,
        403,
        html("Compras.gov.br", "<p>Sem acesso.</p>"),
      );
    }

    if (compra && !daCompra[2]) {
      return responder(
        response,
        200,
        telaDaCompra(daCompra[1], compra, sessao),
      );
    }

    if (compra && request.method === "POST") {
      return agirNaCompra(request, response, daCompra[1], compra, daCompra[2]);
    }

    return responder(
      response,
      404,
      html("Compras.gov.br", "<p>Não achei.</p>"),
    );
  });

  urlDoGovbr = `http://127.0.0.1:${await ouvir(govbr)}`;
  urlDoCompras = `http://127.0.0.1:${await ouvir(compras)}`;

  return {
    estado,
    govbr: urlDoGovbr,
    entrada: `${urlDoCompras}/entrada`,
    participacoes: `${urlDoCompras}/sessao-publica/participacoes`,
    cadastroDePropostas: `${urlDoCompras}/cadastro-propostas`,
    // A pessoa aprova no celular todos os pedidos abertos.
    aprovar() {
      for (const pedido of estado.pedidos) estado.aprovadas.add(pedido);
    },
    resolverCaptcha() {
      estado.captcha = false;
    },
    derrubarSessoes() {
      estado.sessoes.clear();
    },
    // Uma compra em que `participantes` mandaram proposta. A fase começa
    // como "Divulgada"; o teste muda o resto direto no objeto devolvido:
    // fase, situacao[cnpj], convocacao, recurso, ou com pregoeiroDiz.
    // `itens`: [{ numero, descricao }], para o Cadastrar propostas.
    abrirCompra(id, { participantes = [], numero = "90001/2026", itens = [] }) {
      const compra = {
        numero,
        participantes,
        itens,
        fase: "Divulgada",
        situacao: {},
        mensagens: [],
        respostaAbertaPara: null,
        convocacao: null,
        recurso: null,
        // Depois da abertura, o Cadastrar propostas fecha (issue #91).
        cadastroEncerrado: false,
        // Os lances por CNPJ, na fase de disputa (issue #93): [{ numero,
        // melhor, meu, posicao, minimo }], com os valores como na tela
        // ("1.100,25").
        lances: {},
      };
      estado.compras.set(id, compra);

      return compra;
    },
    // O pregoeiro escreve no chat; `para` é o CNPJ (só ele vê, e o campo
    // de resposta abre para ele e fecha para o anterior), ou null para
    // todos (ninguém responde).
    pregoeiroDiz(id, texto, { para = null, em = new Date() } = {}) {
      const compra = estado.compras.get(id);
      compra.respostaAbertaPara = para;
      compra.mensagens.push({
        id: `m${compra.mensagens.length + 1}`,
        autor: "Pregoeiro",
        texto,
        em: new Date(em).toISOString(),
        para,
      });
    },
    fechar() {
      govbr.closeAllConnections();
      compras.closeAllConnections();

      return Promise.all([
        new Promise((resolve) => govbr.close(resolve)),
        new Promise((resolve) => compras.close(resolve)),
      ]);
    },
  };
}

module.exports = { criarPlataformaSimulada };
