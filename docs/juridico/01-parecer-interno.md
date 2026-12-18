# Parecer interno — o Shoyu opera no Compras.gov.br

> **Análise interna. Não é parecer de advogado. Não é aconselhamento legal.**
> O Renan decidiu fechar a issue #73 com esta análise, feita aqui, sem
> advogado externo. Cada frase sobre a lei cita só o trecho conferido no
> texto oficial em 08/12/2026. O que o texto não responde está marcado como
> **a confirmar**. Recomendação: um advogado revisa este documento, os
> Termos de Uso e a análise de LGPD antes do primeiro cliente pagante.

Fontes conferidas:

- [Lei nº 14.133, de 1º de abril de 2021](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2021/lei/l14133.htm), art. 155 e art. 156, caput.
- [IN SEGES/ME nº 73, de 30 de setembro de 2022](https://www.gov.br/compras/pt-br/acesso-a-informacao/legislacao/instrucoes-normativas/instrucao-normativa-seges-me-no-73-de-30-de-setembro-de-2022), art. 13, art. 18, § 2º e § 3º, e art. 19.
- [Lei nº 13.709, de 14 de agosto de 2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) (LGPD), arts. 7º, 8º, 10, 16, 18 e 46, na análise de `03-analise-lgpd.md`.

Fatos do produto: `docs/adr/0003-shoyu-opera-na-plataforma.md`, `docs/cofre.md` e o código citado em cada resposta. Os Termos publicados estão em `/termos`, versão `2026-12-08` (`models/termos.js`).

## Respostas

### 1. O art. 13, III, autoriza o Shoyu a representar a empresa?

O artigo não cria o mandato. Ele diz o que cabe ao licitante:

> responsabilizar-se formalmente pelas transações efetuadas em seu nome, assumir como firmes e verdadeiras suas propostas e seus lances, inclusive os atos praticados diretamente ou por seu representante, excluída a responsabilidade do provedor do sistema ou do órgão ou entidade promotora da licitação por eventuais danos decorrentes de uso indevido da senha, ainda que por terceiros.

Leitura interna: a instrução pressupõe que o licitante pode atuar por representante, e põe nele a responsabilidade pelas transações em seu nome, inclusive o ato desse representante. Não diz que um aceite eletrônico no Shoyu é esse mandato, nem o que falta para ele valer. **A confirmar** com advogado.

O que o produto faz: os Termos, cláusula 2, registram a autorização da empresa, limitada ao CNPJ e à aprovação de cada ato. Sem o aceite da versão publicada, o cofre não guarda a credencial.

### 2. O aceite eletrônico basta, ou falta procuração?

A IN 73/2022, no art. 13, não fala em procuração, firma reconhecida ou forma do mandato. **A confirmar.**

O produto registra quem aceitou (o Usuário da sessão), qual empresa, qual versão e quando (`aceites_dos_termos`). Isso não prova, por si, que a forma basta.

### 3. Quem deve aceitar?

O art. 13 fala no licitante. Não diz se quem aceita é qualquer Usuário do painel, só o sócio ou administrador, ou só a pessoa do gov.br. **A confirmar.**

O produto não confere o poder de quem aceita. Os Termos fazem essa pessoa declarar que tem o poder. Se ela não tinha, o efeito para a empresa e para o Shoyu está **a confirmar**.

### 4. Dá para usar o gov.br de uma pessoa física?

O art. 13, III, fala em senha e em ato de representante. Não distingue o gov.br da própria pessoa do CPF de um colaborador cadastrado no Compras.gov.br, nem trata do fato de o gov.br abrir INSS, Receita e imposto de renda. **A confirmar.**

No produto, os dois tipos existem (`govbr` e `colaborador`). A tela avisa, antes de guardar, que a senha abre o gov.br inteiro daquela pessoa. O colaborador é a opção mais restrita no Compras.gov.br, não uma conclusão jurídica. Nunca entra CPF de alguém da equipe do Shoyu.

### 5. O segundo fator e o dispositivo confiável mudam a análise?

Nada disso está no art. 13 nem no art. 19. **A confirmar** se o relogin automático, depois que o navegador vira dispositivo confiável, é admitido ou se cada login pede nova aprovação da pessoa.

O que o código faz (`docs/cofre.md`): o segundo fator não fica no cofre. No primeiro login a pessoa aprova no app ou digita no painel o código que o app mostra. O código passa uma vez e não fica guardado. Se o gov.br pede o código de novo ou mostra captcha, a sessão para e chama a pessoa. O Shoyu não contorna captcha.

### 6. Quem responde por declaração falsa? A cláusula dos Termos basta?

O art. 155 da Lei 14.133/2021 diz que **o licitante ou o contratado** será responsabilizado administrativamente por uma lista de infrações. O inciso VIII é apresentar declaração ou documentação falsa exigida para o certame, ou prestar declaração falsa durante a licitação ou a execução do contrato. O inciso V é não manter a proposta, salvo fato superveniente devidamente justificado. O art. 156 lista as sanções: advertência, multa, impedimento de licitar e contratar, e declaração de inidoneidade.

A IN 73/2022, art. 18, § 2º, diz que o licitante declara, em campo próprio do sistema, o cumprimento dos requisitos de habilitação e a conformidade da proposta. O § 3º diz que a falsidade dessa declaração sujeita o licitante às sanções da Lei 14.133/2021.

O artigo nomeia o licitante ou o contratado. Não nomeia o programa que operou a sessão, nem diz que uma cláusula contratual transfere ou afasta essa responsabilidade administrativa. A cláusula 5 dos Termos põe na empresa o conteúdo que ela aprovou, no mesmo sentido do art. 13, III (o licitante responde pelo ato do representante). Se isso basta para afastar responsabilidade do Shoyu, **a confirmar**.

### 7. Quem responde pelo lance automático feito com o Piso?

O art. 19, II, diz que os lances serão de envio automático pelo sistema, respeitado o valor final mínimo. O § 1º permite ao fornecedor alterar esse valor durante a fase de disputa, e veda, no critério de menor preço, valor superior a lance já registrado pelo fornecedor no sistema.

O art. 13, III, diz que o licitante assume como firmes e verdadeiras suas propostas e seus lances, inclusive os atos do representante.

No código, o Piso aprovado é o valor final mínimo. Sem Piso, o item fica sem lance automático. Durante a disputa, mudar o Piso é a ordem da pessoa para aquele item (`models/disputa.js`): o Shoyu atualiza a plataforma e o histórico, e a versão aprovada passa a ter o Piso novo, sem outro aprovo da proposta inteira. Um Piso maior que o lance atual da empresa é recusado. O briefing antigo dizia que essa mudança pedia novo aprovo. Isso não é o que o código faz, e o art. 19, § 1º, permite a alteração durante a disputa, com a vedação conferida acima.

Quem responde se a empresa depois diz que não queria o lance: o texto põe a responsabilidade no licitante. Se isso cobre o lance automático até o Piso que ela registrou, a leitura interna é que sim, no limite do art. 13, III. O alcance civil, fora da sanção administrativa, está **a confirmar**.

### 8. Erro de digitação, versão diferente e a foto como prova

O produto só envia a versão aprovada. Se a tela não confere com o aprovado, o envio não se completa como "enviada" (`models/envio-da-proposta.js`). Edital retificado invalida a Aprovação e pede outro aprovo.

O registro (versão aprovada e foto da tela, com a credencial coberta) é o que o Shoyu guarda. Se esse registro é prova suficiente perante a Administração ou um juiz, **a confirmar**. O art. 155 não fala em meio de prova.

### 9. Perda de prazo quando o Shoyu parou e avisou

O art. 13, IV, diz que cabe ao licitante acompanhar as operações no sistema e responsabilizar-se pelo ônus da perda de negócios diante da inobservância de mensagens emitidas pela Administração ou de sua desconexão.

O produto para e avisa no painel e por e-mail. Se esse aviso cumpre o que a instrução espera do licitante, **a confirmar**. O texto não exige um canal específico.

### 10. A gravação das telas

Não está na IN 73/2022 nem no art. 155. A análise, com o que o código guarda e apaga, está em `03-analise-lgpd.md`. O art. 46 da LGPD obriga medidas de segurança. Não diz que foto de tela é admitida, nem por quanto tempo.

### 11. Cobrança só por êxito

Não está nos artigos conferidos. O marco de êxito, o valor e o que acontece se a empresa desistir, for inabilitada ou o pregão for revogado depois da homologação estão **a confirmar** no contrato, com advogado. O produto ainda não cobra.

### 12. O que trava o lançamento para cliente real

Obrigatório antes do primeiro cliente pagante, nesta análise:

1. Revisão por advogado deste parecer, dos Termos e da análise de LGPD, inclusive se o aceite eletrônico basta como mandato e quem pode aceitá-lo.
2. Canal, prazo e responsável para o titular exercer os direitos da LGPD, e definição do encarregado.
3. Decisão sobre o histórico de telas que continua identificável depois que a credencial é apagada (art. 16 da LGPD).
4. Chave do cofre em gerenciador de segredos, com rotação, e um plano de resposta a incidente.

Pode seguir agora, sem cliente real: o desenvolvimento e os testes contra o Compras.gov.br simulado. A #114 (mapear telas com conta real) continua aberta e não é esta análise.

## Recomendações que viraram issue

Cada uma é acionável e não se resolve só com este texto:

1. Advogado revisa o parecer interno, os Termos e se o aceite eletrônico basta como mandato, antes do primeiro cliente pagante.
2. Definir canal, prazo, responsável e encarregado para os direitos do titular.
3. Decidir o que acontece com o histórico de telas quando a credencial é apagada.
4. Tirar a chave do cofre de uma variável digitada à mão e escrever o plano de incidente.

## O que este parecer não faz

Não inventa jurisprudência. Não afirma que a operação está liberada para cliente pagante. Não fecha a #114 nem a #67: a #67 também espera a licitação real de valor baixo, que este trabalho não faz.
