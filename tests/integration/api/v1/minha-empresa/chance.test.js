import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import rotaDaChance from "pages/api/v1/minha-empresa/chance.js";
import { chamar } from "tests/rota.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";

// Issue #140, fatia 6: a chance Pro no painel, com o gate no servidor a
// partir da sessão. Quem não é Pro recebe o bloqueio, sem número; quem é
// Pro recebe a ausência honesta de base enquanto o modelo recebe zero
// semelhantes. É o mesmo serviço do MCP (models/chance-da-empresa.js).
const CNPJ = "26546841000192";
const TELEFONE = "+5500000000140";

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

async function entrar({ comEmpresa = true, pro = false } = {}) {
  const conta = await usuario.entrarComTelefone(TELEFONE);
  const { token } = await sessao.criar(conta.id);
  let empresa = null;

  if (comEmpresa) {
    ({ empresa } = await empresaModel.salvar(await empresaDaReceita(ativa)));
    await empresaDoUsuario.confirmar(conta.id, CNPJ);
  }

  if (pro) {
    await database.query({
      text: `
        INSERT INTO assinaturas (empresa_id, usuario_id, situacao, evento_em)
        VALUES ($1, $2, 'active', now());
      `,
      values: [empresa.id, conta.id],
    });
  }

  return { conta, empresa, cookies: { shoyu_sessao: token } };
}

test("sem login: 401", async () => {
  expect((await chamar(rotaDaChance)).status).toBe(401);
});

test("sem empresa escolhida: 409", async () => {
  const { cookies } = await entrar({ comEmpresa: false });

  expect((await chamar(rotaDaChance, { cookies })).status).toBe(409);
});

test("sem assinatura Pro: bloqueio, sem número", async () => {
  const { cookies } = await entrar();

  const resposta = await chamar(rotaDaChance, { cookies });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.chance.estado).toBe("bloqueado_plano_pro");
  expect(resposta.corpo.chance.chance).toBeNull();
  expect(resposta.corpo.chance.faixa).toBeNull();
});

test("com assinatura Pro: sem base suficiente, sem número inventado", async () => {
  const { cookies } = await entrar({ pro: true });

  const resposta = await chamar(rotaDaChance, { cookies });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.chance.estado).toBe("sem_base_suficiente");
  expect(resposta.corpo.chance.chance).toBeNull();
  expect(resposta.corpo.chance.base).toEqual({ semelhantes: 0, minimo: 30 });
});
