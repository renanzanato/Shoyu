import { renderToStaticMarkup } from "react-dom/server";
import database from "infra/database.js";
import configuracoesDaEmpresa from "models/configuracoes-da-empresa.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import rascunhoDaProposta from "models/rascunho-da-proposta.js";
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

  return { conta, cookies: { shoyu_sessao: token } };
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

// O HTML da página de proposta do edital, como quem entrou vê.
async function pagina(id, req) {
  const { props } = await getServerSideProps({ params: { id }, req });

  return renderToStaticMarkup(<MontarProposta {...props} />).replace(
    /<!-- -->/g,
    "",
  );
}

test("abre com o endereço, o representante e o banco das Configurações (#53)", async () => {
  const id = await semearEdital();
  const req = await entrar();
  await configuracoesDaEmpresa.guardar(req.conta.id, {
    endereco: {
      logradouro: "Rua das Flores",
      numero: "123",
      bairro: "Centro",
      cep: "01310100",
    },
    representante: { nome: "Maria da Silva", cpf: "52998224725" },
    banco: { banco: "001", agencia: "1234-5", conta: "98765-0" },
  });

  const html = await pagina(id, req);

  // Preenchidos, mas a pessoa ainda pode mudar nesta proposta.
  expect(html).toContain('value="Rua das Flores, 123, Centro, CEP 01310-100"');
  expect(html).toContain('value="Maria da Silva"');
  expect(html).toContain('value="529.982.247-25"');
  expect(html).toContain('value="Banco 001, agência 1234-5, conta 98765-0"');
});

test("sem Configurações, os campos vêm em branco", async () => {
  const id = await semearEdital();
  const req = await entrar();

  const html = await pagina(id, req);

  expect(html).toContain('placeholder="Rua, número, bairro, CEP"');
  expect(html).not.toMatch(/aria-label="Rua, número, bairro, CEP" value="[^"]/);
  expect(html).not.toContain("Maria da Silva");
});

// O rascunho da Proposta (issue #57): a página abre com o que foi guardado,
// também numa sessão nova (outro navegador), no lugar das Configurações.
test("abre com o rascunho guardado, em outro navegador também", async () => {
  const id = await semearEdital();
  const req = await entrar();
  await configuracoesDaEmpresa.guardar(req.conta.id, {
    representante: { nome: "Maria da Silva" },
  });
  await rascunhoDaProposta.guardar(req.conta.id, id, {
    itens: [{ numero_item: 1, preco: 1234.5, marca: "Marca A" }],
    dados: { representante: "João Souza", email: "contato@exemplo.com.br" },
  });
  const outroNavegador = {
    cookies: { shoyu_sessao: (await sessao.criar(req.conta.id)).token },
  };

  const html = await pagina(id, outroNavegador);

  // O real sai com espaço que não quebra a linha.
  expect(html).toContain('value="R$\u00a01.234,50"');
  expect(html).toContain('value="Marca A"');
  expect(html).toContain('value="João Souza"');
  expect(html).toContain('value="contato@exemplo.com.br"');
  expect(html).not.toContain("Maria da Silva");
});

test("a Proposta impressa só tem os itens cotados, com o total certo", async () => {
  const id = await semearEdital();
  const req = await entrar();
  await rascunhoDaProposta.guardar(req.conta.id, id, {
    itens: [{ numero_item: 2, preco: 10 }],
  });

  const html = await pagina(id, req);
  const linhas = html.match(/<tr[^>]*>(?:(?!<\/tr>).)*<\/tr>/g);
  const doItem = (numero) =>
    linhas.find((linha) => linha.includes(`do item ${numero}"`));

  // Item 1 sem preço: só na tela. Item 2: 16 unidades a R$ 10,00.
  expect(doItem(1)).toMatch(/^<tr class="so-na-tela">/);
  expect(doItem(2)).toMatch(/^<tr>/);
  expect(html).toContain("<strong>R$\u00a0160,00</strong>");
});

// A Aprovação da Proposta (issue #88): reabrir a página mostra se a versão
// atual está aprovada, ou o que mudou desde o "aprovo".
describe("Aprovação", () => {
  const PROPOSTA = {
    itens: [{ numero_item: 1, preco: 10 }],
    dados: { email: "contato@exemplo.com.br" },
  };

  test("sem Aprovação, a página pede o aprovo", async () => {
    const id = await semearEdital();
    const req = await entrar();
    await rascunhoDaProposta.guardar(req.conta.id, id, PROPOSTA);

    const html = await pagina(id, req);

    expect(html).toContain("A proposta ainda não foi aprovada.");
    expect(html).toMatch(/<button[^>]*>Aprovo esta proposta<\/button>/);
  });

  test("aprovada: reabrir mostra aprovada", async () => {
    const id = await semearEdital();
    const req = await entrar();
    await rascunhoDaProposta.aprovar(req.conta.id, id, PROPOSTA);

    const html = await pagina(id, req);

    expect(html).toMatch(/Proposta aprovada em \d+ de \w+ de \d{4}/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Aprovo esta proposta/);
  });

  test("mudou depois do aprovo: diz o que mudou e pede de novo", async () => {
    const id = await semearEdital();
    const req = await entrar();
    await rascunhoDaProposta.aprovar(req.conta.id, id, PROPOSTA);
    await rascunhoDaProposta.guardar(req.conta.id, id, {
      ...PROPOSTA,
      itens: [{ numero_item: 1, preco: 12 }],
    });

    const html = await pagina(id, req);

    expect(html).toContain(
      "A proposta mudou desde a Aprovação (o preço do item 1). Aprove de novo.",
    );
    expect(html).toMatch(/<button[^>]*>Aprovo esta proposta<\/button>/);
  });

  // O envio pelo Shoyu (issue #90): reabrir mostra o envio e o comprovante.
  test("enviada pelo Shoyu: reabrir mostra o envio e o comprovante", async () => {
    const id = await semearEdital();
    const req = await entrar();
    await rascunhoDaProposta.aprovar(req.conta.id, id, PROPOSTA);
    await database.query({
      text: `
        UPDATE rascunhos_da_proposta
        SET envio_estado = 'enviada', envio_versao = aprovacao,
          enviado_em = now(), envio_comprovante = 'Propostas cadastradas com sucesso.'
        WHERE usuario_id = $1 AND edital_id = $2;
      `,
      values: [req.conta.id, id],
    });

    const html = await pagina(id, req);

    expect(html).toContain("O Shoyu enviou a Proposta no Compras.gov.br.");
    expect(html).toContain(
      "Comprovante da plataforma: Propostas cadastradas com sucesso.",
    );
  });

  // A nova Aprovação que não saiu (issue #91): a plataforma tem a anterior.
  test("aprovada de novo depois da abertura: diz que vale a versão anterior", async () => {
    const id = await semearEdital();
    const req = await entrar();
    await rascunhoDaProposta.aprovar(req.conta.id, id, PROPOSTA);
    await database.query({
      text: `
        UPDATE rascunhos_da_proposta
        SET envio_estado = 'enviada', envio_versao = aprovacao,
          enviado_em = now(), envio_comprovante = 'Propostas cadastradas com sucesso.'
        WHERE usuario_id = $1 AND edital_id = $2;
      `,
      values: [req.conta.id, id],
    });
    await rascunhoDaProposta.aprovar(req.conta.id, id, {
      ...PROPOSTA,
      itens: [{ numero_item: 1, preco: 9 }],
    });

    const html = await pagina(id, req);

    expect(html).toContain(
      "A plataforma ficou com uma versão anterior: a sessão já tinha aberto quando você aprovou a nova.",
    );
  });
});

// A disputa (issue #93): com os lances lidos, a página mostra o melhor
// lance, o lance e a posição da empresa e o Piso de cada item.
describe("Disputa", () => {
  test("sem lances lidos, não mostra a disputa", async () => {
    const id = await semearEdital();
    const req = await entrar();

    expect(await pagina(id, req)).not.toContain('aria-label="Disputa"');
  });

  test("com os lances lidos, mostra o melhor lance, a posição e o Piso", async () => {
    const id = await semearEdital();
    const req = await entrar();
    await rascunhoDaProposta.aprovar(req.conta.id, id, {
      itens: [{ numero_item: 1, preco: 10, piso: 8 }],
      dados: {},
    });
    await database.query({
      text: `
        INSERT INTO lances_na_disputa
          (usuario_id, empresa_id, edital_id, numero_item, melhor_lance,
           meu_lance, posicao, valor_final_minimo, endereco)
        SELECT $1, empresa_id, $2, 1, 9.5, 9.9, 2, 8, 'http://127.0.0.1/compra'
        FROM usuarios WHERE id = $1;
      `,
      values: [req.conta.id, id],
    });

    const html = await pagina(id, req);

    expect(html).toContain('aria-label="Disputa"');
    expect(html).toMatch(
      /<td>1<\/td><td>R\$\s9,50<\/td><td>R\$\s9,90<\/td><td>2º<\/td>/,
    );
    expect(html).toMatch(/placeholder="R\$\s8,00"/);
    expect(html).toContain("O Shoyu não dá lance.");
  });
});

// O Piso por item (issue #89): só na tela, nunca no papel, e os itens
// cotados sem Piso aparecem antes do "aprovo".
describe("Piso", () => {
  test("abre com o Piso guardado, numa coluna que não sai na impressão", async () => {
    const id = await semearEdital();
    const req = await entrar();
    await rascunhoDaProposta.guardar(req.conta.id, id, {
      itens: [{ numero_item: 1, preco: 10, piso: 8.5 }],
    });

    const html = await pagina(id, req);

    expect(html).toContain('<th class="so-na-tela">Piso</th>');
    expect(html).toMatch(
      /<td class="so-na-tela"><input[^>]*aria-label="Piso do item 1"[^>]*value="R\$ 8,50"/,
    );
  });

  test("antes do aprovo, mostra os itens cotados sem lance automático", async () => {
    const id = await semearEdital();
    const req = await entrar();
    await rascunhoDaProposta.guardar(req.conta.id, id, {
      itens: [
        { numero_item: 1, preco: 10 },
        { numero_item: 2, preco: 20, piso: 15 },
      ],
    });

    const html = await pagina(id, req);

    expect(html).toContain("Sem lance automático (sem Piso): item 1.");
  });

  test("todos os itens cotados com Piso: nada a avisar", async () => {
    const id = await semearEdital();
    const req = await entrar();
    await rascunhoDaProposta.guardar(req.conta.id, id, {
      itens: [{ numero_item: 2, preco: 20, piso: 15 }],
    });

    expect(await pagina(id, req)).not.toContain("Sem lance automático");
  });
});
