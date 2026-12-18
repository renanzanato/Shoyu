const database = require("../infra/database.js");
const empresaDoUsuario = require("./empresa-do-usuario.js");

// Os Termos de Uso publicados em /termos (issue #73). A versão entra no
// aceite: uma versão nova pede outro aceite antes de guardar a credencial.
// Análise interna, não parecer de advogado. A revisão por advogado, antes
// do primeiro cliente pagante, fica numa issue ligada à #73.

const VERSAO = "2026-12-08";

const AVISO =
  "Análise interna do Shoyu. Não é parecer de advogado. Antes do primeiro cliente pagante, um advogado revisa este texto.";

// O que a página mostra e o que a empresa aceita. Cada parágrafo é uma
// frase do texto publicado. O que a lei citada não responde fica marcado
// como "a confirmar".
const CLAUSULAS = [
  {
    titulo: "1. Objeto",
    paragrafos: [
      "O Shoyu encontra editais no PNCP para a empresa, pelo CNPJ, e, com a aprovação registrada dela, age por ela no Compras.gov.br: envia a proposta aprovada, acompanha a disputa e a habilitação e deixa o lance automático oficial pronto, com o Piso de cada item.",
      "O Piso é o valor final mínimo do lance automático. A IN SEGES/ME 73/2022, art. 19, II, diz que os lances serão de envio automático pelo sistema, respeitado o valor final mínimo. Sem Piso, não há lance automático naquele item.",
      "Não há API oficial do Compras.gov.br para o fornecedor enviar proposta, anexar documento ou dar lance. A operação é uma sessão autenticada no navegador, em nome da empresa, nos limites do mandato da cláusula 2.",
    ],
  },
  {
    titulo: "2. Mandato",
    paragrafos: [
      "Pelo aceite destes Termos, a empresa autoriza o Shoyu a agir como seu representante no Compras.gov.br, só para o CNPJ do aceite e só dentro da aprovação registrada de cada ato.",
      "O mandato autoriza, sempre dentro dessa aprovação: entrar com a credencial guardada e escolher o CNPJ; enviar a proposta aprovada; substituir a enviada por uma versão nova até a abertura da sessão; acompanhar a disputa e a habilitação e avisar a empresa; cadastrar o Piso como valor final mínimo; e, só com ordem da empresa, anexar documento, responder ao pregoeiro e registrar intenção de recurso.",
      "A IN SEGES/ME 73/2022, art. 13, III, diz que cabe ao licitante responsabilizar-se formalmente pelas transações efetuadas em seu nome e assumir como firmes e verdadeiras suas propostas e seus lances, inclusive os atos praticados diretamente ou por seu representante. A instrução não diz que o aceite eletrônico destes Termos basta como mandato, nem se é preciso procuração. Isso está a confirmar por advogado, antes do primeiro cliente pagante.",
      "Quem aceita declara ter poder para dar este mandato em nome da empresa. O Shoyu não confere esse poder. Quem deve assinar, e o que acontece se quem aceitou não tinha poder, está a confirmar.",
      "Nunca entra o CPF de alguém da equipe do Shoyu. A credencial é o gov.br da pessoa indicada pela empresa, ou um CPF que a empresa cadastrou como colaborador no Compras.gov.br.",
    ],
  },
  {
    titulo: "3. O que o Shoyu não faz sem ordem",
    paragrafos: [
      "Sem aprovação registrada, o Shoyu não envia nem altera proposta, não define Piso, não anexa documento, não responde ao pregoeiro e não registra intenção de recurso.",
      "Se a sessão cair, a tela mudar, o gov.br pedir o código de novo ou mostrar captcha, o Shoyu para e chama a pessoa. Ele não repete, não adivinha e não contorna captcha.",
      "O Shoyu não usa motor de lance próprio. Quem dá o lance é o sistema do Compras.gov.br, até o valor final mínimo.",
    ],
  },
  {
    titulo: "4. Credencial e segundo fator",
    paragrafos: [
      "A empresa entrega CPF e senha, cifrados no cofre. O segundo fator não fica no cofre: o código só sai do aplicativo gov.br. No primeiro login a pessoa aprova no celular, ou digita no painel o código que o app mostra, e o navegador do Shoyu vira dispositivo confiável. Depois, o Shoyu entra sozinho com o cofre e esse navegador. Se o gov.br pedir o código de novo, a sessão para.",
      "O gov.br do próprio Usuário abre o gov.br inteiro, não só as licitações. O CPF colaborador é a opção mais restrita no produto, porque o acesso no Compras.gov.br fica no CNPJ, mas a senha continua sendo a do gov.br daquela pessoa. Se essa diferença muda a análise jurídica, está a confirmar.",
      "Apagar a credencial no painel apaga a linha na hora, encerra a sessão e apaga o perfil do navegador. Fora do Shoyu, a empresa troca a senha do gov.br e tira o navegador dos dispositivos confiáveis, ou tira o colaborador no Compras.gov.br. Trocar de empresa ou deixar de acompanhar também apaga a credencial da empresa anterior.",
    ],
  },
  {
    titulo: "5. Responsabilidade",
    paragrafos: [
      "A Lei 14.133/2021, art. 155, diz que o licitante ou o contratado será responsabilizado administrativamente por infrações, entre elas não manter a proposta, salvo fato superveniente justificado (inciso V), e apresentar declaração ou documentação falsa ou prestar declaração falsa durante a licitação ou a execução do contrato (inciso VIII). A IN 73/2022, art. 18, § 3º, diz que a falsidade da declaração feita no sistema sujeita o licitante às sanções dessa lei.",
      "A empresa responde pelo conteúdo que aprovou: preço, marca, anexos, declarações e Piso. A instrução, no art. 13, III, põe essa responsabilidade no licitante, inclusive quanto a ato do representante. Se a cláusula basta para afastar responsabilidade do Shoyu, está a confirmar.",
      "Durante a disputa a empresa pode mudar o Piso de um item. Essa mudança é a ordem dela para aquele item: o Shoyu atualiza o valor final mínimo na plataforma e grava no histórico, sem pedir outro aprovo da proposta inteira. A IN 73/2022, art. 19, § 1º, I, veda, no critério de menor preço, valor final mínimo superior a lance já registrado pelo fornecedor. O Shoyu recusa um Piso maior que o lance atual da empresa.",
      "A IN 73/2022, art. 13, IV, diz que cabe ao licitante acompanhar as operações no sistema e responsabilizar-se pelo ônus da perda de negócios diante da inobservância de mensagens da Administração ou de sua desconexão. Quando o Shoyu para e avisa no painel e por e-mail, a empresa é quem segue. Se esse aviso basta, está a confirmar.",
    ],
  },
  {
    titulo: "6. Aprovação e histórico",
    paragrafos: [
      "O Shoyu só envia a versão da proposta que a empresa aprovou. Qualquer mudança, inclusive edital retificado, pede um novo aprovo. O envio acontece logo depois do aprovo. Uma nova aprovação substitui a proposta enviada até a abertura da sessão.",
      "Cada ação na plataforma fica gravada com a foto da tela. A foto cobre senha, CPF e código. A empresa vê o histórico no painel. Ficam as 200 ações mais novas por Usuário e empresa, fora as feitas por ordem da pessoa, que não saem. Apagar a credencial não apaga esse histórico.",
    ],
  },
  {
    titulo: "7. Cobrança",
    paragrafos: [
      "O resultado pelo PNCP é grátis. O acompanhamento da disputa, o envio e o lance são pagos. O marco do que é êxito, o valor e o que acontece se a empresa desistir, for inabilitada ou o pregão for revogado não estão na IN 73/2022 nem na Lei 14.133 no trecho conferido. Estão a confirmar no contrato, com advogado, antes do primeiro cliente pagante.",
    ],
  },
  {
    titulo: "8. Dados pessoais",
    paragrafos: [
      "O tratamento da credencial, do segundo fator e das fotos de tela está em docs/juridico/03-analise-lgpd.md. Quem aceita confirma que a pessoa da credencial autorizou o uso para estes Termos, quando essa pessoa não é quem aceita.",
    ],
  },
  {
    titulo: "9. Vigência",
    paragrafos: [
      "Estes Termos valem a partir do aceite da versão publicada. Uma versão nova pede outro aceite antes de guardar a credencial. A empresa encerra o mandato apagando a credencial. O aceite fica registrado, com a versão e a data, para a empresa.",
      "Foro, lei aplicável e limite de responsabilidade do Shoyu estão a confirmar com advogado, antes do primeiro cliente pagante.",
    ],
  },
];

// O aceite da versão publicada, para a empresa que o Usuário acompanha.
// Sem aceite, o cofre não guarda a credencial (models/cofre.js).
async function daEmpresa(usuarioId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const resultado = await database.query({
    text: `
      SELECT aceito_em FROM aceites_dos_termos
      WHERE usuario_id = $1 AND empresa_id = $2 AND versao = $3;
    `,
    values: [usuarioId, empresa.id, VERSAO],
  });
  const linha = resultado.rows[0];

  return {
    versao: VERSAO,
    aceito: Boolean(linha),
    aceito_em: linha ? new Date(linha.aceito_em).toISOString() : null,
  };
}

// Registra o aceite da versão publicada. Aceitar de novo não muda a data.
async function aceitar(usuarioId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);

  await database.query({
    text: `
      INSERT INTO aceites_dos_termos (usuario_id, empresa_id, versao)
      VALUES ($1, $2, $3)
      ON CONFLICT (usuario_id, empresa_id, versao) DO NOTHING;
    `,
    values: [usuarioId, empresa.id, VERSAO],
  });

  return daEmpresa(usuarioId);
}

module.exports = {
  VERSAO,
  AVISO,
  CLAUSULAS,
  daEmpresa,
  aceitar,
  ErroSemEmpresaAcompanhada: empresaDoUsuario.ErroSemEmpresaAcompanhada,
};
