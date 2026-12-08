# Briefing para parecer jurídico - Shoyu

> As respostas internas estão em `01-parecer-interno.md`. Não são parecer de
> advogado. O item 7 abaixo está desatualizado: no código, mudar o Piso
> durante a disputa é a ordem da pessoa para aquele item e não pede outro
> aprovo da proposta inteira (`models/disputa.js`).

> **RASCUNHO. NÃO É PARECER JURÍDICO. NÃO É ACONSELHAMENTO LEGAL.**
> Este documento só organiza os fatos e as perguntas para um advogado.
> O parecer final precisa ser de um advogado, com base nos fatos confirmados
> por ele e na legislação vigente na data do parecer.

## 1. Para quem é este briefing

Para o advogado contratado para emitir parecer sobre a operação do Shoyu
no Compras.gov.br, antes de qualquer lançamento para clientes. O parecer
deve responder, de forma objetiva, as perguntas da seção 4, com sim, não
ou como, e indicar o que precisa mudar no produto, nos termos de uso ou
no fluxo antes do lançamento.

## 2. O que é o Shoyu, em uma frase

O Shoyu encontra editais no PNCP para empresas, pelo CNPJ, e, com
aprovação registrada da empresa, age por ela no Compras.gov.br: envia a
proposta aprovada, acompanha a disputa e deixa o lance automático oficial
pronto com um valor final mínimo por item, chamado de Piso.

## 3. O fluxo real, passo a passo

1. A empresa acompanha um CNPJ no Shoyu e aprova, no painel, uma versão
   exata de proposta, com valor por item, marca e anexos, e um Piso por
   item, que é o valor final mínimo do lance automático.
2. Antes de guardar qualquer credencial, a empresa lê e aceita os Termos
   de Uso, que trazem mandato explícito para o Shoyu agir como seu
   representante no Compras.gov.br.
3. A empresa entrega a credencial gov.br de uma pessoa física vinculada
   a ela, ou, como opção, o CPF de um colaborador cadastrado pela empresa
   no Compras.gov.br, que só abre as licitações. Nunca entra o CPF de
   alguém da equipe do Shoyu.
4. O Shoyu guarda CPF e senha cifrados em cofre, com AES-256-GCM e chave
   só no ambiente. O segundo fator não fica no cofre: o código só sai do
   aplicativo gov.br, no celular da pessoa. No primeiro login, a pessoa
   aprova no celular, e o navegador do Shoyu vira dispositivo confiável
   do gov.br. Nos relogins, o Shoyu entra sozinho com CPF e senha do
   cofre e com o perfil confiável. Se o gov.br pedir o código de novo ou
   mostrar captcha, o Shoyu para e chama a pessoa. Ele não contorna
   captcha.
5. Logado, o Shoyu escolhe o CNPJ da empresa, se o CPF representa mais
   de uma, e só conta como logado se a tela mostra esse CNPJ. Logado
   como outra empresa, ele para.
6. O Shoyu envia só a versão da proposta que a empresa aprovou, logo
   depois do aprovo. Qualquer mudança, inclusive edital retificado, pede
   um novo aprovo. Uma nova aprovação substitui a proposta enviada até
   a abertura da sessão.
7. O Shoyu usa o lance automático oficial do Compras.gov.br, com o Piso
   de cada item como valor mínimo, conforme IN SEGES/ME 73/2022, art. 19,
   II. Sem Piso, não há lance automático naquele item. O Piso pode mudar
   durante a sessão, só com nova aprovação da empresa.
8. Na disputa, nada acontece sem aprovação da pessoa: anexar documentos
   em convocação, responder ao pregoeiro e registrar intenção de recurso.
   Se a sessão cair ou a tela mudar, o Shoyu para e chama a pessoa. Ele
   não repete nem adivinha nenhuma ação.
9. Cada ação na plataforma fica gravada com foto da tela, com CPF,
   senha e código cobertos antes da foto. A empresa vê o histórico no
   painel. A retenção é das 200 ações mais novas por usuário e empresa,
   exceto ações feitas por ordem da pessoa, que não saem.
10. A cobrança é só por êxito, com base na homologação registrada no
    PNCP, que é pública e rastreável. O resultado pelo PNCP é grátis.
    O acompanhamento da disputa, o envio e o lance são pagos, só quando
    há êxito, nos termos a validar com o advogado.
11. A empresa pode revogar a qualquer momento: apagar a credencial no
    painel apaga a linha de verdade, encerra a sessão e apaga o perfil
    do navegador. A tela lembra os passos fora do Shoyu: trocar a senha
    do gov.br e tirar o navegador dos dispositivos confiáveis no app
    gov.br, ou tirar o colaborador no Compras.gov.br.
12. Não há API oficial do Compras.gov.br para fornecedor enviar proposta,
    anexar documento ou dar lance. A operação é por sessão autenticada
    no navegador, em máquina virtual isolada, com perfil próprio por
    empresa.

Base factual: `docs/adr/0003-shoyu-opera-na-plataforma.md` e
`docs/cofre.md`. As telas reais do Compras.gov.br estão sendo mapeadas
em `docs/compras-gov-telas/`.

## 4. Perguntas objetivas que o parecer deve responder

1. O Shoyu pode agir como representante da empresa no Compras.gov.br,
   nos termos da IN SEGES/ME 73/2022, art. 13, III? Sim, não ou como?
   O que falta para essa representação ser válida?
2. O mandato precisa de procuração com poderes específicos, com firma
   reconhecida ou com outro formalismo, ou o aceite eletrônico dos
   Termos de Uso, com registro de data, hora, versão e identidade de
   quem aceitou, basta? Se não basta, qual é o instrumento mínimo?
3. Quem deve assinar ou aceitar o mandato: qualquer usuário do painel,
   só o sócio ou administrador, ou só a pessoa cujo gov.br foi entregue?
   Como o Shoyu deve conferir esse poder, e o que acontece se quem
   aceitou não tinha poder para isso?
4. O uso da credencial gov.br de uma pessoa física para praticar atos
   de uma pessoa jurídica no Compras.gov.br é admitido? Em que
   condições? O que muda se o CPF for o gov.br próprio da pessoa ou o
   CPF de um colaborador cadastrado pela empresa no Compras.gov.br?
5. O segundo fator e o dispositivo confiável mudam a análise? O fato de
   o navegador do Shoyu virar dispositivo confiável do gov.br, com
   relogin automático por CPF e senha guardados, é admitido, ou exige
   nova aprovação a cada login? O que deve acontecer quando o gov.br
   pedir o código de novo?
6. Quem responde por declaração falsa prestada na plataforma, inclusive
   nos termos de aceitação e nas declarações da proposta, nos termos da
   Lei 14.133/2021, art. 155: a empresa, a pessoa física titular do
   gov.br, o Shoyu, ou mais de um? A cláusula dos Termos que transfere
   essa responsabilidade para a empresa é válida e suficiente?
7. Quem responde por um lance enviado pelo lance automático oficial com
   base no Piso informado pela empresa, inclusive lance abaixo do custo
   ou lance que a empresa depois diz que não queria? E se o Piso mudar
   durante a sessão sem nova aprovação registrada?
8. Quem responde por lance sem Piso, por erro de digitação no valor, na
   marca ou no anexo, e por envio de versão diferente da aprovada? O
   registro de aprovação, com versão exata e foto da tela, é prova
   suficiente de que a empresa aprovou aquela versão?
9. Quem responde por perda de prazo, por sessão caída, por tela mudada
   ou por convocação não atendida, quando o Shoyu parou e avisou a
   pessoa no painel e por e-mail? O aviso por e-mail e painel é
   suficiente, ou o Shoyu precisa de outro canal?
10. A gravação das telas das sessões, com foto de cada ação e retenção
    das 200 ações mais novas, é admitida? O que deve ser coberto, por
    quanto tempo pode ficar guardado, quem pode ver, e o que deve ser
    apagado quando a credencial é revogada?
11. A cobrança só por êxito, com base na homologação no PNCP, é
    admitida? O que é êxito para fins de cobrança: homologação,
    adjudicação, assinatura do contrato ou outro marco? O que acontece
    se a empresa desistir, for inabilitada ou o pregão for revogado
    depois da homologação?
12. O que trava o lançamento? Liste, em ordem, cada condição que precisa
    estar cumprida antes de o Shoyu operar para o primeiro cliente real,
    e o que pode ser feito já, em teste, sem cliente real.

## 5. Materiais a entregar ao advogado

- Este briefing.
- `docs/adr/0003-shoyu-opera-na-plataforma.md`.
- `docs/cofre.md`.
- `docs/juridico/02-termos-de-uso-rascunho.md`.
- `docs/juridico/03-analise-lgpd-rascunho.md`.
- `docs/compras-gov-telas/`, com as telas reais mapeadas, quando prontas.

## 6. O que o parecer deve entregar

- Resposta objetiva a cada pergunta da seção 4.
- Redação sugerida, ou correção, das cláusulas de mandato,
  responsabilidade, aprovação, credencial e cobrança nos Termos de Uso.
- Lista de travas de lançamento, com o que é obrigatório e o que é
  recomendável.
- Riscos que não podem ser eliminados por contrato, e como mitigá-los.
