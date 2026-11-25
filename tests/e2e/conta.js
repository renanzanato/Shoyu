// A conta de quem usa o painel nos testes de ponta a ponta: entra direto
// pelo banco (sem WhatsApp nem Google) e apaga no fim. Cada spec usa um
// telefone só dele, para os testes não dividirem a conta.
const {
  exigirBancoDeTeste,
  urlDeTeste,
} = require("../../infra/ambiente-de-teste.js");
const database = require("../../infra/database.js");
const empresaDoUsuario = require("../../models/empresa-do-usuario.js");
const sessao = require("../../models/sessao.js");
const usuario = require("../../models/usuario.js");

const BASE_URL = urlDeTeste();

// Cria (ou acha) a conta do telefone, acompanha a empresa do `cnpj` (se
// houver) e põe o cookie da sessão no navegador. Devolve o id da conta.
async function entrar(context, telefone, { cnpj = null } = {}) {
  exigirBancoDeTeste();
  const conta = await usuario.entrarComTelefone(telefone);
  if (cnpj) await empresaDoUsuario.confirmar(conta.id, cnpj);
  const { token } = await sessao.criar(conta.id);

  await context.addCookies([
    {
      name: sessao.NOME_DO_COOKIE,
      value: token,
      url: BASE_URL,
      httpOnly: true,
    },
  ]);

  return conta.id;
}

async function apagarConta(telefone) {
  exigirBancoDeTeste();
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [telefone],
  });
}

module.exports = { BASE_URL, entrar, apagarConta };
