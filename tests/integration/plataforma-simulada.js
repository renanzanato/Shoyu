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
// - aprovar(): a pessoa aprova no celular.
// - derrubarSessoes(): o Compras.gov.br derruba todos os logins.
// O que o teste confere:
// - pedidosDeSegundoFator, dispositivosConfiaveis, preenchimentos (cada
//   tela que recebeu um campo).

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
    pedidosDeSegundoFator: 0,
    dispositivosConfiaveis: 0,
    preenchimentos: [],
    pedidos: new Set(),
    aprovadas: new Set(),
    confiaveis: new Set(),
    sessoes: new Map(),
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

  function sessaoDe(request) {
    const sessao = estado.sessoes.get(cookies(request).sessao_compras);

    return sessao?.valida ? sessao : null;
  }

  const compras = http.createServer(async (request, response) => {
    const url = new URL(request.url, urlDoCompras);
    const sessao = sessaoDe(request);

    if (url.pathname === "/entrada") {
      if (sessao?.cnpj) return redirecionar(response, "/area");

      return responder(
        response,
        200,
        html(
          "Compras.gov.br",
          `<h1>Área do fornecedor</h1><a href="${urlDoGovbr}/login">Entrar com gov.br</a>`,
        ),
      );
    }

    if (url.pathname === "/retorno") {
      const ticket = url.searchParams.get("ticket");
      const nova = estado.sessoes.get(ticket);

      if (!nova) return redirecionar(response, "/entrada");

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

    if (url.pathname === "/area") {
      if (!sessao?.cnpj) return redirecionar(response, "/entrada");

      return responder(
        response,
        200,
        html(
          "Compras.gov.br",
          `<h1>Área do fornecedor</h1><p>Fornecedor: EMPRESA ${formatar(sessao.cnpj)}</p><a href="/sair">Sair</a>`,
        ),
      );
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
