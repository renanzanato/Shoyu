// O caminho do login no Compras.gov.br, tela a tela (issue #96, ADR 0003).
//
// O Shoyu entra como a empresa entraria: no Compras.gov.br, "Entrar com
// gov.br"; no gov.br, o CPF, a senha e o segundo fator; de volta no
// Compras.gov.br, a empresa, se o CPF representa mais de uma. Cada chamada
// de `avancar` olha a tela em que o navegador está e anda até precisar da
// pessoa (aprovar no celular, digitar o código) ou até entrar.
//
// Nenhuma plataforma documenta essas telas: os seletores ficam juntos em
// TELAS, para ajustar quando o gov.br ou o Compras.gov.br mudarem. As
// telas de verdade, mapeadas com uma conta real (issue #76), estão em
// docs/compras-gov-telas-do-fornecedor.md. O que
// não se reconhece para tudo (ADR 0003): o Shoyu não adivinha.
//
// Configuração:
// - COMPRAS_GOV_ENTRADA: a página do Compras.gov.br onde o fornecedor entra.
// - GOVBR_SSO_URL: o login único do gov.br (padrão https://sso.acesso.gov.br).
//
// A credencial só passa por `fill`: nenhum erro ou retorno daqui a leva.
//
// Cada passo vai para o histórico (issue #97) com a foto da tela, tirada
// com os campos de senha, CPF e código e o texto do CPF cobertos.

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
  // O loginPortal.asp mostra um cartão por perfil; o "Entrar com Gov.br"
  // só aparece depois de abrir o do Fornecedor Brasileiro.
  perfilDoFornecedor: /^\s*fornecedor brasileiro\s*$/i,
  // "Prezado Usuário" (ajudaSicaf.asp): o CPF entrou no gov.br, mas não tem
  // acesso de fornecedor no Compras.gov.br.
  semAcessoDeFornecedor: /credencie-se aqui/i,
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

// Um link ou um botão com esse nome: as telas usam os dois para a mesma
// coisa.
function clicavel(raiz, nome) {
  return raiz
    .getByRole("link", { name: nome })
    .or(raiz.getByRole("button", { name: nome }));
}

function cartaoDoFornecedor(pagina) {
  return pagina.getByText(TELAS.perfilDoFornecedor);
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

  // A área do fornecedor (intro.htm) é uma página de frames: a empresa e o
  // Sair ficam dentro deles, e a página de cima não tem texto.
  let logada = false;
  let texto = "";

  for (const frame of pagina.frames()) {
    logada ||= await visivel(clicavel(frame, TELAS.sair));
    // `evaluate`, e não `locator("body")`: a página de frames não tem body,
    // e o localizador ficaria esperando um.
    texto += await frame
      .evaluate(() => document.body?.innerText ?? "")
      .catch(() => "");
  }

  const daEmpresa = texto.includes(cnpjFormatado(cnpj)) || texto.includes(cnpj);

  if (logada && daEmpresa) return "logada";
  if (await visivel(opcaoDaEmpresa(pagina, cnpj))) return "escolher_empresa";
  if (logada) return "outra_empresa";
  if (await visivel(clicavel(pagina, TELAS.semAcessoDeFornecedor))) {
    return "sem_acesso_de_fornecedor";
  }
  if (await visivel(botaoDoGovbr(pagina))) return "entrada";
  if (await visivel(cartaoDoFornecedor(pagina))) {
    return "escolher_perfil";
  }

  return "desconhecida";
}

function opcaoDaEmpresa(pagina, cnpj) {
  const nome = new RegExp(cnpjFormatado(cnpj).replace(/[./-]/g, "\\$&"));

  return clicavel(pagina, nome);
}

function botaoDoGovbr(pagina) {
  return clicavel(pagina, TELAS.entrarComGovbr);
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

// A cor que cobre a credencial na foto da tela.
const COR_DA_COBERTURA = "#202020";
const QUALIDADE_DA_FOTO = 60;

// O endereço da tela, sem a consulta nem o fragmento: o gov.br e o
// Compras.gov.br passam tíquetes por ali.
function semConsulta(endereco) {
  const url = new URL(endereco);

  return `${url.origin}${url.pathname}`;
}

// A foto da tela, com a credencial coberta: os campos de senha, de CPF e de
// código, e qualquer texto com o CPF (com ou sem pontuação), em todos os
// frames. Sem foto se o
// navegador não deixar: o passo vai para o histórico mesmo assim.
async function fotografar(pagina, cpf) {
  const cpfComPontos = cpf.replace(
    /^(\d{3})(\d{3})(\d{3})(\d{2})$/,
    "$1.$2.$3-$4",
  );

  try {
    return await pagina.screenshot({
      type: "jpeg",
      quality: QUALIDADE_DA_FOTO,
      animations: "disabled",
      timeout: ESPERA_DA_TELA_MS,
      maskColor: COR_DA_COBERTURA,
      // Em cada frame: a área do fornecedor (intro.htm) mostra o CPF de
      // quem entrou dentro de um.
      mask: pagina
        .frames()
        .flatMap((frame) => [
          frame.locator(TELAS.senha),
          frame.locator(TELAS.cpf),
          frame.locator(TELAS.codigo),
          frame.getByText(cpf),
          frame.getByText(cpfComPontos),
        ]),
    });
  } catch {
    return null;
  }
}

// Anda no login a partir da tela atual. `comecar` abre a entrada do
// Compras.gov.br antes. `codigo` é o do app gov.br, digitado pela pessoa:
// usa uma vez e não guarda. `registrar({ acao, motivo, endereco, tela })`
// recebe cada passo, com a foto da tela (issue #97).
//
// Devolve { estado }: "logada", "aguardando_aprovacao", "aguardando_codigo",
// "aguardando_pessoa" (com `motivo`: captcha; a pessoa resolve pela tela ao
// vivo e a próxima chamada continua de onde ela deixou) ou "parou" (com
// `motivo`: credencial_recusada, codigo_recusado, sem_acesso_a_empresa,
// sem_acesso_de_fornecedor, tela_desconhecida, tela_parada).
async function avancar(
  pagina,
  { cpf, senha, cnpj, codigo, comecar, registrar = async () => {} },
) {
  async function registrarTela(acao, motivo = null) {
    await registrar({
      acao,
      motivo,
      endereco: semConsulta(pagina.url()),
      tela: await fotografar(pagina, cpf),
    });
  }

  async function terminar(resultado) {
    const acoes = {
      logada: "entrou_como_empresa",
      aguardando_aprovacao: "pediu_aprovacao",
      aguardando_codigo: "pediu_codigo",
      aguardando_pessoa: "chamou_voce",
      parou: "parou",
    };
    await registrarTela(acoes[resultado.estado], resultado.motivo);

    return resultado;
  }

  if (comecar) {
    await pagina.goto(entrada(), {
      waitUntil: "load",
      timeout: ESPERA_DA_TELA_MS * 3,
    });
    await registrarTela("abriu_a_entrada");
  }

  let anterior = null;
  let codigoDaPessoa = codigo ?? null;

  for (let passo = 0; passo < PASSOS_MAXIMOS; passo++) {
    const tela = await reconhecer(pagina, cnpj);
    const repetida = tela === anterior;
    anterior = tela;

    if (tela === "logada") return terminar({ estado: "logada" });
    // O Shoyu nunca contorna o captcha (ADR 0003): a pessoa resolve pela
    // tela ao vivo, e enquanto ele está na tela, o Shoyu não mexe em nada.
    if (tela === "captcha") {
      return terminar({ estado: "aguardando_pessoa", motivo: "captcha" });
    }
    if (tela === "outra_empresa") {
      // A área do fornecedor é de frames: o da empresa pode chegar depois
      // do Sair. Olha de novo antes de dizer que é outra empresa.
      if (!repetida) {
        await pagina.waitForTimeout(ESPERA_CURTA_MS);
        continue;
      }

      return terminar(parou("sem_acesso_a_empresa"));
    }
    if (tela === "sem_acesso_de_fornecedor") {
      return terminar(parou("sem_acesso_de_fornecedor"));
    }

    if (tela === "entrada") {
      if (repetida) return terminar(parou("tela_parada"));
      await registrarTela("entrou_com_govbr");
      await botaoDoGovbr(pagina).first().click();
    } else if (tela === "escolher_perfil") {
      if (repetida) return terminar(parou("tela_parada"));
      await registrarTela("abriu_o_perfil_do_fornecedor");
      await cartaoDoFornecedor(pagina).first().click();
    } else if (tela === "cpf") {
      if (repetida) return terminar(parou("credencial_recusada"));
      await pagina.locator(TELAS.cpf).fill(cpf);
      await registrarTela("preencheu_o_cpf");
      await pagina.locator(TELAS.continuarDoCpf).click();
    } else if (tela === "senha") {
      if (repetida) return terminar(parou("credencial_recusada"));
      await pagina.locator(TELAS.senha).first().fill(senha);
      await registrarTela("preencheu_a_senha");
      await pagina.locator(TELAS.entrarComSenha).click();
    } else if (tela === "aprovacao") {
      // A pessoa aprova no celular; o gov.br anda sozinho depois.
      await confiarNesteNavegador(pagina);

      return terminar({ estado: "aguardando_aprovacao" });
    } else if (tela === "codigo") {
      if (repetida) return terminar(parou("codigo_recusado"));
      if (!codigoDaPessoa) return terminar({ estado: "aguardando_codigo" });
      await confiarNesteNavegador(pagina);
      await pagina.locator(TELAS.codigo).first().fill(codigoDaPessoa);
      codigoDaPessoa = null;
      await registrarTela("digitou_o_codigo");
      await pagina.locator(TELAS.codigo).first().press("Enter");
    } else if (tela === "escolher_empresa") {
      if (repetida) return terminar(parou("tela_parada"));
      await registrarTela("escolheu_a_empresa");
      await opcaoDaEmpresa(pagina, cnpj).first().click();
    } else {
      // Uma tela no meio de um redirecionamento: espera um pouco e olha de
      // novo. Se continuar estranha, para.
      if (repetida) return terminar(parou("tela_desconhecida"));
      await pagina.waitForTimeout(ESPERA_CURTA_MS);
      continue;
    }

    await esperarMudar(pagina);
  }

  return terminar(parou("tela_parada"));
}

// --- A sessão pública (issue #70) -------------------------------------------
//
// Logado como a empresa, o Shoyu lê a sessão pública de cada compra em que
// ela participa: a fase, a situação dela no julgamento e na habilitação, o
// chat do pregoeiro, a convocação de anexo e a janela de intenção de
// recurso. Só anexa, registra a intenção e responde ao pregoeiro quando a
// pessoa aprova (models/sessao-publica.js).
//
// Nenhum manual documenta essas telas do lado do fornecedor: os seletores
// ficam aqui, para conferir na primeira sessão de verdade, como os do login.
// O que não se reconhece para tudo e chama a pessoa.
//
// Configuração: COMPRAS_GOV_PARTICIPACOES, a página que lista as compras em
// que a empresa participa. Cada compra é um link com o número de 17 dígitos
// (UASG, modalidade, número e ano), o mesmo do `compra=` do link do PNCP.

const TELAS_DA_SESSAO = {
  fase: "#fase-da-compra",
  situacao: "#situacao-do-fornecedor",
  mensagem: "li.mensagem",
  convocacao: "#convocacao",
  recurso: "#recurso",
  prazo: ".prazo",
  pedido: ".pedidos li",
  anexos: 'input[type="file"]',
  enviarAnexos: /enviar anexos/i,
  motivo: /motivo/i,
  registrarIntencao: /registrar inten[cç][aã]o de recurso/i,
  // O campo de resposta ao pregoeiro: só aparece enquanto ele está com a
  // empresa selecionada (FAQ do Pregão Eletrônico, fornecedor).
  resposta: "#resposta-ao-pregoeiro",
  textoDaResposta: /mensagem ao pregoeiro/i,
  enviarResposta: /enviar mensagem/i,
  // A tabela de lances na disputa (issue #93), suposta até mapear a sala
  // de disputa (issue #114).
  lances: "#lances tr[data-item]",
  melhorLance: ".melhor-lance",
  meuLance: ".meu-lance",
  posicao: ".posicao",
  valorFinalMinimo: ".valor-final-minimo",
  campoDoMinimo: /valor final m[íi]nimo/i,
  alterarMinimo: /alterar valor final m[íi]nimo/i,
  resultadoDaAcao: '[role="status"]',
  feito: /com sucesso/i,
  prazoEncerrado: /prazo encerrado/i,
};

const NUMERO_DA_COMPRA = /(?<!\d)(\d{17})(?!\d)/;

// A tela não é a que o Shoyu conhece: ele para e chama a pessoa.
class ErroDaTela extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroDaTela";
  }
}

function participacoes() {
  return process.env.COMPRAS_GOV_PARTICIPACOES || null;
}

// A leitura da sessão pública só roda com a página das participações
// configurada.
function sessaoPublicaConfigurada() {
  return configurado() && Boolean(participacoes());
}

// O número da compra no Compras.gov.br a partir do link do sistema de
// origem do PNCP (`...acompanhamento-compra?compra=15800105900012026`), ou
// null.
function compraDoLink(link) {
  if (typeof link !== "string") return null;

  try {
    const url = new URL(link.trim());
    const compra = url.searchParams.get("compra");

    return compra && /^\d{17}$/.test(compra) ? compra : null;
  } catch {
    return null;
  }
}

// "01/12/2026 14:30" (horário de Brasília, sem horário de verão desde 2019)
// em ISO, ou null.
function horaDeBrasilia(texto) {
  const partes = texto?.match(
    /(\d{2})\/(\d{2})\/(\d{4})\D+(\d{2}):(\d{2})(?::(\d{2}))?/,
  );

  if (!partes) return null;

  const [, dia, mes, ano, hora, minuto, segundo = "00"] = partes;

  return new Date(
    `${ano}-${mes}-${dia}T${hora}:${minuto}:${segundo}-03:00`,
  ).toISOString();
}

async function texto(localizador) {
  if (!(await visivel(localizador))) return null;

  const lido = await localizador
    .first()
    .innerText()
    .catch(() => null);

  return lido?.trim() || null;
}

async function irPara(pagina, endereco) {
  await pagina.goto(endereco, {
    waitUntil: "load",
    timeout: ESPERA_DA_TELA_MS * 3,
  });
}

// Os lances da empresa em cada item, na fase de disputa (issue #93):
// [{ numero_item, melhor_lance, meu_lance, posicao, valor_final_minimo }].
// Fora da disputa, a tabela não está na tela: [].
async function lerLances(pagina) {
  const lances = [];

  for (const linha of await pagina.locator(TELAS_DA_SESSAO.lances).all()) {
    const numero = Number(await linha.getAttribute("data-item"));
    const campo = async (seletor) =>
      texto(linha.locator(seletor).first()).then((lido) => lido ?? "");

    lances.push({
      numero_item: numero,
      melhor_lance: valorDaTela(await campo(TELAS_DA_SESSAO.melhorLance)),
      meu_lance: valorDaTela(await campo(TELAS_DA_SESSAO.meuLance)),
      posicao:
        Number((await campo(TELAS_DA_SESSAO.posicao)).replace(/\D/g, "")) ||
        null,
      valor_final_minimo: valorDaTela(
        await campo(TELAS_DA_SESSAO.valorFinalMinimo),
      ),
    });
  }

  return lances;
}

// O que uma compra mostra na sessão pública, da tela aberta.
async function lerCompraNaTela(pagina, cnpj) {
  const fase = await texto(pagina.locator(TELAS_DA_SESSAO.fase));

  if (!fase) {
    throw new ErroDaTela("A sessão pública não mostrou a fase da compra.");
  }

  const mensagens = [];

  for (const item of await pagina.locator(TELAS_DA_SESSAO.mensagem).all()) {
    const corpo = await texto(item.locator(".texto"));

    if (!corpo) continue;

    const destino = await texto(item.locator(".destino"));

    mensagens.push({
      autor: (await texto(item.locator(".autor"))) ?? "Pregoeiro",
      hora: await texto(item.locator(".hora")),
      texto: corpo,
      para_a_empresa: Boolean(
        destino &&
        (destino.includes(cnpjFormatado(cnpj)) || destino.includes(cnpj)),
      ),
    });
  }

  const blocoDaConvocacao = pagina.locator(TELAS_DA_SESSAO.convocacao);
  let convocacao = null;

  if (await visivel(blocoDaConvocacao)) {
    const prazo = horaDeBrasilia(
      await texto(blocoDaConvocacao.locator(TELAS_DA_SESSAO.prazo)),
    );

    if (!prazo) {
      throw new ErroDaTela("A convocação de anexo não mostrou o prazo.");
    }

    convocacao = { ...(await oQueAConvocacaoPede(blocoDaConvocacao)), prazo };
  }

  const blocoDoRecurso = pagina.locator(TELAS_DA_SESSAO.recurso);
  let recurso = null;

  if (await visivel(blocoDoRecurso)) {
    const prazo = horaDeBrasilia(
      await texto(blocoDoRecurso.locator(TELAS_DA_SESSAO.prazo)),
    );

    if (!prazo) {
      throw new ErroDaTela("A janela de recurso não mostrou o prazo.");
    }

    recurso = { prazo };
  }

  return {
    fase,
    lances: await lerLances(pagina),
    situacao: await texto(pagina.locator(TELAS_DA_SESSAO.situacao)),
    mensagens,
    convocacao,
    recurso,
  };
}

// Lê a sessão pública das `compras` (números de 17 dígitos) em que a
// empresa participa. Devolve [{ compra, endereco, fase, situacao,
// mensagens, convocacao, recurso }], só das que estão nas participações.
// Cada tela vai para o histórico com a foto. Lança ErroDaTela.
async function lerSessaoPublica(
  pagina,
  { compras, cnpj, cpf, registrar = async () => {} },
) {
  await irPara(pagina, participacoes());
  await registrar({
    acao: "abriu_as_participacoes",
    endereco: semConsulta(pagina.url()),
    tela: await fotografar(pagina, cpf),
  });

  const enderecos = new Map();

  for (const link of await pagina.locator("a[href]").all()) {
    const href = await link.getAttribute("href");
    const numero = href?.match(NUMERO_DA_COMPRA)?.[1];

    if (numero && compras.includes(numero) && !enderecos.has(numero)) {
      enderecos.set(numero, new URL(href, pagina.url()).href);
    }
  }

  const lidas = [];

  for (const [compra, endereco] of enderecos) {
    await irPara(pagina, endereco);

    if ((await reconhecer(pagina, cnpj)) !== "logada") {
      throw new ErroDaTela("A sessão pública não abriu logada como a empresa.");
    }

    const leitura = await lerCompraNaTela(pagina, cnpj);
    await registrar({
      acao: "leu_a_sessao_publica",
      detalhe: `Compra ${compra}: ${leitura.fase}`,
      endereco: semConsulta(pagina.url()),
      tela: await fotografar(pagina, cpf),
    });
    lidas.push({ compra, endereco, ...leitura });
  }

  return lidas;
}

// O que a plataforma respondeu à ação: "feito", "prazo_encerrado", ou
// ErroDaTela se não deu para saber.
async function resultadoDaAcao(pagina) {
  const resposta = await texto(pagina.locator(TELAS_DA_SESSAO.resultadoDaAcao));

  if (resposta && TELAS_DA_SESSAO.feito.test(resposta)) return "feito";
  if (resposta && TELAS_DA_SESSAO.prazoEncerrado.test(resposta)) {
    return "prazo_encerrado";
  }

  throw new ErroDaTela(
    "A plataforma não confirmou a ação: o Shoyu não sabe se ela foi feita.",
  );
}

// Abre a compra e confere que a tela é dela, logada como a empresa.
async function abrirACompra(pagina, { endereco, cnpj }) {
  await irPara(pagina, endereco);

  if ((await reconhecer(pagina, cnpj)) !== "logada") {
    throw new ErroDaTela("A sessão pública não abriu logada como a empresa.");
  }
}

// O { assunto, pedidos } de uma convocação na tela.
async function oQueAConvocacaoPede(bloco) {
  return {
    assunto: (await texto(bloco.locator("h2"))) ?? "Convocação",
    pedidos: (await bloco.locator(TELAS_DA_SESSAO.pedido).allInnerTexts())
      .map((pedido) => pedido.trim())
      .filter(Boolean),
  };
}

// Anexa os `arquivos` ([{ nome, arquivo (Buffer) }]) na `convocacao` ({
// assunto, pedidos }) que a pessoa aprovou, uma vez só. Devolve "feito" ou
// "prazo_encerrado". Lança ErroDaTela: sem a convocação na tela, com outra
// no lugar dela, ou sem confirmação.
async function anexar(
  pagina,
  { endereco, cnpj, cpf, convocacao, arquivos, registrar = async () => {} },
) {
  await abrirACompra(pagina, { endereco, cnpj });

  const bloco = pagina.locator(TELAS_DA_SESSAO.convocacao);

  if (!(await visivel(bloco))) {
    throw new ErroDaTela("A convocação de anexo não está mais na tela.");
  }

  const naTela = await oQueAConvocacaoPede(bloco);

  if (
    naTela.assunto !== convocacao.assunto ||
    naTela.pedidos.join("\n") !== convocacao.pedidos.join("\n")
  ) {
    throw new ErroDaTela(
      "A convocação na tela não é a que você aprovou: nada foi anexado.",
    );
  }

  await bloco.locator(TELAS_DA_SESSAO.anexos).setInputFiles(
    arquivos.map(({ nome, arquivo }) => ({
      name: nome,
      mimeType: "application/pdf",
      buffer: arquivo,
    })),
  );
  await registrar({
    acao: "escolheu_os_anexos",
    detalhe: arquivos.map(({ nome }) => nome).join("; "),
    endereco: semConsulta(pagina.url()),
    tela: await fotografar(pagina, cpf),
  });
  await bloco
    .getByRole("button", { name: TELAS_DA_SESSAO.enviarAnexos })
    .click();
  await esperarMudar(pagina);

  const resultado = await resultadoDaAcao(pagina);
  await registrar({
    acao: resultado === "feito" ? "anexou_documentos" : "prazo_encerrado",
    endereco: semConsulta(pagina.url()),
    tela: await fotografar(pagina, cpf),
  });

  return resultado;
}

// Registra a intenção de recurso, com o motivo que a pessoa escreveu, uma
// vez só. Devolve "feito" ou "prazo_encerrado". Lança ErroDaTela.
async function registrarIntencaoDeRecurso(
  pagina,
  { endereco, cnpj, cpf, motivo, registrar = async () => {} },
) {
  await abrirACompra(pagina, { endereco, cnpj });

  const bloco = pagina.locator(TELAS_DA_SESSAO.recurso);

  if (!(await visivel(bloco))) {
    throw new ErroDaTela("A janela de intenção de recurso não está na tela.");
  }

  await bloco.getByLabel(TELAS_DA_SESSAO.motivo).fill(motivo);
  await registrar({
    acao: "escreveu_o_motivo",
    endereco: semConsulta(pagina.url()),
    tela: await fotografar(pagina, cpf),
  });
  await bloco
    .getByRole("button", { name: TELAS_DA_SESSAO.registrarIntencao })
    .click();
  await esperarMudar(pagina);

  const resultado = await resultadoDaAcao(pagina);
  await registrar({
    acao:
      resultado === "feito"
        ? "registrou_intencao_de_recurso"
        : "prazo_encerrado",
    endereco: semConsulta(pagina.url()),
    tela: await fotografar(pagina, cpf),
  });

  return resultado;
}

// Escreve no chat a resposta ao pregoeiro, exatamente o `texto` que a
// pessoa aprovou, uma vez só. Devolve "feito", "prazo_encerrado" ou
// "campo_fechado" (o pregoeiro não está com a empresa selecionada: nada
// foi escrito). Lança ErroDaTela.
async function responderAoPregoeiro(
  pagina,
  { endereco, cnpj, cpf, texto: resposta, registrar = async () => {} },
) {
  await abrirACompra(pagina, { endereco, cnpj });

  const bloco = pagina.locator(TELAS_DA_SESSAO.resposta);

  if (!(await visivel(bloco))) {
    await registrar({
      acao: "campo_de_resposta_fechado",
      endereco: semConsulta(pagina.url()),
      tela: await fotografar(pagina, cpf),
    });

    return "campo_fechado";
  }

  const campo = bloco.getByLabel(TELAS_DA_SESSAO.textoDaResposta);
  await campo.fill(resposta);

  // O campo pode cortar o texto (um limite de letras): sai o que a pessoa
  // aprovou, inteiro, ou nada.
  if ((await campo.inputValue()) !== resposta) {
    throw new ErroDaTela(
      "O campo de resposta não aceitou o texto inteiro: nada foi enviado.",
    );
  }

  await registrar({
    acao: "escreveu_a_resposta",
    endereco: semConsulta(pagina.url()),
    tela: await fotografar(pagina, cpf),
  });
  await bloco
    .getByRole("button", { name: TELAS_DA_SESSAO.enviarResposta })
    .click();
  await esperarMudar(pagina);

  const resultado = await resultadoDaAcao(pagina);
  await registrar({
    acao: resultado === "feito" ? "respondeu_ao_pregoeiro" : "prazo_encerrado",
    endereco: semConsulta(pagina.url()),
    tela: await fotografar(pagina, cpf),
  });

  return resultado;
}

// Muda o valor final mínimo do lance automático de um item na disputa
// para o `piso` que a pessoa mandou (issue #93). O Shoyu nunca dá lance:
// só troca o mínimo até onde o sistema da plataforma dá lances pela
// empresa. Confere antes, na tela, que o Piso não passa do lance atual da
// empresa: se passar, não mexe e devolve { recusado: true, meuLance }.
// Devolve { feito: true } depois de conferir o valor na tela. Lança
// ErroDaTela.
async function mudarValorFinalMinimo(
  pagina,
  { endereco, cnpj, cpf, numero, piso, registrar = async () => {} },
) {
  await abrirACompra(pagina, { endereco, cnpj });

  const linha = pagina.locator(
    `${TELAS_DA_SESSAO.lances}[data-item="${numero}"]`,
  );

  if (!(await visivel(linha))) {
    throw new ErroDaTela(
      `O item ${numero} não está na disputa: nada foi mudado.`,
    );
  }

  const meuLance = valorDaTela(
    await texto(linha.locator(TELAS_DA_SESSAO.meuLance)),
  );

  if (meuLance !== null && piso > meuLance) return { recusado: true, meuLance };

  const campo = linha.getByLabel(TELAS_DA_SESSAO.campoDoMinimo);
  const valor = valorNaTela(piso);
  await campo.fill(valor);

  if ((await campo.inputValue()) !== valor) {
    throw new ErroDaTela(
      `O campo do item ${numero} não aceitou o Piso: nada foi mudado.`,
    );
  }

  await linha
    .getByRole("button", { name: TELAS_DA_SESSAO.alterarMinimo })
    .click();
  await esperarMudar(pagina);

  const disse =
    (await texto(pagina.locator(TELAS_DA_SESSAO.resultadoDaAcao))) ?? "";
  const naTela = valorDaTela(
    await texto(
      pagina
        .locator(`${TELAS_DA_SESSAO.lances}[data-item="${numero}"]`)
        .locator(TELAS_DA_SESSAO.valorFinalMinimo),
    ),
  );

  if (!TELAS_DA_SESSAO.feito.test(disse) || !mesmoValor(naTela, piso)) {
    throw new ErroDaTela(
      `A plataforma não confirmou o valor final mínimo do item ${numero}. Confira no Compras.gov.br.`,
    );
  }

  await registrar({
    acao: "mudou_o_piso",
    detalhe: `Item ${numero}: valor final mínimo R$ ${valor}`,
    endereco: semConsulta(pagina.url()),
    tela: await fotografar(pagina, cpf),
  });

  return { feito: true };
}

// --- O envio da Proposta (issue #90) ----------------------------------------
//
// Logado como a empresa, o Shoyu cadastra a Proposta aprovada na tela
// Cadastrar propostas da compra: aceita o Termo (as declarações fazem parte
// da versão aprovada, models/declaracoes.js), escolhe o enquadramento de
// ME/EPP, preenche o valor unitário e a marca de cada item cotado, anexa os
// documentos e salva, uma vez só.
//
// Sem envio pela metade: tudo é preenchido e conferido antes do clique em
// salvar. Se algo não bate antes dele, nada saiu da tela. `aoSalvar` avisa
// quem chamou na hora do clique: dali em diante, uma falha pode ter deixado
// algo na plataforma, e o Shoyu não repete no escuro.
//
// Do mapeamento (docs/compras-gov-telas, 23, 24 e 27): o endereço com
// `?compra=`, o #usuarioAtual com a empresa, a caixa do Termo
// (data-test="btn-aceitar-declaracoes"), a seta de cada item
// (data-test="btn-expandir-proposta") e a situação dele
// (data-test="situacao-item"). Suposto, até mapear a tela depois do aceite
// (issue #114): os campos dentro do item, os anexos, o botão "Salvar
// propostas" e o que aparece depois dele.
//
// Configuração: COMPRAS_GOV_CADASTRO_DE_PROPOSTAS, a página Cadastrar
// propostas, sem o `?compra=`.

const TELAS_DO_CADASTRO = {
  usuarioAtual: "#usuarioAtual",
  termo: '[data-test="btn-aceitar-declaracoes"] input[type="checkbox"]',
  declaracaoMeEpp: '[data-test="declaracao-me-epp"]',
  souMeEpp: /^\s*sou me\/epp/i,
  naoSouMeEpp: /^\s*n[ãa]o sou me\/epp/i,
  item: "[data-item]",
  expandir: '[data-test="btn-expandir-proposta"]',
  situacao: '[data-test="situacao-item"]',
  valor: /valor unit[áa]rio/i,
  marca: /^\s*marca\s*$/i,
  // O valor final mínimo do lance automático (IN SEGES/ME 73/2022, art.
  // 19, II; issue #92): o Piso do item.
  minimo: /valor final m[íi]nimo/i,
  anexos: 'input[type="file"]',
  salvar: /salvar propostas?|enviar propostas?/i,
  valorCadastrado: '[data-test="valor-proposta-item"]',
  marcaCadastrada: '[data-test="marca-proposta-item"]',
  minimoCadastrado: '[data-test="valor-final-minimo-item"]',
  cadastrada: /proposta cadastrada/i,
  naoCadastrada: /proposta n[ãa]o cadastrada/i,
  // Suposto (issue #114): o que a tela diz depois da abertura da sessão.
  encerrado: /prazo para (o )?cadastro.*(encerrad|finalizad)/i,
};

function cadastroDePropostas() {
  return process.env.COMPRAS_GOV_CADASTRO_DE_PROPOSTAS || null;
}

// O envio só roda com a página Cadastrar propostas configurada.
function envioConfigurado() {
  return configurado() && Boolean(cadastroDePropostas());
}

// O valor como se digita na tela: vírgula, sem milhar, até 4 casas.
function valorNaTela(valor) {
  return valor.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
    useGrouping: false,
  });
}

// Dois valores em reais iguais, ou os dois ausentes.
function mesmoValor(a, b) {
  if (a === null || b === null) return a === b;

  return Math.abs(a - b) <= 1e-9;
}

// O lance automático de cada item, como vai para o histórico.
function lanceAutomatico(itens) {
  return itens
    .map(({ numero_item, piso }) =>
      piso
        ? `item ${numero_item}: valor final mínimo R$ ${valorNaTela(piso)}`
        : `item ${numero_item}: sem lance automático (sem Piso)`,
    )
    .join("; ");
}

// "R$ 1.234,50" em número, ou null.
function valorDaTela(texto) {
  const limpo = (texto ?? "").replace(/[^\d,]/g, "").replace(",", ".");

  return limpo ? Number(limpo) : null;
}

function cartaoDoItem(pagina, numero) {
  return pagina.locator(`${TELAS_DO_CADASTRO.item}[data-item="${numero}"]`);
}

// Cadastra a Proposta. `itens`: [{ numero_item, preco, marca, piso }]
// cotados; o Piso vira o valor final mínimo do lance automático, e item
// sem Piso fica sem lance automático (o campo em branco, issue #92);
// `meEpp`: o enquadramento da versão aprovada; `arquivos`: [{ nome,
// arquivo }]. Para substituir a enviada (issue #91), `substituir: true` e,
// em `limpar`, os números dos itens que a versão anterior cotava e a nova
// não: os campos deles ficam em branco.
//
// Devolve { comprovante } (o que a plataforma disse ao salvar), depois de
// conferir que cada item ficou igual ao aprovado; ou { encerrado: true }
// quando a tela não aceita mais cadastro (a sessão abriu): nada foi
// mexido. Lança ErroDaTela.
async function cadastrarProposta(
  pagina,
  {
    compra,
    cnpj,
    cpf,
    itens,
    meEpp,
    arquivos,
    substituir = false,
    limpar = [],
    registrar = async () => {},
    aoSalvar = () => {},
  },
) {
  const endereco = new URL(cadastroDePropostas());
  endereco.searchParams.set("compra", compra);
  await irPara(pagina, endereco.href);

  const quem =
    (await texto(pagina.locator(TELAS_DO_CADASTRO.usuarioAtual))) ?? "";

  if (!quem.includes(cnpjFormatado(cnpj)) && !quem.includes(cnpj)) {
    throw new ErroDaTela(
      "O Cadastrar propostas não abriu como a sua empresa: nada foi enviado.",
    );
  }

  const termo = pagina.locator(TELAS_DO_CADASTRO.termo);

  if (
    !(await visivel(termo)) &&
    (await visivel(pagina.getByText(TELAS_DO_CADASTRO.encerrado)))
  ) {
    await registrar({
      acao: "cadastro_encerrado",
      endereco: semConsulta(pagina.url()),
      tela: await fotografar(pagina, cpf),
    });

    return { encerrado: true };
  }

  if (!(await visivel(termo))) {
    throw new ErroDaTela(
      "O Termo de Aceitação não está na tela: nada foi enviado.",
    );
  }

  await termo.check();
  await pagina
    .locator(TELAS_DO_CADASTRO.declaracaoMeEpp)
    .getByLabel(
      meEpp ? TELAS_DO_CADASTRO.souMeEpp : TELAS_DO_CADASTRO.naoSouMeEpp,
    )
    .check();
  await registrar({
    acao: "aceitou_o_termo",
    detalhe: meEpp ? "Declarou ME/EPP" : "Declarou que não é ME/EPP",
    endereco: semConsulta(pagina.url()),
    tela: await fotografar(pagina, cpf),
  });

  for (const item of itens) {
    const cartao = cartaoDoItem(pagina, item.numero_item);

    if (!(await visivel(cartao))) {
      throw new ErroDaTela(
        `O item ${item.numero_item} não está no Cadastrar propostas: nada foi enviado.`,
      );
    }

    await cartao.locator(TELAS_DO_CADASTRO.expandir).click();

    const campos = [
      [TELAS_DO_CADASTRO.valor, valorNaTela(item.preco)],
      [TELAS_DO_CADASTRO.marca, item.marca ?? ""],
      [TELAS_DO_CADASTRO.minimo, item.piso ? valorNaTela(item.piso) : ""],
    ];

    for (const [nome, valor] of campos) {
      const campo = cartao.getByLabel(nome);
      await campo.fill(valor);

      // O campo pode cortar ou reformatar: sai o que a pessoa aprovou, ou
      // nada.
      if ((await campo.inputValue()) !== valor) {
        throw new ErroDaTela(
          `O item ${item.numero_item} não aceitou o que você aprovou: nada foi enviado.`,
        );
      }
    }
  }

  for (const numero of limpar) {
    const cartao = cartaoDoItem(pagina, numero);

    if (!(await visivel(cartao))) {
      throw new ErroDaTela(
        `O item ${numero} não está no Cadastrar propostas: nada foi enviado.`,
      );
    }

    await cartao.locator(TELAS_DO_CADASTRO.expandir).click();

    for (const nome of [
      TELAS_DO_CADASTRO.valor,
      TELAS_DO_CADASTRO.marca,
      TELAS_DO_CADASTRO.minimo,
    ]) {
      const campo = cartao.getByLabel(nome);
      await campo.fill("");

      if ((await campo.inputValue()) !== "") {
        throw new ErroDaTela(
          `O item ${numero} não ficou em branco: nada foi enviado.`,
        );
      }
    }
  }

  if (arquivos.length > 0) {
    await pagina.locator(TELAS_DO_CADASTRO.anexos).setInputFiles(
      arquivos.map(({ nome, arquivo }) => ({
        name: nome,
        mimeType: "application/pdf",
        buffer: arquivo,
      })),
    );
  }

  await registrar({
    acao: "preencheu_a_proposta",
    detalhe: [
      `Itens ${itens.map((item) => item.numero_item).join(", ")}`,
      limpar.length > 0 ? `tirou os itens ${limpar.join(", ")}` : null,
      arquivos.length > 0
        ? `anexos: ${arquivos.map(({ nome }) => nome).join("; ")}`
        : "sem anexos",
    ]
      .filter(Boolean)
      .join("; "),
    endereco: semConsulta(pagina.url()),
    tela: await fotografar(pagina, cpf),
  });

  await aoSalvar();
  await pagina.getByRole("button", { name: TELAS_DO_CADASTRO.salvar }).click();
  await esperarMudar(pagina);

  const confirmacao = pagina.locator(TELAS_DA_SESSAO.resultadoDaAcao);
  const disse = (await texto(confirmacao)) ?? "";

  if (!TELAS_DA_SESSAO.feito.test(disse)) {
    throw new ErroDaTela(
      "A plataforma não confirmou o envio da proposta. Confira no Compras.gov.br antes de qualquer coisa.",
    );
  }

  // Confere o que ficou guardado, item por item.
  for (const item of itens) {
    const cartao = cartaoDoItem(pagina, item.numero_item);
    const situacao =
      (await texto(cartao.locator(TELAS_DO_CADASTRO.situacao))) ?? "";
    const valor = valorDaTela(
      await texto(cartao.locator(TELAS_DO_CADASTRO.valorCadastrado)),
    );
    const marca =
      (await texto(cartao.locator(TELAS_DO_CADASTRO.marcaCadastrada))) ?? "";
    const minimo = valorDaTela(
      await texto(cartao.locator(TELAS_DO_CADASTRO.minimoCadastrado)),
    );

    if (
      !TELAS_DO_CADASTRO.cadastrada.test(situacao) ||
      valor === null ||
      Math.abs(valor - item.preco) > 1e-9 ||
      marca !== (item.marca ?? "") ||
      !mesmoValor(minimo, item.piso ?? null)
    ) {
      throw new ErroDaTela(
        `O item ${item.numero_item} ficou na plataforma diferente do que você aprovou. Confira no Compras.gov.br.`,
      );
    }
  }

  for (const numero of limpar) {
    const situacao =
      (await texto(
        cartaoDoItem(pagina, numero).locator(TELAS_DO_CADASTRO.situacao),
      )) ?? "";

    if (!TELAS_DO_CADASTRO.naoCadastrada.test(situacao)) {
      throw new ErroDaTela(
        `O item ${numero} continua com proposta na plataforma, e a versão aprovada não o cota. Confira no Compras.gov.br.`,
      );
    }
  }

  // O cadastro do lance automático, conferido, com a tela (issue #92).
  await registrar({
    acao: "cadastrou_o_lance_automatico",
    detalhe: lanceAutomatico(itens),
    endereco: semConsulta(pagina.url()),
    tela: await fotografar(pagina, cpf),
  });

  await registrar({
    acao: substituir ? "substituiu_a_proposta" : "enviou_a_proposta",
    detalhe: disse,
    endereco: semConsulta(pagina.url()),
    tela: await fotografar(pagina, cpf),
  });

  return { comprovante: disse };
}

module.exports = {
  configurado,
  mudarValorFinalMinimo,
  envioConfigurado,
  cadastrarProposta,
  avancar,
  compraDoLink,
  sessaoPublicaConfigurada,
  lerSessaoPublica,
  anexar,
  registrarIntencaoDeRecurso,
  responderAoPregoeiro,
  fotografar,
  ErroDaTela,
};
