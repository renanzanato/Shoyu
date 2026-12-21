const { execFileSync } = require("node:child_process");
const { Client } = require("pg");
const {
  BANCO_ADMINISTRATIVO,
  validarNomeDoBancoDeTeste,
} = require("../../../../infra/ambiente-de-teste.js");
const { apagarBancoDeTeste } = require("../../../../infra/banco-de-teste.js");

// Rodar as migrations para baixo apaga as tabelas. Para não perder os dados
// de outros bancos, este teste usa um banco só dele, criado aqui e apagado
// no fim. Precisa do Postgres no ar (npm run services:up).
const BANCO = validarNomeDoBancoDeTeste(
  `${process.env.POSTGRES_DB}_ida_e_volta`,
);

function conectar(database) {
  return new Client({
    host: process.env.POSTGRES_HOST,
    port: process.env.POSTGRES_PORT,
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    database,
  });
}

async function noBanco(database, consulta) {
  const cliente = conectar(database);

  try {
    await cliente.connect();

    return await cliente.query(consulta);
  } finally {
    await cliente.end();
  }
}

function migrar(...argumentos) {
  const url = new URL(process.env.DATABASE_URL);

  url.pathname = `/${BANCO}`;

  return execFileSync(
    "node_modules/.bin/node-pg-migrate",
    ["-m", "infra/migrations", ...argumentos],
    {
      encoding: "utf8",
      stdio: "pipe",
      env: { ...process.env, DATABASE_URL: url.toString() },
    },
  );
}

async function tabelas() {
  const resultado = await noBanco(
    BANCO,
    `
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name <> 'pgmigrations'
      ORDER BY table_name;
    `,
  );

  return resultado.rows.map((linha) => linha.table_name);
}

async function colunas(tabela) {
  const resultado = await noBanco(BANCO, {
    text: `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1;
    `,
    values: [tabela],
  });

  return resultado.rows.map((linha) => linha.column_name);
}

beforeAll(async () => {
  await apagarBancoDeTeste(BANCO);
  await noBanco(BANCO_ADMINISTRATIVO, `CREATE DATABASE "${BANCO}";`);
}, 30000);

afterAll(() => apagarBancoDeTeste(BANCO));

test("as migrations rodam para cima, para baixo e para cima de novo", async () => {
  migrar("up");
  const comTudo = await tabelas();
  // As de antes do aceite dos Termos (a última migration, desfeita logo
  // abaixo) e, depois, as de antes dos lances da disputa.
  const semOAceite = comTudo.filter(
    (tabela) =>
      ![
        "aceites_dos_termos",
        "chaves_mcp",
        "clientes_oauth_mcp",
        "codigos_oauth_mcp",
        "tokens_oauth_mcp",
        "editais_arquivados",
        "historico_agregado",
      ].includes(tabela),
  );
  const todas = semOAceite.filter((tabela) => tabela !== "lances_na_disputa");

  expect(todas).toEqual(
    expect.arrayContaining([
      "editais",
      "empresas",
      "contatos",
      "envios",
      "certidoes",
      "usuarios",
      "sessoes",
      "logins_whatsapp",
      "documentos_empresa",
      "conferencias",
      "conferencias_na_origem",
      "atos_da_compra",
      "coletas_de_atos",
      "cargas_de_atos",
      "funil",
      "revalidacoes",
      "resultados_dos_itens",
      "avisos",
      "credenciais",
      "sessoes_na_plataforma",
      "acoes_na_plataforma",
      "configuracoes_da_empresa",
      "rascunhos_da_proposta",
      "assinaturas",
      "eventos_do_stripe",
      "consultas_da_previa",
    ]),
  );
  expect(await colunas("funil")).toEqual(
    expect.arrayContaining([
      "movido_por",
      "fonte",
      "resultado",
      "resultado_fonte",
    ]),
  );
  expect(await colunas("editais")).toContain("resultados_completos_em");

  expect(todas).toEqual(
    expect.arrayContaining(["mensagens_na_sessao", "pendencias_na_sessao"]),
  );
  expect(await colunas("funil")).toContain("fase_na_sessao");
  expect(await colunas("sessoes_na_plataforma")).toContain(
    "sessao_publica_lida_em",
  );

  // Desfaz a da retenção do banco quente: só as duas tabelas dela saem.
  expect(comTudo).toContain("editais_arquivados");
  expect(comTudo).toContain("historico_agregado");
  migrar("down", "1");
  expect(await tabelas()).toEqual(
    comTudo.filter(
      (tabela) =>
        !["editais_arquivados", "historico_agregado"].includes(tabela),
    ),
  );

  // Desfaz a do OAuth do MCP: só as três tabelas dele saem.
  expect(comTudo).toContain("tokens_oauth_mcp");
  migrar("down", "1");
  expect(await tabelas()).toEqual(
    comTudo.filter(
      (tabela) =>
        ![
          "clientes_oauth_mcp",
          "codigos_oauth_mcp",
          "tokens_oauth_mcp",
          "editais_arquivados",
          "historico_agregado",
        ].includes(tabela),
    ),
  );

  // Desfaz a das chaves MCP: só a tabela dela sai.
  expect(comTudo).toContain("chaves_mcp");
  migrar("down", "1");
  expect(await tabelas()).toEqual(
    comTudo.filter(
      (tabela) =>
        ![
          "chaves_mcp",
          "clientes_oauth_mcp",
          "codigos_oauth_mcp",
          "tokens_oauth_mcp",
          "editais_arquivados",
          "historico_agregado",
        ].includes(tabela),
    ),
  );

  // Desfaz o aceite dos Termos: só a tabela dele sai.
  expect(comTudo).toContain("aceites_dos_termos");
  migrar("down", "1");
  expect(await tabelas()).toEqual(semOAceite);

  // Desfaz a dos lances da disputa: só a tabela deles sai.
  expect(semOAceite).toContain("lances_na_disputa");
  migrar("down", "1");
  expect(await tabelas()).toEqual(todas);

  // Desfaz a do envio da Proposta: só as colunas dele saem.
  expect(await colunas("rascunhos_da_proposta")).toEqual(
    expect.arrayContaining(["envio_estado", "envio_versao", "enviado_em"]),
  );
  migrar("down", "1");
  expect(await tabelas()).toEqual(todas);
  expect(await colunas("rascunhos_da_proposta")).not.toContain("envio_estado");

  // Desfaz a da Aprovação da Proposta: só as colunas dela saem.
  expect(await colunas("rascunhos_da_proposta")).toEqual(
    expect.arrayContaining(["aprovacao", "aprovado_em"]),
  );
  migrar("down", "1");
  expect(await tabelas()).toEqual(todas);
  expect(await colunas("rascunhos_da_proposta")).not.toContain("aprovacao");

  // Desfaz a do rascunho da Proposta: só a tabela dele sai.
  migrar("down", "1");
  const semORascunho = todas.filter(
    (tabela) => tabela !== "rascunhos_da_proposta",
  );
  expect(await tabelas()).toEqual(semORascunho);

  // Desfaz a das Configurações da Empresa: só a tabela delas sai.
  migrar("down", "1");
  const semAsConfiguracoes = semORascunho.filter(
    (tabela) => tabela !== "configuracoes_da_empresa",
  );
  expect(await tabelas()).toEqual(semAsConfiguracoes);

  // Desfaz a da prévia da home: só a tabela dela sai.
  migrar("down", "1");
  const semAPrevia = semAsConfiguracoes.filter(
    (tabela) => tabela !== "consultas_da_previa",
  );
  expect(await tabelas()).toEqual(semAPrevia);

  // Desfaz a das assinaturas: as duas tabelas dela saem.
  migrar("down", "1");
  const semAsAssinaturas = semAPrevia.filter(
    (tabela) => !["assinaturas", "eventos_do_stripe"].includes(tabela),
  );
  expect(await tabelas()).toEqual(semAsAssinaturas);

  // Desfaz a da resposta ao pregoeiro: só troca a restrição do tipo da
  // pendência, nenhuma tabela sai.
  migrar("down", "1");
  expect(await tabelas()).toEqual(semAsAssinaturas);

  // Desfaz a da sessão pública: as tabelas dela e as colunas novas saem.
  migrar("down", "1");
  const semASessaoPublica = semAsAssinaturas.filter(
    (tabela) =>
      !["mensagens_na_sessao", "pendencias_na_sessao"].includes(tabela),
  );
  expect(await tabelas()).toEqual(semASessaoPublica);
  expect(await colunas("funil")).not.toContain("fase_na_sessao");
  expect(await colunas("sessoes_na_plataforma")).not.toContain(
    "sessao_publica_lida_em",
  );

  // Desfaz a de parar e chamar a pessoa: só troca restrições, nenhuma
  // tabela sai.
  migrar("down", "1");
  expect(await tabelas()).toEqual(semASessaoPublica);

  // Desfaz a do histórico na plataforma: só a tabela dele sai.
  migrar("down", "1");
  expect(await tabelas()).toEqual(
    semASessaoPublica.filter((tabela) => tabela !== "acoes_na_plataforma"),
  );

  // Desfaz a da Sessão na plataforma: a tabela dela sai.
  migrar("down", "1");
  expect(await tabelas()).toEqual(
    semASessaoPublica.filter(
      (tabela) =>
        !["sessoes_na_plataforma", "acoes_na_plataforma"].includes(tabela),
    ),
  );

  // Desfaz a do cofre: a tabela das credenciais sai.
  migrar("down", "1");
  expect(await tabelas()).toEqual(
    semASessaoPublica.filter(
      (tabela) =>
        ![
          "credenciais",
          "sessoes_na_plataforma",
          "acoes_na_plataforma",
        ].includes(tabela),
    ),
  );

  // Desfaz a do resultado no Funil: as tabelas de resultados e avisos saem,
  // e as colunas novas também.
  migrar("down", "1");
  const comLogin = await tabelas();
  expect(comLogin).toEqual(
    semASessaoPublica.filter(
      (tabela) =>
        ![
          "resultados_dos_itens",
          "avisos",
          "credenciais",
          "sessoes_na_plataforma",
          "acoes_na_plataforma",
        ].includes(tabela),
    ),
  );
  expect(await colunas("funil")).not.toContain("movido_por");
  expect(await colunas("funil")).not.toContain("resultado");
  expect(await colunas("editais")).not.toContain("resultados_conferidos_em");

  expect(await colunas("editais")).toContain("resumo");
  expect(await colunas("editais")).toContain("exigencias");
  expect(await colunas("empresas")).toContain("sancoes");
  expect(await colunas("coletas")).not.toContain("resumos_gerados");
  expect(await colunas("coletas")).toContain("sumidos");
  expect(await colunas("conferencias")).toContain("sumiu_da_listagem_em");

  expect(await colunas("usuarios")).toContain("empresa_id");
  expect(await colunas("conferencias_na_origem")).toEqual(
    expect.arrayContaining([
      "estado",
      "motivo",
      "confirmado_em",
      "valido_ate",
      "tentativa_resultado",
      "url_final",
    ]),
  );

  expect(await colunas("coletas")).toContain("qualidade");
  expect(await colunas("editais")).toContain("arquivos_coletados_em");

  // Desfaz a da separação de arquivos: só a coluna sai.
  migrar("down", "1");
  expect(await tabelas()).toEqual(comLogin);
  expect(await colunas("editais")).not.toContain("arquivos_coletados_em");

  // Editais já com detalhes_coletados_em ganham arquivos_coletados_em ao refazer.
  await noBanco(
    BANCO,
    `
      INSERT INTO editais (numero_controle_pncp, dados_pncp, detalhes_coletados_em)
      VALUES
        ('ida-com-detalhes', '{}', '2026-11-22T12:00:00Z'),
        ('ida-sem-detalhes', '{}', NULL);
    `,
  );
  migrar("up", "1");
  const arquivosMigrados = await noBanco(
    BANCO,
    `
      SELECT numero_controle_pncp AS numero, detalhes_coletados_em, arquivos_coletados_em
      FROM editais
      WHERE numero_controle_pncp IN ('ida-com-detalhes', 'ida-sem-detalhes')
      ORDER BY 1;
    `,
  );
  expect(arquivosMigrados.rows).toEqual([
    {
      numero: "ida-com-detalhes",
      detalhes_coletados_em: new Date("2026-11-22T12:00:00Z"),
      arquivos_coletados_em: new Date("2026-11-22T12:00:00Z"),
    },
    {
      numero: "ida-sem-detalhes",
      detalhes_coletados_em: null,
      arquivos_coletados_em: null,
    },
  ]);
  await noBanco(BANCO, "DELETE FROM editais;");
  migrar("down", "1");

  // Desfaz a da qualidade por coleta: só a coluna sai.
  migrar("down", "1");
  expect(await tabelas()).toEqual(comLogin);
  expect(await colunas("coletas")).not.toContain("qualidade");

  // Desfaz a da confirmação na origem: as colunas novas saem, a tabela
  // fica com a fase de antes.
  migrar("down", "1");
  expect(await tabelas()).toEqual(comLogin);
  expect(await colunas("conferencias_na_origem")).not.toContain("estado");
  expect(await colunas("conferencias_na_origem")).not.toContain("valido_ate");
  expect(await colunas("conferencias_na_origem")).toContain("fase");

  // As conferências de antes ganham o estado e a validade ao refazer.
  await noBanco(
    BANCO,
    `
      WITH novos AS (
        INSERT INTO editais (numero_controle_pncp, dados_pncp)
        VALUES ('ida-aberta', '{}'), ('ida-encerrada', '{}'),
          ('ida-desconhecida', '{}')
        RETURNING id, numero_controle_pncp
      )
      INSERT INTO conferencias_na_origem
        (edital_id, conferido_em, plataforma, url, fase, texto, erro)
      SELECT id, '2026-11-22T12:00:00Z', 'bll', 'https://bllcompras.com/x',
        CASE numero_controle_pncp
          WHEN 'ida-aberta' THEN 'aberta'
          WHEN 'ida-encerrada' THEN 'encerrada'
          ELSE 'desconhecida' END,
        'TEXTO',
        CASE WHEN numero_controle_pncp = 'ida-desconhecida' THEN 'status 503' END
      FROM novos;
    `,
  );
  migrar("up", "1");
  const migradas = await noBanco(
    BANCO,
    `
      SELECT editais.numero_controle_pncp AS numero, estado, confirmado_em,
        valido_ate, tentativa_resultado
      FROM conferencias_na_origem
      JOIN editais ON editais.id = conferencias_na_origem.edital_id
      ORDER BY 1;
    `,
  );
  expect(migradas.rows).toEqual([
    {
      numero: "ida-aberta",
      estado: "aceitando",
      confirmado_em: new Date("2026-11-22T12:00:00Z"),
      valido_ate: new Date("2026-11-22T15:00:00Z"),
      tentativa_resultado: "confirmado",
    },
    {
      numero: "ida-desconhecida",
      estado: "nao_confirmado",
      confirmado_em: null,
      valido_ate: null,
      tentativa_resultado: "link_indisponivel",
    },
    {
      numero: "ida-encerrada",
      estado: "nao_aceitando",
      confirmado_em: new Date("2026-11-22T12:00:00Z"),
      valido_ate: new Date("2026-11-29T12:00:00Z"),
      tentativa_resultado: "confirmado",
    },
  ]);
  await noBanco(BANCO, "DELETE FROM editais;");
  migrar("down", "1");

  // Desfaz a da reconciliação: revalidacoes sai, as colunas novas também.
  migrar("down", "1");
  const semRevalidacoes = comLogin.filter(
    (tabela) => tabela !== "revalidacoes",
  );
  expect(await tabelas()).toEqual(semRevalidacoes);
  expect(await colunas("coletas")).not.toContain("sumidos");
  expect(await colunas("coletas")).not.toContain("obsoletos");
  expect(await colunas("conferencias")).not.toContain("sumiu_da_listagem_em");

  // Desfaz a do funil: a tabela sai, as outras ficam.
  migrar("down", "1");
  const semFunil = semRevalidacoes.filter((tabela) => tabela !== "funil");
  expect(await tabelas()).toEqual(semFunil);

  // Desfaz a dos atos da compra: as três tabelas saem, as outras ficam.
  migrar("down", "1");
  const semAtos = semFunil.filter(
    (tabela) =>
      !["atos_da_compra", "coletas_de_atos", "cargas_de_atos"].includes(tabela),
  );
  expect(await tabelas()).toEqual(semAtos);

  // Desfaz a das conferências na origem: a tabela sai, as outras ficam.
  migrar("down", "1");
  const semConferenciasNaOrigem = semAtos.filter(
    (tabela) => tabela !== "conferencias_na_origem",
  );
  expect(await tabelas()).toEqual(semConferenciasNaOrigem);

  // Desfaz a das conferências dos editais: a tabela sai, as outras ficam.
  migrar("down", "1");
  const semConferencias = semConferenciasNaOrigem.filter(
    (tabela) => tabela !== "conferencias",
  );
  expect(await tabelas()).toEqual(semConferencias);

  // Desfaz a dos documentos da empresa: a tabela sai, as outras ficam.
  migrar("down", "1");
  const semDocumentos = semConferencias.filter(
    (tabela) => tabela !== "documentos_empresa",
  );
  expect(await tabelas()).toEqual(semDocumentos);

  // Desfaz a que liga a empresa ao usuário: as colunas saem, o login fica.
  migrar("down", "1");
  expect(await colunas("usuarios")).not.toContain("empresa_id");
  expect(await colunas("usuarios")).not.toContain("documentos_marcados");
  expect(await tabelas()).toEqual(semDocumentos);

  // Desfaz a do login: as três tabelas saem, as outras ficam.
  migrar("down", "1");
  const login = ["usuarios", "sessoes", "logins_whatsapp"];
  const criadas = await tabelas();
  expect(criadas).toEqual(
    semDocumentos.filter((tabela) => !login.includes(tabela)),
  );

  // Desfaz a que tira os contadores de resumo da coleta: eles voltam.
  migrar("down", "1");
  expect(await colunas("coletas")).toContain("resumos_gerados");
  expect(await colunas("coletas")).toContain("resumos_com_erro");

  // Desfaz a das certidões: a tabela sai, as outras ficam.
  migrar("down", "1");
  expect(await tabelas()).toEqual(
    criadas.filter((tabela) => tabela !== "certidoes"),
  );

  // Desfaz a das sanções: as colunas saem da empresa, o resto fica.
  migrar("down", "1");
  expect(await colunas("empresas")).not.toContain("sancoes");
  expect(await colunas("empresas")).not.toContain("sancoes_conferidas_em");
  expect(await colunas("editais")).toContain("exigencias");

  // Desfaz a das exigências: a coluna sai, o resumo fica.
  migrar("down", "1");
  expect(await colunas("editais")).not.toContain("exigencias");
  expect(await colunas("editais")).toContain("resumo");

  // Desfaz a do resumo: as colunas saem, as tabelas ficam.
  migrar("down", "1");
  expect(await colunas("editais")).not.toContain("resumo");
  expect(await colunas("editais")).not.toContain("resumo_hash");
  expect(await colunas("coletas")).not.toContain("resumos_gerados");
  expect(await tabelas()).toEqual(
    criadas.filter((tabela) => tabela !== "certidoes"),
  );

  // Desfaz as duas da empresa (empresas e contatos; envios).
  migrar("down", "2");
  const semAsDaEmpresa = await tabelas();

  expect(semAsDaEmpresa).not.toContain("empresas");
  expect(semAsDaEmpresa).not.toContain("contatos");
  expect(semAsDaEmpresa).not.toContain("envios");
  expect(semAsDaEmpresa).toContain("editais");

  // Desfaz todas.
  migrar("down", "999");
  expect(await tabelas()).toEqual([]);

  migrar("up");
  expect(await tabelas()).toEqual(comTudo);
}, 120000);
