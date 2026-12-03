// Declarações que quase todo edital da Lei 14.133/2021 pede, como saem na
// página de proposta. O texto é o padrão: o edital pode trazer modelo
// próprio, que vale mais. Fazem parte da versão que a empresa aprova
// (models/rascunho-da-proposta.js): mudar o texto, ou a empresa deixar de
// ser ME/EPP, pede um novo "aprovo".
function declaracoes(empresa) {
  const lista = [
    {
      titulo: "Declaração de cumprimento dos requisitos de habilitação",
      texto:
        "declara, sob as penas da lei, que cumpre plenamente os requisitos de habilitação exigidos no edital e que a proposta apresentada está em conformidade com as exigências do instrumento convocatório (art. 63, I, da Lei nº 14.133/2021).",
    },
    {
      titulo: "Declaração de inexistência de fatos impeditivos",
      texto:
        "declara, sob as penas da lei, que até a presente data inexistem fatos impeditivos para a sua habilitação no presente processo, ciente da obrigatoriedade de declarar ocorrências posteriores, e que não está suspensa, impedida ou declarada inidônea para licitar ou contratar com a Administração Pública.",
    },
    {
      titulo: "Declaração de que não emprega menor",
      texto:
        "declara, para fins do disposto no art. 7º, XXXIII, da Constituição Federal e no art. 68, VI, da Lei nº 14.133/2021, que não emprega menor de 18 anos em trabalho noturno, perigoso ou insalubre e não emprega menor de 16 anos, salvo na condição de aprendiz, a partir de 14 anos.",
    },
    {
      titulo: "Declaração de reserva de cargos",
      texto:
        "declara que cumpre as exigências de reserva de cargos para pessoa com deficiência e para reabilitado da Previdência Social, previstas em lei e em outras normas específicas (art. 63, IV, da Lei nº 14.133/2021).",
    },
    {
      titulo: "Declaração de custos na proposta",
      texto:
        "declara que a proposta econômica compreende a integralidade dos custos para atendimento dos direitos trabalhistas assegurados na Constituição Federal, nas leis trabalhistas, nas normas infralegais, nas convenções coletivas de trabalho e nos termos de ajustamento de conduta vigentes na data de entrega da proposta (art. 63, § 1º, da Lei nº 14.133/2021).",
    },
    {
      titulo: "Declaração de elaboração independente de proposta",
      texto:
        "declara que a proposta apresentada foi elaborada de maneira independente, sem que o seu conteúdo tenha sido, no todo ou em parte, informado, discutido ou recebido de qualquer outro participante potencial ou de fato da licitação.",
    },
  ];

  if (empresa.me_epp) {
    lista.push({
      titulo: "Declaração de microempresa ou empresa de pequeno porte",
      texto:
        "declara, sob as penas da lei, que se enquadra como microempresa ou empresa de pequeno porte nos termos da Lei Complementar nº 123/2006, que não está incluída nas vedações do § 4º do seu art. 3º e que, no ano-calendário de realização da licitação, ainda não celebrou contratos com a Administração Pública cujos valores somados extrapolem a receita bruta máxima admitida para fins de enquadramento (art. 4º, § 2º, da Lei nº 14.133/2021).",
    });
  }

  return lista;
}

module.exports = { declaracoes };
