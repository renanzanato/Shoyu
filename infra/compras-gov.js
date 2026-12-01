// O caminho do login no Compras.gov.br, tela a tela (issue #96, ADR 0003).
//
// O Shoyu entra como a empresa entraria: no Compras.gov.br, "Entrar com
// gov.br"; no gov.br, o CPF, a senha e o segundo fator; de volta no
// Compras.gov.br, a empresa, se o CPF representa mais de uma. Cada chamada
// de `avancar` olha a tela em que o navegador está e anda até precisar da
// pessoa (aprovar no celular, digitar o código) ou até entrar.
//
// Nenhuma plataforma documenta essas telas: os seletores ficam juntos em
// TELAS, para ajustar quando o gov.br ou o Compras.gov.br mudarem. O que
// não se reconhece para tudo (ADR 0003): o Shoyu não adivinha.
//
// Configuração:
// - COMPRAS_GOV_ENTRADA: a página do Compras.gov.br onde o fornecedor entra.
// - GOVBR_SSO_URL: o login único do gov.br (padrão https://sso.acesso.gov.br).
//
// A credencial só passa por `fill`: nenhum erro ou retorno daqui a leva.

const TELAS = {
  captcha:
    'iframe[src*="hcaptcha.com"], iframe[src*="recaptcha"], iframe[src*="challenges.cloudflare.com"]',
  cpf: "input#accountId",
  continuarDoCpf: "button#enter-account-id",
  senha: 'input#password, input[type="password"]',
  entrarComSenha: "button#submit-button",
  codigo: 'input#otpInput, input[autocomplete="one-time-code"]',
  aprovacaoNoApp: /aprove .*(aplicativo|app) gov\.?br/i,
  naoPedirDeNovo: /n[ãa]o (solicitar|pedir) (novamente|de novo)/i,
  entrarComGovbr: /entrar com (o )?gov\.?br/i,
  sair: /^\s*sair\s*$/i,
};

// O que fazer com cada tela; mais de 12 passos numa chamada é uma volta em
// círculo, e o Shoyu para.
const PASSOS_MAXIMOS = 12;
const ESPERA_DA_TELA_MS = 10_000;
const ESPERA_CURTA_MS = 1_500;

function entrada() {
  return process.env.COMPRAS_GOV_ENTRADA || null;
}

function hostDoGovbr() {
  return new URL(process.env.GOVBR_SSO_URL || "https://sso.acesso.gov.br").host;
}

function configurado() {
  return Boolean(entrada());
}

function cnpjFormatado(cnpj) {
  return cnpj.replace(
    /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
    "$1.$2.$3/$4-$5",
  );
}

async function visivel(localizador) {
  return localizador
    .first()
    .isVisible()
    .catch(() => false);
}

// A tela em que o navegador está, pelo que aparece nela.
async function reconhecer(pagina, cnpj) {
  await pagina
    .waitForLoadState("load", { timeout: ESPERA_DA_TELA_MS })
    .catch(() => {});

  if (await visivel(pagina.locator(TELAS.captcha))) return "captcha";

  if (new URL(pagina.url()).host === hostDoGovbr()) {
    if (await visivel(pagina.locator(TELAS.codigo))) return "codigo";
    if (await visivel(pagina.getByText(TELAS.aprovacaoNoApp))) {
      return "aprovacao";
    }
    if (await visivel(pagina.locator(TELAS.senha))) return "senha";
    if (await visivel(pagina.locator(TELAS.cpf))) return "cpf";

    return "desconhecida";
  }

  const sair = pagina
    .getByRole("link", { name: TELAS.sair })
    .or(pagina.getByRole("button", { name: TELAS.sair }));
  const logada = await visivel(sair);
  const texto = await pagina
    .locator("body")
    .innerText()
    .catch(() => "");
  const daEmpresa = texto.includes(cnpjFormatado(cnpj)) || texto.includes(cnpj);

  if (logada && daEmpresa) return "logada";
  if (await visivel(opcaoDaEmpresa(pagina, cnpj))) return "escolher_empresa";
  if (logada) return "outra_empresa";
  if (await visivel(botaoDoGovbr(pagina))) return "entrada";

  return "desconhecida";
}

function opcaoDaEmpresa(pagina, cnpj) {
  const nome = new RegExp(cnpjFormatado(cnpj).replace(/[./-]/g, "\\$&"));

  return pagina
    .getByRole("link", { name: nome })
    .or(pagina.getByRole("button", { name: nome }));
}

function botaoDoGovbr(pagina) {
  return pagina
    .getByRole("link", { name: TELAS.entrarComGovbr })
    .or(pagina.getByRole("button", { name: TELAS.entrarComGovbr }));
}

// Marca "não pedir de novo neste navegador", se a tela oferece: é o que
// torna o navegador do Shoyu um dispositivo confiável do gov.br.
async function confiarNesteNavegador(pagina) {
  const caixa = pagina.getByLabel(TELAS.naoPedirDeNovo);

  if (await visivel(caixa)) await caixa.first().check();
}

async function esperarMudar(pagina) {
  await pagina
    .waitForLoadState("load", { timeout: ESPERA_DA_TELA_MS })
    .catch(() => {});
}

function parou(motivo) {
  return { estado: "parou", motivo };
}

// Anda no login a partir da tela atual. `comecar` abre a entrada do
// Compras.gov.br antes. `codigo` é o do app gov.br, digitado pela pessoa:
// usa uma vez e não guarda.
//
// Devolve { estado }: "logada", "aguardando_aprovacao", "aguardando_codigo"
// ou "parou" (com `motivo`: captcha, credencial_recusada, codigo_recusado,
// sem_acesso_a_empresa, tela_desconhecida, tela_parada).
async function avancar(pagina, { cpf, senha, cnpj, codigo, comecar }) {
  if (comecar) {
    await pagina.goto(entrada(), {
      waitUntil: "load",
      timeout: ESPERA_DA_TELA_MS * 3,
    });
  }

  let anterior = null;
  let codigoDaPessoa = codigo ?? null;

  for (let passo = 0; passo < PASSOS_MAXIMOS; passo++) {
    const tela = await reconhecer(pagina, cnpj);
    const repetida = tela === anterior;
    anterior = tela;

    if (tela === "logada") return { estado: "logada" };
    if (tela === "captcha") return parou("captcha");
    if (tela === "outra_empresa") return parou("sem_acesso_a_empresa");

    if (tela === "entrada") {
      if (repetida) return parou("tela_parada");
      await botaoDoGovbr(pagina).first().click();
    } else if (tela === "cpf") {
      if (repetida) return parou("credencial_recusada");
      await pagina.locator(TELAS.cpf).fill(cpf);
      await pagina.locator(TELAS.continuarDoCpf).click();
    } else if (tela === "senha") {
      if (repetida) return parou("credencial_recusada");
      await pagina.locator(TELAS.senha).first().fill(senha);
      await pagina.locator(TELAS.entrarComSenha).click();
    } else if (tela === "aprovacao") {
      // A pessoa aprova no celular; o gov.br anda sozinho depois.
      await confiarNesteNavegador(pagina);

      return { estado: "aguardando_aprovacao" };
    } else if (tela === "codigo") {
      if (repetida) return parou("codigo_recusado");
      if (!codigoDaPessoa) return { estado: "aguardando_codigo" };
      await confiarNesteNavegador(pagina);
      await pagina.locator(TELAS.codigo).first().fill(codigoDaPessoa);
      codigoDaPessoa = null;
      await pagina.locator(TELAS.codigo).first().press("Enter");
    } else if (tela === "escolher_empresa") {
      if (repetida) return parou("tela_parada");
      await opcaoDaEmpresa(pagina, cnpj).first().click();
    } else {
      // Uma tela no meio de um redirecionamento: espera um pouco e olha de
      // novo. Se continuar estranha, para.
      if (repetida) return parou("tela_desconhecida");
      await pagina.waitForTimeout(ESPERA_CURTA_MS);
      continue;
    }

    await esperarMudar(pagina);
  }

  return parou("tela_parada");
}

module.exports = { configurado, avancar };
