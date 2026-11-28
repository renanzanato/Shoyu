import { renderToStaticMarkup } from "react-dom/server";
import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import MontarProposta, {
  getServerSideProps,
} from "pages/editais/[id]/proposta.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";
import { semear } from "tests/semear-edital.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";
import editalDaDispensa from "tests/fixtures/pncp/edital-46634044000174-2024-166.json";
import itensDaDispensa from "tests/fixtures/pncp/itens-46634044000174-2024-166.json";

const CNPJ = "26546841000192";
const TELEFONE = "+5500000000721";
const NUMERO = "teste-pagina-proposta-1";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [TELEFONE],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp = $1;",
    values: [NUMERO],
  });
}

beforeEach(limpar);
afterAll(limpar);

async function entrar({ comEmpresa = true } = {}) {
  const conta = await usuario.entrarComTelefone(TELEFONE);
  const { token } = await sessao.criar(conta.id);

  if (comEmpresa) {
    await empresaModel.salvar(await empresaDaReceita(ativa));
    await empresaDoUsuario.confirmar(conta.id, CNPJ);
  }

  return { cookies: { shoyu_sessao: token } };
}

async function semearEdital() {
  const { id } = await semear(
    { ...editalDaDispensa, numeroControlePNCP: NUMERO },
    { itens: itensDaDispensa },
  );

  return id;
}

test("quem não entrou vai para o login", async () => {
  const id = await semearEdital();

  expect(
    await getServerSideProps({ params: { id }, req: { cookies: {} } }),
  ).toEqual({ redirect: { destination: "/entrar", permanent: false } });
});

test("sem empresa escolhida: o painel pede o CNPJ", async () => {
  const id = await semearEdital();
  const req = await entrar({ comEmpresa: false });

  expect(await getServerSideProps({ params: { id }, req })).toEqual({
    redirect: { destination: "/app#inicio", permanent: false },
  });
});

test("edital inexistente: 404", async () => {
  const req = await entrar();

  expect(
    await getServerSideProps({
      params: { id: "00000000-0000-0000-0000-000000000000" },
      req,
    }),
  ).toEqual({ notFound: true });
});

test("a proposta e as declarações saem com a empresa, o órgão e os itens", async () => {
  const id = await semearEdital();
  const req = await entrar();

  const { props } = await getServerSideProps({ params: { id }, req });
  const html = renderToStaticMarkup(<MontarProposta {...props} />).replace(
    /<!-- -->/g,
    "",
  );

  expect(props.empresa.cnpj).toBe(CNPJ);
  expect(props.edital.itens).toHaveLength(itensDaDispensa.length);
  expect(html).toContain(props.empresa.razao_social);
  expect(html).toContain(editalDaDispensa.orgaoEntidade.razaoSocial);
  expect(html).toContain(itensDaDispensa[0].descricao);
  expect(html).toContain("Proposta de preço");
  expect(html).toContain("Declaração de inexistência de fatos impeditivos");
  expect(html).toContain("Baixar documentos da empresa (ZIP)");
});
