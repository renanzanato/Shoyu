import crypto from "node:crypto";
import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import credencial from "pages/api/v1/minha-empresa/credencial.js";
import termos from "pages/api/v1/minha-empresa/termos.js";
import minhaEmpresa from "pages/api/v1/minha-empresa/index.js";
import { chamar } from "tests/rota.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";

// A credencial do Compras.gov.br no cofre (issue #69, ADR 0003). CPF e senha
// são de mentira: credencial de verdade nunca entra em teste.
const CNPJ = "26546841000192";
const TELEFONES = ["+5500000000691", "+5500000000692"];
const CPF = "52998224725";
const SENHA = "senha-de-mentira-do-teste-69";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = ANY($1);",
    values: [TELEFONES],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
}

const CHAVE_ORIGINAL = process.env.COFRE_CHAVE;

beforeEach(async () => {
  process.env.COFRE_CHAVE = crypto.randomBytes(32).toString("base64");
  await limpar();
});
afterAll(async () => {
  process.env.COFRE_CHAVE = CHAVE_ORIGINAL;
  await limpar();
});

async function entrar({ telefone = TELEFONES[0], comEmpresa = true } = {}) {
  const conta = await usuario.entrarComTelefone(telefone);
  const { token } = await sessao.criar(conta.id);

  if (comEmpresa) {
    await empresaModel.salvar(await empresaDaReceita(ativa));
    await empresaDoUsuario.confirmar(conta.id, CNPJ);
  }

  return { conta, cookies: { shoyu_sessao: token } };
}

function aceitar(cookies) {
  return chamar(termos, { metodo: "POST", cookies });
}

async function guardar(cookies, body, { semTermos = false } = {}) {
  if (!semTermos) await aceitar(cookies);

  return chamar(credencial, { metodo: "PUT", cookies, body });
}

const PADRAO = { tipo: "govbr", cpf: CPF, senha: SENHA, aviso_aceito: true };

test("sem entrar, nada feito", async () => {
  const resposta = await chamar(credencial);

  expect(resposta.status).toBe(401);
});

test("sem empresa escolhida, não guarda", async () => {
  const { cookies } = await entrar({ comEmpresa: false });

  const resposta = await guardar(cookies, PADRAO);

  expect(resposta.status).toBe(409);
});

test("sem a empresa ter guardado, a credencial vem vazia", async () => {
  const { cookies } = await entrar();

  const resposta = await chamar(credencial, { cookies });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo).toEqual({ credencial: null });
});

test("sem aceitar os Termos de Uso, não guarda", async () => {
  const { cookies } = await entrar();

  const resposta = await guardar(cookies, PADRAO, { semTermos: true });

  expect(resposta.status).toBe(400);
  expect(resposta.corpo.erro).toMatch(/Termos de Uso/);
  expect((await chamar(credencial, { cookies })).corpo.credencial).toBeNull();
});

test("sem aceitar o aviso de acesso, não guarda", async () => {
  const { cookies } = await entrar();

  const resposta = await guardar(cookies, { ...PADRAO, aviso_aceito: false });

  expect(resposta.status).toBe(400);
  expect(resposta.corpo.erro).toMatch(/aviso/i);
  expect((await chamar(credencial, { cookies })).corpo.credencial).toBeNull();
});

test.each([
  ["CPF com dígito errado", { cpf: "52998224724" }, /CPF/],
  ["CPF curto", { cpf: "123" }, /CPF/],
  ["senha vazia", { senha: "" }, /senha/i],
  ["tipo desconhecido", { tipo: "certificado" }, /tipo/i],
])("%s não entra no cofre", async (_, troca, erro) => {
  const { cookies } = await entrar();

  const resposta = await guardar(cookies, { ...PADRAO, ...troca });

  expect(resposta.status).toBe(400);
  expect(resposta.corpo.erro).toMatch(erro);
});

test("guarda e mostra só o CPF mascarado, nunca a senha", async () => {
  const { cookies } = await entrar();

  const guardada = await guardar(cookies, {
    ...PADRAO,
    cpf: "529.982.247-25",
  });

  const esperado = {
    credencial: {
      tipo: "govbr",
      cpf: "***.982.247-**",
      guardada_em: expect.any(String),
      aviso_aceito_em: expect.any(String),
    },
  };
  expect(guardada.status).toBe(200);
  expect(guardada.corpo).toEqual(esperado);

  const lida = await chamar(credencial, { cookies });
  expect(lida.corpo).toEqual(esperado);
  expect(JSON.stringify(lida.corpo)).not.toContain(SENHA);
});

test("o CPF colaborador é a opção mais segura e também se guarda", async () => {
  const { cookies } = await entrar();

  const resposta = await guardar(cookies, { ...PADRAO, tipo: "colaborador" });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.credencial.tipo).toBe("colaborador");
});

test("guardar de novo troca a credencial", async () => {
  const { cookies } = await entrar();
  await guardar(cookies, PADRAO);

  await guardar(cookies, { ...PADRAO, cpf: "11144477735" });

  const lida = await chamar(credencial, { cookies });
  expect(lida.corpo.credencial.cpf).toBe("***.444.777-**");
});

test("no banco, nem o CPF nem a senha aparecem fora do cofre cifrado", async () => {
  const { cookies } = await entrar();
  await guardar(cookies, PADRAO);

  const tudo = await database.query(
    "SELECT row_to_json(credenciais)::text AS linha FROM credenciais;",
  );
  const texto = tudo.rows.map((linha) => linha.linha).join("\n");

  expect(tudo.rowCount).toBeGreaterThan(0);
  expect(texto).not.toContain(SENHA);
  expect(texto).not.toContain(CPF);
  expect(texto).not.toContain(Buffer.from(SENHA).toString("base64"));
});

test("nada da credencial vai para o log", async () => {
  const { cookies } = await entrar();
  const espioes = ["log", "info", "warn", "error", "debug"].map((nivel) =>
    jest.spyOn(console, nivel).mockImplementation(() => {}),
  );

  try {
    await guardar(cookies, PADRAO);
    await guardar(cookies, { ...PADRAO, cpf: "123" });
    await chamar(credencial, { cookies });

    const escrito = espioes
      .flatMap((espiao) => espiao.mock.calls.flat())
      .map((parte) => String(parte?.stack ?? JSON.stringify(parte)))
      .join("\n");
    expect(escrito).not.toContain(SENHA);
    expect(escrito).not.toContain(CPF);
  } finally {
    espioes.forEach((espiao) => espiao.mockRestore());
  }
});

test("com o cofre sem chave, não guarda e diz por quê", async () => {
  const { cookies } = await entrar();
  delete process.env.COFRE_CHAVE;
  const espiao = jest.spyOn(console, "error").mockImplementation(() => {});

  try {
    const resposta = await guardar(cookies, PADRAO);

    expect(resposta.status).toBe(503);
    expect(JSON.stringify(resposta.corpo)).not.toContain(SENHA);
  } finally {
    espiao.mockRestore();
  }
});

test("sem chave, a mensagem não expõe o funcionamento do cofre", async () => {
  const { cookies } = await entrar();
  delete process.env.COFRE_CHAVE;
  const espiao = jest.spyOn(console, "error").mockImplementation(() => {});

  try {
    const resposta = await guardar(cookies, PADRAO);

    expect(resposta.corpo.erro).not.toMatch(/COFRE_CHAVE|base64|bytes/);
  } finally {
    espiao.mockRestore();
  }
});

test("senha grande demais não entra no cofre", async () => {
  const { cookies } = await entrar();

  const resposta = await guardar(cookies, {
    ...PADRAO,
    senha: "x".repeat(300),
  });

  expect(resposta.status).toBe(400);
  expect(resposta.corpo.erro).toMatch(/senha/i);
});

test("com outra chave, ainda dá para apagar a credencial", async () => {
  const { conta, cookies } = await entrar();
  await guardar(cookies, PADRAO);
  process.env.COFRE_CHAVE = crypto.randomBytes(32).toString("base64");

  const apagada = await chamar(credencial, { metodo: "DELETE", cookies });

  expect(apagada.status).toBe(200);
  const restante = await database.query({
    text: "SELECT count(*)::int AS n FROM credenciais WHERE usuario_id = $1;",
    values: [conta.id],
  });
  expect(restante.rows[0].n).toBe(0);
});

// Depois de trocar de empresa, o painel não alcança mais a credencial da
// anterior: ela sai junto, para nada ficar no cofre sem como apagar.
test("deixar de acompanhar a empresa apaga a credencial dela", async () => {
  const { conta, cookies } = await entrar();
  await guardar(cookies, PADRAO);

  await chamar(minhaEmpresa, { metodo: "DELETE", cookies });

  const restante = await database.query({
    text: "SELECT count(*)::int AS n FROM credenciais WHERE usuario_id = $1;",
    values: [conta.id],
  });
  expect(restante.rows[0].n).toBe(0);
});

test("confirmar a mesma empresa de novo mantém a credencial", async () => {
  const { cookies } = await entrar();
  await guardar(cookies, PADRAO);

  await chamar(minhaEmpresa, { metodo: "PUT", cookies, body: { cnpj: CNPJ } });

  const lida = await chamar(credencial, { cookies });
  expect(lida.corpo.credencial.cpf).toBe("***.982.247-**");
});

test("com outra chave, o cofre não abre e não devolve lixo", async () => {
  const { cookies } = await entrar();
  await guardar(cookies, PADRAO);
  process.env.COFRE_CHAVE = crypto.randomBytes(32).toString("base64");

  const espiao = jest.spyOn(console, "error").mockImplementation(() => {});

  try {
    const resposta = await chamar(credencial, { cookies });

    expect(resposta.status).toBe(503);
  } finally {
    espiao.mockRestore();
  }
});

test("apagar tira a credencial do cofre na hora", async () => {
  const { conta, cookies } = await entrar();
  await guardar(cookies, PADRAO);

  const apagada = await chamar(credencial, { metodo: "DELETE", cookies });

  expect(apagada.status).toBe(200);
  expect(apagada.corpo).toEqual({ credencial: null });
  expect((await chamar(credencial, { cookies })).corpo.credencial).toBeNull();
  const restante = await database.query({
    text: "SELECT count(*)::int AS n FROM credenciais WHERE usuario_id = $1;",
    values: [conta.id],
  });
  expect(restante.rows[0].n).toBe(0);
});

// Escolher a empresa não prova que a pessoa é dela (qualquer um escolhe
// qualquer CNPJ): a credencial é de quem entregou, como os documentos.
test("quem escolhe o mesmo CNPJ não vê nem apaga a credencial de outro", async () => {
  const dono = await entrar();
  await guardar(dono.cookies, PADRAO);
  const outro = await entrar({ telefone: TELEFONES[1] });

  const vista = await chamar(credencial, { cookies: outro.cookies });
  await chamar(credencial, { metodo: "DELETE", cookies: outro.cookies });

  expect(vista.corpo).toEqual({ credencial: null });
  const doDono = await chamar(credencial, { cookies: dono.cookies });
  expect(doDono.corpo.credencial.cpf).toBe("***.982.247-**");
});

test("só GET, PUT e DELETE", async () => {
  const { cookies } = await entrar();

  const resposta = await chamar(credencial, { metodo: "POST", cookies });

  expect(resposta.status).toBe(405);
  expect(resposta.cabecalhos.allow).toBe("GET, PUT, DELETE");
});
