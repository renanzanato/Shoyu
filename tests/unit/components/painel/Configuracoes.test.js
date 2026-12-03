import { renderToStaticMarkup } from "react-dom/server";
import Configuracoes from "components/painel/Configuracoes.js";

// A aba Configurações do painel (/app#configuracoes, issue #53): endereço,
// representante legal e dados bancários da empresa, como a API devolve
// (GET /api/v1/minha-empresa/configuracoes).
const EMPRESA = { cnpj: "26546841000192" };

const GUARDADAS = {
  endereco: {
    logradouro: "Rua das Flores",
    numero: "123",
    complemento: null,
    bairro: "Centro",
    cep: "01310100",
  },
  representante: { nome: "Maria da Silva", cpf: "52998224725" },
  banco: { banco: "001", agencia: "1234-5", conta: "98765-0" },
};

function html(props = {}) {
  return renderToStaticMarkup(
    <Configuracoes
      empresa={EMPRESA}
      configuracoes={null}
      guardar={async () => {}}
      {...props}
    />,
  ).replace(/<!-- -->/g, "");
}

test("sem empresa, pede para escolher antes", () => {
  const pagina = html({ empresa: null });

  expect(pagina).not.toContain("<form");
  expect(pagina).toMatch(/Início/);
});

test("enquanto carrega, não mostra o formulário vazio", () => {
  const pagina = html({ configuracoes: undefined });

  expect(pagina).not.toContain("<form");
  expect(pagina).toMatch(/Carregando/);
});

test("se não carregou, não mostra o formulário em branco", () => {
  const pagina = html({
    configuracoes: { erro: "Não deu para carregar as configurações." },
  });

  expect(pagina).not.toContain("<form");
  expect(pagina).toContain("Não deu para carregar as configurações.");
});

test("antes de guardar, o formulário vem em branco", () => {
  const pagina = html();

  expect(pagina).toContain("<form");
  for (const rotulo of [
    "Rua",
    "Número",
    "Complemento",
    "Bairro",
    "CEP",
    "Nome do representante legal",
    "CPF do representante legal",
    "Banco",
    "Agência",
    "Conta",
  ]) {
    expect(pagina).toContain(`>${rotulo}</label>`);
  }
  expect(pagina).not.toContain('value="');
});

test("com as configurações guardadas, o formulário vem preenchido", () => {
  const pagina = html({ configuracoes: GUARDADAS });

  for (const valor of [
    "Rua das Flores",
    "123",
    "Centro",
    "01310100",
    "Maria da Silva",
    "52998224725",
    "001",
    "1234-5",
    "98765-0",
  ]) {
    expect(pagina).toContain(`value="${valor}"`);
  }
});

test("diz para que servem os dados", () => {
  expect(html()).toMatch(/proposta/i);
});
