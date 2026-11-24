import { execSync } from "node:child_process";
import { renderToStaticMarkup } from "react-dom/server";
import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import { getServerSideProps } from "pages/documentos/index.js";
import ComoObter, {
  getStaticPaths,
  getStaticProps,
} from "pages/documentos/como-obter/[tipo].js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const CNPJ = "26546841000192";
const TELEFONE = "+5500000000801";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [TELEFONE],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
}

beforeEach(limpar);
afterAll(limpar);

async function entrar({ comEmpresa = true } = {}) {
  const conta = await usuario.entrarComTelefone(TELEFONE);
  const { token } = await sessao.criar(conta.id);

  if (comEmpresa) {
    await empresaModel.salvar(empresaModel.converter(ativa));
    await usuario.escolherEmpresa(conta.id, CNPJ);
  }

  return { conta, req: { cookies: { shoyu_sessao: token } } };
}

function renderizar(elemento) {
  return renderToStaticMarkup(elemento).replace(/<!-- -->/g, "");
}

describe("/documentos", () => {
  // A gestão dos documentos mora no painel (/app#documentos).
  test("quem entrou vai para a aba Documentos do painel", async () => {
    const { req } = await entrar();

    expect(await getServerSideProps({ req })).toEqual({
      redirect: { destination: "/app#documentos", permanent: false },
    });
  });

  test("mesmo sem empresa escolhida: o painel pede o CNPJ", async () => {
    const { req } = await entrar({ comEmpresa: false });

    expect(await getServerSideProps({ req })).toEqual({
      redirect: { destination: "/app#documentos", permanent: false },
    });
  });

  test("quem não entrou vai para o login", async () => {
    const resultado = await getServerSideProps({ req: { cookies: {} } });

    expect(resultado).toEqual({
      redirect: { destination: "/entrar", permanent: false },
    });
  });
});

describe("/documentos/como-obter/[tipo]", () => {
  test("uma página para cada documento que tem passo a passo", async () => {
    const { paths, fallback } = await getStaticPaths();
    const tipos = paths.map(({ params }) => params.tipo);

    expect(fallback).toBe(false);
    expect(tipos).toContain("contrato_social");
    expect(tipos).toContain("certidao_estadual");
    // Esses têm site oficial: o botão vai direto para lá.
    expect(tipos).not.toContain("certidao_federal");
  });

  test("o passo a passo, numerado, no visual do Shoyu e com volta para o painel", async () => {
    const { props } = await getStaticProps({
      params: { tipo: "contrato_social" },
    });
    const pagina = renderizar(<ComoObter {...props} />);

    expect(pagina).toContain(
      "<h1>Como obter: Contrato social, estatuto ou CCMEI</h1>",
    );
    expect(pagina).toMatch(/<ol class="passos">\s*<li>/);
    expect(pagina).toContain("Junta Comercial");
    expect(pagina).toContain('class="logo-anim"');
    expect(pagina).toContain('href="/app#documentos"');
    expect(pagina).not.toContain('href="/documentos"');
  });

  test("tipo que não está na lista: 404", async () => {
    expect(await getStaticProps({ params: { tipo: "passaporte" } })).toEqual({
      notFound: true,
    });
  });
});
