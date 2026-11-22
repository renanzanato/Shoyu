import { execSync } from "node:child_process";
import { renderToStaticMarkup } from "react-dom/server";
import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import documentosDaEmpresa from "models/documentos-da-empresa.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import Documentos, { getServerSideProps } from "pages/documentos/index.js";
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
  test("quem não entrou vai para o login", async () => {
    const resultado = await getServerSideProps({ req: { cookies: {} } });

    expect(resultado).toEqual({
      redirect: { destination: "/entrar", permanent: false },
    });
  });

  test("sem empresa escolhida: pede para escolher", async () => {
    const { req } = await entrar({ comEmpresa: false });

    const { props } = await getServerSideProps({ req });
    const pagina = renderizar(<Documentos {...props} />);

    expect(props.empresa).toBeNull();
    expect(pagina).toMatch(/Escolha a sua empresa/);
    expect(pagina).toContain('href="/"');
  });

  test("a empresa, o resumo e a lista com a situação de hoje", async () => {
    const { conta, req } = await entrar();
    const { empresa } = await usuario.empresaDoUsuario(conta.id);
    await documentosDaEmpresa.enviar(conta.id, empresa.id, {
      tipo: "balanco",
      arquivo: Buffer.from("%PDF-1.4 balanco"),
      nome: "balanco.pdf",
    });

    const { props } = await getServerSideProps({ req });
    const pagina = renderizar(<Documentos {...props} />);

    expect(pagina).toContain("<h1>Documentos da empresa</h1>");
    expect(pagina).toContain(ativa.razao_social);
    expect(pagina).toContain(
      "1 válido, 0 vencem em breve, 0 vencidos, 8 faltando",
    );
    expect(pagina).toContain("Balanço patrimonial");
    expect(pagina).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  test("certidões regulares consultadas pelo Shoyu contam como documentos válidos", async () => {
    const { req } = await entrar();
    await database.query({
      text: `
        INSERT INTO certidoes
          (cnpj, documento, code, regular, tipo, validade, consultada_em)
        VALUES
          ($1, 'certidao_federal', 200, true, 'negativa', '2099-12-31', now()),
          ($1, 'certidao_fgts', 200, true, 'negativa', '2099-12-31', now()),
          ($1, 'certidao_trabalhista', 200, true, 'negativa', '2099-12-31', now());
      `,
      values: [CNPJ],
    });

    const { props } = await getServerSideProps({ req });
    const pagina = renderizar(<Documentos {...props} />);

    expect(pagina).toContain(
      "3 válidos, 0 vencem em breve, 0 vencidos, 6 faltando",
    );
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

  test("o passo a passo, numerado, e a volta para os documentos", async () => {
    const { props } = await getStaticProps({
      params: { tipo: "contrato_social" },
    });
    const pagina = renderizar(<ComoObter {...props} />);

    expect(pagina).toContain("Como obter: Contrato social, estatuto ou CCMEI");
    expect(pagina).toMatch(/<ol[^>]*>\s*<li>/);
    expect(pagina).toContain("Junta Comercial");
    expect(pagina).toContain('href="/documentos"');
  });

  test("tipo que não está na lista: 404", async () => {
    expect(await getStaticProps({ params: { tipo: "passaporte" } })).toEqual({
      notFound: true,
    });
  });
});
