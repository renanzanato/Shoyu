import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { renderToStaticMarkup } from "react-dom/server";
import database from "infra/database.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import Home, { getServerSideProps } from "pages/index.js";
import Redirecionar, {
  getServerSideProps as prototipoDaHome,
} from "pages/prototipo/index.js";

// Precisa do banco no ar (npm run services:up). Os dois testes que pedem a
// página por HTTP precisam também do servidor (npm run dev).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const TELEFONE = "+5500000000910";
const URL_DA_PAGINA = "http://localhost:3000/";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [TELEFONE],
  });
}

beforeEach(limpar);
afterAll(limpar);

async function requisicaoDeQuemEntrou() {
  const conta = await usuario.entrarComTelefone(TELEFONE);
  const { token } = await sessao.criar(conta.id);

  return { req: { cookies: { shoyu_sessao: token } } };
}

function html(elemento) {
  return renderToStaticMarkup(elemento).replace(/<!-- -->/g, "");
}

async function homeDe(contexto) {
  const resultado = await getServerSideProps(contexto);

  return { resultado, pagina: html(<Home {...resultado.props} />) };
}

const VISITANTE = { req: { cookies: {} } };

describe("/ no servidor", () => {
  test("visitante: a Home, sem redirecionar", async () => {
    const { resultado } = await homeDe(VISITANTE);

    expect(resultado).toEqual({ props: { logado: false } });
  });

  test("quem já entrou continua na Home, sem ser mandado para o /app", async () => {
    const { resultado } = await homeDe(await requisicaoDeQuemEntrou());

    expect(resultado).toEqual({ props: { logado: true } });
  });

  test("sessão inválida conta como visitante", async () => {
    const { resultado } = await homeDe({
      req: { cookies: { shoyu_sessao: "nao-existe" } },
    });

    expect(resultado.props.logado).toBe(false);
  });
});

describe("cabeçalho", () => {
  test("visitante: Entrar e Criar conta", async () => {
    const { pagina } = await homeDe(VISITANTE);

    expect(pagina).toMatch(/<header[\s\S]*href="\/entrar"[\s\S]*<\/header>/);
    expect(pagina).toMatch(/<header[\s\S]*href="\/cadastro"[\s\S]*<\/header>/);
    expect(pagina).not.toContain("Ir para o painel");
  });

  test("quem já entrou: Ir para o painel, apontando para o /app", async () => {
    const { pagina } = await homeDe(await requisicaoDeQuemEntrou());
    const [cabecalho] = pagina.match(/<header[\s\S]*?<\/header>/);

    expect(cabecalho).toMatch(/href="\/app"[^>]*>Ir para o painel</);
    expect(cabecalho).not.toContain('href="/entrar"');
  });
});

describe("a consulta por CNPJ", () => {
  test("o campo aceita CNPJ alfanumérico", async () => {
    const { pagina } = await homeDe(VISITANTE);

    expect(pagina).toMatch(/<input[^>]+id="iCnpj"/);
    expect(pagina).toContain("Ver oportunidades");
    // Sem teclado só de números: o CNPJ alfanumérico tem letras.
    expect(pagina).not.toMatch(/inputmode="numeric"/i);
    expect(pagina).toMatch(/<input[^>]+maxLength="18"/i);
  });

  test("diz que a prévia mostra até 3 Oportunidades e o resto fica no painel", async () => {
    const { pagina } = await homeDe(VISITANTE);

    expect(pagina).toContain("até 3 oportunidades");
  });
});

describe("sem nada simulado da Camada 2", () => {
  test.each([
    ["visitante", () => VISITANTE],
    ["quem já entrou", requisicaoDeQuemEntrou],
  ])("%s", async (_, contexto) => {
    const { pagina } = await homeDe(await contexto());

    // Planos pagos e vagas de fundador.
    expect(pagina).not.toMatch(/planos/i);
    expect(pagina).not.toMatch(/fundador/i);
    expect(pagina).not.toContain("Preço");
    expect(pagina).not.toContain('role="progressbar"');
    // Captação de lead no WhatsApp e promessa de envio pelo WhatsApp.
    expect(pagina).not.toContain('id="fLead"');
    expect(pagina).not.toMatch(/WhatsApp/);
    // Chance de vencer e limite de consultas no navegador.
    expect(pagina).not.toMatch(/chance/i);
    expect(pagina).not.toMatch(/consulta por CNPJ por mês/i);
    // Banner de rascunho, dados de exemplo e links quebrados.
    expect(pagina).not.toMatch(/rascunho|dados de exemplo/i);
    expect(pagina).not.toContain('href="#"');
    expect(pagina).not.toContain("/prototipo");
    // "o Shoyu", nunca "a Shoyu".
    expect(pagina).not.toMatch(/\ba Shoyu\b/i);
    expect(pagina).toMatch(/\bo Shoyu\b/i);
  });

  test("sem emoji no código da Home", () => {
    // Pictogramas, símbolos e o seletor de variação que vira emoji.
    const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;

    for (const arquivo of [
      "pages/index.js",
      "components/Landing.js",
      "models/previa-da-home.js",
    ]) {
      const conteudo = fs.readFileSync(
        path.join(process.cwd(), arquivo),
        "utf8",
      );

      expect({ arquivo, temEmoji: EMOJI.test(conteudo) }).toEqual({
        arquivo,
        temEmoji: false,
      });
    }
  });

  test("o código da Home não usa localStorage", () => {
    for (const arquivo of [
      "pages/index.js",
      "components/Landing.js",
      "models/previa-da-home.js",
    ]) {
      const conteudo = fs.readFileSync(
        path.join(process.cwd(), arquivo),
        "utf8",
      );

      expect({ arquivo, usa: /localStorage/.test(conteudo) }).toEqual({
        arquivo,
        usa: false,
      });
    }
  });
});

describe("pelo servidor de verdade", () => {
  test("a Home carrega com o visual novo e funciona no celular", async () => {
    const resposta = await fetch(URL_DA_PAGINA);
    const pagina = await resposta.text();

    expect(resposta.status).toBe(200);
    expect(pagina).toMatch(/<title[^>]*>Shoyu · [^<]+<\/title>/);
    expect(pagina).toContain('href="/css/landing.css"');
    expect(pagina).toMatch(
      /<meta name="viewport" content="width=device-width, initial-scale=1"[^>]*>/,
    );
  });

  test("as rotas que a Home chama respondem", async () => {
    // CNPJ inválido não chega na Receita: a rota responde na hora.
    const cadastro = await fetch("http://localhost:3000/api/v1/empresas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cnpj: "11111111111111" }),
    });

    expect(cadastro.status).toBe(400);
    expect((await cadastro.json()).erro).toContain("inválido");

    const oportunidades = await fetch(
      "http://localhost:3000/api/v1/empresas/11111111111111/oportunidades?por_pagina=3",
    );

    expect(oportunidades.status).toBe(400);
  });
});

describe("/prototipo", () => {
  test("leva para a Home", () => {
    expect(prototipoDaHome()).toEqual({
      redirect: { destination: "/", permanent: false },
    });
    expect(html(<Redirecionar />)).toBe("");
  });
});
