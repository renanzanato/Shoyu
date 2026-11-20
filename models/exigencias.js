// Exigências do edital: o que a empresa precisa apresentar ou cumprir para
// participar (certidões, atestados, balanço, amostra...). A IA lê o texto do
// arquivo principal; o código confere que cada exigência cita um trecho que
// está mesmo no edital e descarta a que não cita, para a IA não ter como
// inventar exigência. Lê sob demanda, quando alguém pede na página do
// edital, e guarda o resultado. Ver docs/exigencias-do-edital-em-pdf.md.
const database = require("../infra/database.js");
const documento = require("../infra/documento.js");
const ia = require("../infra/ia.js");
const arquivo = require("./arquivo.js");
const { CATEGORIAS } = require("./categorias-de-exigencia.js");
const { DOCUMENTOS } = require("./documentos.js");

// Muda quando a leitura muda de um jeito que exige ler de novo os editais já
// lidos. 2: cada exigência diz a qual documento do catálogo se refere
// (models/documentos.js), para o checklist da empresa. 3: junta as
// exigências de todos os arquivos candidatos (a 2 parava no primeiro que
// trazia alguma e perdia as que só o TR pede), cada uma com o seu arquivo.
const VERSAO = 3;

const FORMATO_DE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EXIGENCIAS_NO_MAXIMO = 40;
const TAMANHO_MAXIMO_DA_DESCRICAO = 200;
const TAMANHO_MAXIMO_DO_TRECHO = 400;

// Trecho mais curto que isso (só letras e números) acha lugar em qualquer
// edital ("Da habilitação") e não prova nada.
const TRECHO_NO_MINIMO = 25;

// Cerca de 340 mil tokens: o maior edital da amostra tinha 650 mil
// caracteres. Acima disso, nem manda para a IA.
const CARACTERES_NO_MAXIMO = 1_200_000;

// Página com pelo menos isso de caracteres e menos dessa fração de letras é
// planilha (de preços, de composição de custos): só números, nunca traz
// exigência, e uma só pode ter 130 mil caracteres. Nas páginas de texto dos
// editais da amostra, as letras passam da metade.
const PLANILHA_A_PARTIR_DE = 2_000;
const LETRAS_NA_PLANILHA_ABAIXO_DE = 0.3;
const PLANILHA_OMITIDA = "[Planilha de números: omitida.]";

// Ler um edital longo leva bem mais que um resumo.
const TEMPO_MAXIMO_DA_IA_MS = 180_000;

const MENSAGENS = {
  sem_exigencias:
    "O arquivo principal não traz a lista de exigências (pode ser só um aviso, a relação de itens ou um anexo). Veja os outros arquivos em Documentos.",
  sem_arquivo:
    "O edital não tem arquivo publicado no PNCP. Veja no site do órgão.",
  grande_demais:
    "O edital é longo demais para ler aqui. Veja o arquivo em Documentos.",
};

const INSTRUCOES = `Você lê editais de licitação para pequenas empresas.
Recebe o texto de um documento, página por página, em JSON, e lista o que a empresa precisa apresentar ou cumprir para participar e ser habilitada.
Responda em JSON:
- traz_exigencias: false se o documento não é o edital ou não lista exigências (por exemplo, é só um aviso, a relação de itens, uma minuta de contrato ou um projeto).
- exigencias: a lista, cada uma com:
  - categoria: "juridica" (documentos de constituição da empresa, como contrato social e procuração), "fiscal" (certidões e regularidade fiscal, social e trabalhista), "tecnica" (atestados, registro em conselho, equipe, visita técnica), "economica" (balanço, índices, capital ou patrimônio mínimo, certidão de falência) ou "proposta" (amostra, garantia, catálogo, declarações e outras exigências da proposta).
  - documento: a qual destes documentos a exigência se refere: ${Object.entries(
    DOCUMENTOS,
  )
    .map(([id, documento]) => `"${id}" (${documento.nome})`)
    .join(", ")}. Use "outro" se não for nenhum deles.
  - descricao: o que é preciso, em português simples, com no máximo ${TAMANHO_MAXIMO_DA_DESCRICAO} caracteres.
  - trecho: copie do documento, sem mudar nenhuma palavra, o trecho que traz a exigência: de 5 a 40 palavras.
Regras:
- Use só o que está no documento. Não inclua exigência que o documento não traz, nem as da lei que ele não menciona.
- Junte as exigências repetidas.
- No máximo ${EXIGENCIAS_NO_MAXIMO} exigências. Se houver mais, fique com as mais importantes para a habilitação.`;

const ESQUEMA = {
  type: "object",
  properties: {
    traz_exigencias: {
      type: "boolean",
      description: "Se o documento lista o que a empresa precisa apresentar.",
    },
    exigencias: {
      type: "array",
      items: {
        type: "object",
        properties: {
          categoria: { type: "string", enum: Object.keys(CATEGORIAS) },
          documento: { type: "string", enum: Object.keys(DOCUMENTOS) },
          descricao: { type: "string" },
          trecho: { type: "string" },
        },
        required: ["categoria", "documento", "descricao", "trecho"],
        additionalProperties: false,
      },
    },
  },
  required: ["traz_exigencias", "exigencias"],
  additionalProperties: false,
};

// Só letras e números, sem acento e em minúsculas: o trecho que a IA copia
// pode vir com outra pontuação, outra quebra de linha ou sem o hífen da
// palavra quebrada no fim da linha do PDF.
function compactar(texto) {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

// Prepara a busca dos trechos: o texto compacto do documento inteiro e onde
// começa cada página nele.
function indiceDoDocumento(paginas) {
  const inicios = [];
  let texto = "";

  for (const pagina of paginas) {
    inicios.push(texto.length);
    texto += compactar(pagina);
  }

  return { texto, inicios };
}

// A página (a partir de 1) onde o trecho começa, ou null se não está no
// documento.
function paginaDoTrecho(trecho, { texto, inicios }) {
  const posicao = texto.indexOf(compactar(trecho));

  if (posicao === -1) return null;

  return inicios.findLastIndex((inicio) => inicio <= posicao) + 1;
}

function resumir(texto) {
  return texto.length > 80 ? `${texto.slice(0, 80)}...` : texto;
}

// Por que a exigência foi recusada, ou null se ela está boa.
function motivoDaRecusa(exigencia, indice) {
  if (!exigencia || typeof exigencia !== "object") {
    return "Uma exigência não veio no formato pedido.";
  }

  const { categoria, descricao, trecho } = exigencia;

  if (!Object.hasOwn(CATEGORIAS, categoria)) {
    return `A categoria "${categoria}" não existe; use ${Object.keys(CATEGORIAS).join(", ")}.`;
  }

  if (
    typeof descricao !== "string" ||
    descricao.trim() === "" ||
    descricao.length > TAMANHO_MAXIMO_DA_DESCRICAO
  ) {
    return `A descricao precisa ter de 1 a ${TAMANHO_MAXIMO_DA_DESCRICAO} caracteres.`;
  }

  if (typeof trecho !== "string") {
    return "O trecho precisa ser texto copiado do documento.";
  }

  if (
    compactar(trecho).length < TRECHO_NO_MINIMO ||
    trecho.length > TAMANHO_MAXIMO_DO_TRECHO
  ) {
    return `O trecho "${resumir(trecho)}" é curto ou longo demais; copie de 5 a 40 palavras.`;
  }

  return null;
}

// Confere a resposta da IA contra o texto do documento. Devolve
// { traz_exigencias, exigencias, recusadas } ou null se a resposta não tem o
// formato. exigencias são as aceitas, cada uma com a página do trecho;
// recusadas são os motivos das descartadas, em frases que dá para mandar de
// volta para a IA.
function validarResposta(dados, paginas) {
  if (
    !dados ||
    typeof dados !== "object" ||
    Array.isArray(dados) ||
    typeof dados.traz_exigencias !== "boolean" ||
    !Array.isArray(dados.exigencias)
  ) {
    return null;
  }

  const indice = indiceDoDocumento(paginas);
  const aceitas = [];
  const recusadas = [];

  for (const exigencia of dados.exigencias) {
    if (aceitas.length === EXIGENCIAS_NO_MAXIMO) {
      recusadas.push(
        `A resposta tem ${dados.exigencias.length} exigências; o máximo é ${EXIGENCIAS_NO_MAXIMO}. Junte as repetidas.`,
      );
      break;
    }

    const motivo = motivoDaRecusa(exigencia);

    if (motivo !== null) {
      recusadas.push(motivo);
      continue;
    }

    const pagina = paginaDoTrecho(exigencia.trecho, indice);

    if (pagina === null) {
      recusadas.push(
        `O trecho "${resumir(exigencia.trecho)}" não está no edital. Copie o trecho exatamente como está no documento.`,
      );
      continue;
    }

    aceitas.push({
      categoria: exigencia.categoria,
      // Documento fora do catálogo não invalida a exigência: vira "outro".
      documento: Object.hasOwn(DOCUMENTOS, exigencia.documento)
        ? exigencia.documento
        : "outro",
      descricao: exigencia.descricao.trim(),
      trecho: exigencia.trecho.trim(),
      pagina,
    });
  }

  return {
    traz_exigencias: dados.traz_exigencias,
    exigencias: aceitas,
    recusadas,
  };
}

// As páginas com o texto das planilhas trocado por PLANILHA_OMITIDA, na
// mesma ordem, para a numeração das páginas não mudar.
function semPlanilhas(paginas) {
  return paginas.map((texto) => {
    if (texto.length < PLANILHA_A_PARTIR_DE) return texto;

    const letras = (texto.match(/\p{L}/gu) || []).length;

    return letras / texto.length < LETRAS_NA_PLANILHA_ABAIXO_DE
      ? PLANILHA_OMITIDA
      : texto;
  });
}

function entradaDoDocumento(paginas) {
  return {
    paginas: paginas.map((texto, indice) => ({ pagina: indice + 1, texto })),
  };
}

async function pedir(paginas, instrucoes = INSTRUCOES) {
  return ia.gerarJson({
    instrucoes,
    entrada: entradaDoDocumento(paginas),
    esquema: ESQUEMA,
    tempoMaximoMs: TEMPO_MAXIMO_DA_IA_MS,
  });
}

// Pede as exigências, com uma segunda chance se algo for recusado. Devolve
// { validada, modelo }. Lança ErroIaIndisponivel se as duas respostas
// vierem fora do formato, e os erros da IA.
async function lerComIa(paginas) {
  let resposta = await pedir(paginas);
  let validada = validarResposta(resposta.dados, paginas);

  if (validada === null || validada.recusadas.length > 0) {
    const motivos =
      validada === null
        ? "A resposta não veio no formato pedido."
        : validada.recusadas.slice(0, 5).join(" ");

    resposta = await pedir(
      paginas,
      `${INSTRUCOES}\n\nSua resposta anterior foi recusada: ${motivos} Responda de novo seguindo as regras.`,
    );

    const segunda = validarResposta(resposta.dados, paginas);

    // A segunda fora do formato: fica com a primeira, se ela tinha formato.
    if (segunda !== null) validada = segunda;
  }

  if (validada === null) {
    throw new ia.ErroIaIndisponivel("A IA respondeu fora do formato.");
  }

  return { validada, modelo: resposta.modelo };
}

// As exigências das duas listas, sem repetir a que cita o mesmo trecho (o
// TR costuma copiar a habilitação do edital).
function juntar(antes, novas) {
  const trechos = new Set(antes.map(({ trecho }) => compactar(trecho)));

  return [
    ...antes,
    ...novas.filter(({ trecho }) => !trechos.has(compactar(trecho))),
  ];
}

function resultado(situacao, campos = {}) {
  return {
    situacao,
    mensagem: null,
    arquivo: null,
    exigencias: [],
    modelo: null,
    lidas_em: new Date().toISOString(),
    versao: VERSAO,
    tentativas: [],
    ...campos,
  };
}

async function guardar(editalId, lido) {
  await database.query({
    text: "UPDATE editais SET exigencias = $2 WHERE id = $1;",
    values: [editalId, JSON.stringify(lido)],
  });
}

// Quantos arquivos do edital tentar, na ordem de models/arquivo.js (Edital,
// Aviso de Contratação Direta, Termo de Referência): se um não serve
// (minuta, escaneado, sem a lista), o próximo pode servir.
const ARQUIVOS_NO_MAXIMO = 3;

// Guardados que não valem, por um defeito nosso já corrigido: lê de novo.
// - "PDF com defeito": antes de não ficar guardado, e o leitor já recusou
//   todo PDF por um defeito nosso.
// - "longo demais" com a mensagem antiga: guardado antes de semPlanilhas,
//   quando as planilhas de números contavam no tamanho.
const MENSAGENS_SEM_VALER = [
  new documento.ErroDocumentoIlegivel("corrompido").message,
  "O edital é longo demais para ler aqui.",
];

function guardadoSemValer(guardado) {
  return (
    guardado.situacao === "ilegivel" &&
    MENSAGENS_SEM_VALER.includes(guardado.mensagem)
  );
}

// O guardado ainda vale para estes candidatos? Lido: se o arquivo de onde
// leu continua entre eles. Não lido: se já tentou exatamente estes (o
// guardado de antes das tentativas tentou só o arquivo dele).
function guardadoVale(guardado, candidatos) {
  if (!guardado || guardado.versao !== VERSAO || guardadoSemValer(guardado)) {
    return false;
  }

  const urls = candidatos.map((candidato) => candidato.url);

  if (guardado.situacao === "lidas") {
    return urls.includes(guardado.arquivo?.url);
  }

  const tentados = guardado.tentativas
    ? guardado.tentativas.map((tentativa) => tentativa.url)
    : [guardado.arquivo?.url];

  return (
    tentados.length === urls.length &&
    tentados.every((url, indice) => url === urls[indice])
  );
}

function tentativa(lido, { etapa, motivo, mensagem }) {
  return { titulo: lido.titulo, url: lido.url, etapa, motivo, mensagem };
}

function temporaria({ motivo }) {
  return documento.ehTemporario(motivo);
}

// Lê as exigências de cada um dos até ARQUIVOS_NO_MAXIMO arquivos do edital
// e junta as listas: o TR costuma pedir o que o edital não repete. Minuta,
// projeto e planilha só entram se nenhum arquivo antes trouxe a lista. Se
// já foram lidas (ou já tentou estes arquivos) nesta VERSAO, devolve o
// guardado sem baixar nem chamar a IA. Devolve null se o edital não existe,
// ou { situacao, mensagem, arquivo, exigencias, modelo, lidas_em, versao,
// tentativas }:
// - "lidas": exigencias tem a lista (cada uma com categoria, documento,
//   descricao, trecho, pagina e o arquivo { titulo, url } de onde saiu);
//   `arquivo` é o primeiro que trouxe exigências;
// - "sem_exigencias": nenhum arquivo traz a lista;
// - "ilegivel": não deu para ler nenhum (mensagem diz por quê, a do
//   primeiro);
// - "sem_arquivo": o edital não tem arquivo no PNCP.
// tentativas: os arquivos que não serviram, cada um com a etapa (download,
// leitura ou ia), o motivo e a mensagem. Se algum falhou por motivo
// temporário, não guarda: tenta de novo depois.
// Lança ErroIaNaoConfigurada, ErroLimiteDaIa e ErroIaIndisponivel.
async function ler(editalId) {
  if (typeof editalId !== "string" || !FORMATO_DE_UUID.test(editalId)) {
    return null;
  }

  const encontrado = await database.query({
    text: "SELECT exigencias FROM editais WHERE id = $1;",
    values: [editalId],
  });

  if (encontrado.rowCount === 0) return null;

  const guardado = encontrado.rows[0].exigencias;
  const candidatos = await arquivo.candidatos(editalId, ARQUIVOS_NO_MAXIMO);

  if (candidatos.length === 0) {
    return resultado("sem_arquivo", { mensagem: MENSAGENS.sem_arquivo });
  }

  if (guardadoVale(guardado, candidatos)) return guardado;

  if (!ia.configurada()) throw new ia.ErroIaNaoConfigurada();

  const tentativas = [];
  let semExigencias = null;
  let lidas = null;

  for (const candidato of candidatos) {
    // Minuta, projeto ou planilha (pelo nome) só servem se nenhum arquivo
    // antes trouxe a lista: as obrigações do contrato não são exigências.
    if (lidas && documento.prioridadeDoNome(candidato.titulo ?? "") === 3) {
      continue;
    }

    const lido = {
      titulo: candidato.titulo,
      url: candidato.url,
      no_zip: null,
      paginas_com_ocr: [],
    };
    let extraido;

    try {
      extraido = await documento.extrairTexto(
        await documento.baixar(candidato.url),
      );
    } catch (erro) {
      if (!(erro instanceof documento.ErroDocumentoIlegivel)) throw erro;

      tentativas.push(
        tentativa(lido, {
          etapa: erro.etapa,
          motivo: erro.motivo,
          mensagem: erro.message,
        }),
      );
      continue;
    }

    lido.no_zip = extraido.arquivoNoZip;
    // As páginas que eram imagem e vieram do OCR (infra/ocr.js).
    lido.paginas_com_ocr = extraido.paginasComOcr;

    const paginas = semPlanilhas(extraido.paginas);
    const caracteres = paginas.reduce((soma, p) => soma + p.length, 0);

    if (caracteres > CARACTERES_NO_MAXIMO) {
      tentativas.push(
        tentativa(lido, {
          etapa: "leitura",
          motivo: "longo_demais",
          mensagem: MENSAGENS.grande_demais,
        }),
      );
      continue;
    }

    const { validada, modelo } = await lerComIa(paginas);

    if (validada.traz_exigencias && validada.exigencias.length > 0) {
      const doArquivo = validada.exigencias.map((exigencia) => ({
        ...exigencia,
        arquivo: { titulo: lido.titulo, url: lido.url },
      }));

      lidas ??= resultado("lidas", { arquivo: lido, modelo, tentativas });
      lidas.exigencias = juntar(lidas.exigencias, doArquivo);
      continue;
    }

    tentativas.push(
      tentativa(lido, {
        etapa: "ia",
        motivo: "sem_exigencias",
        mensagem: MENSAGENS.sem_exigencias,
      }),
    );
    semExigencias ??= { lido, modelo };
  }

  // Algum arquivo falhou por motivo temporário: não guarda, nem a lista
  // dos outros, que pode estar sem o que só ele pede. Lê de novo depois.
  const guardavel = !tentativas.some(temporaria);

  if (lidas) {
    if (guardavel) await guardar(editalId, lidas);

    return lidas;
  }

  const final = semExigencias
    ? resultado("sem_exigencias", {
        mensagem: MENSAGENS.sem_exigencias,
        arquivo: semExigencias.lido,
        modelo: semExigencias.modelo,
        tentativas,
      })
    : resultado("ilegivel", {
        mensagem: tentativas[0].mensagem,
        arquivo: {
          titulo: tentativas[0].titulo,
          url: tentativas[0].url,
          no_zip: null,
          paginas_com_ocr: [],
        },
        tentativas,
      });

  if (guardavel) await guardar(editalId, final);

  return final;
}

// O que a lista de editais precisa para dizer quantos documentos faltam:
// as exigências só com categoria, documento e descrição (sem trecho nem
// página), ou null se o edital não foi lido nesta VERSAO ou não trouxe a
// lista de exigências.
function paraLista(guardado) {
  if (guardado?.versao !== VERSAO || guardado.situacao !== "lidas") {
    return null;
  }

  return guardado.exigencias.map(({ categoria, documento, descricao }) => ({
    categoria,
    documento,
    descricao,
  }));
}

exports.paraLista = paraLista;
exports.VERSAO = VERSAO;
exports.CATEGORIAS = CATEGORIAS;
exports.INSTRUCOES = INSTRUCOES;
exports.validarResposta = validarResposta;
exports.entradaDoDocumento = entradaDoDocumento;
exports.semPlanilhas = semPlanilhas;
exports.ler = ler;
