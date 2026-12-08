# Termos de Uso - Shoyu

> Substituído pelo texto publicado em `/termos`, versão `2026-12-08`
> (`models/termos.js`, `docs/juridico/02-termos-de-uso.md`). O que segue é o
> rascunho antigo. A cláusula 6.3 está errada em relação ao código: mudar o
> Piso na disputa não pede outro aprovo da proposta inteira.

> **RASCUNHO. NÃO É PARECER JURÍDICO. NÃO É ACONSELHAMENTO LEGAL.**
> Este é um rascunho para revisão por um advogado antes de qualquer uso.
> Nenhuma cláusula aqui deve ser tratada como válida ou suficiente até
> o parecer final. O parecer final precisa ser de um advogado.

> **ACEITE OBRIGATÓRIO ANTES DA CREDENCIAL.** Estes Termos precisam ser
> lidos e aceitos pela empresa antes de o Shoyu guardar qualquer
> credencial gov.br. Sem aceite registrado, não há guarda de credencial,
> não há login no Compras.gov.br e não há operação em nome da empresa.
> O aceite registra: quem aceitou, qual empresa, qual versão destes
> Termos, data e hora.

## Campo de aceite - a validar com o advogado

- [ ] Li e aceito estes Termos de Uso, inclusive o mandato da cláusula 2.
- [ ] Confirmo que tenho poder para autorizar o Shoyu a agir em nome da
      empresa indicada, ou que vou anexar a prova desse poder, conforme
      a cláusula 2.
- [ ] Entendo que a responsabilidade pelo conteúdo da proposta, pelas
      declarações e pelo Piso é da empresa, conforme a cláusula 5.
- [ ] Entendo que o Shoyu só age com aprovação registrada, conforme a
      cláusula 6.
- Nome de quem aceita: ____________________
- Empresa - CNPJ: ____________________
- Data e hora do aceite: ____________________
- Versão dos Termos: ____________________

## 1. Objeto

1.1. O Shoyu é uma plataforma que encontra editais no PNCP para a
empresa, pelo CNPJ, e, com aprovação registrada da empresa, age por ela
no Compras.gov.br.
1.2. O objeto inclui: enviar a proposta aprovada, acompanhar a disputa
e a habilitação, e deixar o lance automático oficial pronto, com o Piso
por item.
1.3. O Piso é o valor final mínimo do lance automático por item, nos
termos da IN SEGES/ME 73/2022, art. 19, II. Sem Piso, não há lance
automático naquele item.
1.4. O resultado pelo PNCP é grátis. O acompanhamento da disputa, o
envio e o lance são pagos, só por êxito, conforme a cláusula 8.
1.5. Não há API oficial do Compras.gov.br para fornecedor enviar
proposta, anexar documento ou dar lance. A operação é por sessão
autenticada no navegador, em nome da empresa, conforme a cláusula 2.

## 2. Mandato e poderes

2.1. Pelo aceite destes Termos, a empresa nomeia o Shoyu como seu
representante para atuar em seu nome no Compras.gov.br, nos limites
deste mandato e das aprovações registradas da cláusula 6.
2.2. O mandato autoriza o Shoyu, sempre dentro da aprovação registrada
para cada ato, a:
(a) entrar no Compras.gov.br com a credencial guardada, escolher o CNPJ
da empresa e manter a sessão;
(b) enviar a proposta aprovada, com valor por item, marca e anexos
aprovados;
(c) substituir a proposta enviada por nova versão aprovada, até a
abertura da sessão;
(d) acompanhar a disputa e a habilitação, ler o chat do pregoeiro, as
convocações e os prazos, e avisar a empresa;
(e) deixar o lance automático oficial pronto, com o Piso por item
aprovado;
(f) anexar documentos em convocação, só com aprovação da empresa;
(g) responder ao pregoeiro, só com aprovação da empresa e com o texto
aprovado por ela;
(h) registrar intenção de recurso, só com aprovação da empresa e com o
motivo aprovado por ela.
2.3. A validade formal deste mandato eletrônico, inclusive se precisa de
procuração com poderes específicos ou de outro instrumento, é ponto a
validar no parecer jurídico. Até o parecer, este mandato é rascunho e
não autoriza operação para cliente real.
2.4. Quem aceita estes Termos declara ter poder para dar este mandato
em nome da empresa. Se o advogado exigir prova desse poder, a empresa
deve apresentá-la antes de guardar a credencial.
2.5. O mandato vale só para o CNPJ indicado no aceite e só para a
credencial guardada para esse CNPJ. Trocar de empresa encerra o mandato
para a empresa anterior.
2.6. Nunca entra o CPF de alguém da equipe do Shoyu. A credencial é a
gov.br da pessoa indicada pela empresa, ou o CPF de colaborador
cadastrado pela empresa no Compras.gov.br.

## 3. O que o Shoyu nunca faz sem aprovação

3.1. O Shoyu nunca, sem aprovação registrada da empresa:
(a) envia ou altera proposta;
(b) define ou altera Piso;
(c) anexa documento;
(d) responde ao pregoeiro;
(e) registra intenção de recurso;
(f) assume compromisso, preço ou condição que a empresa não aprovou.
3.2. Na disputa, nada acontece sem a pessoa aprovar. Se a sessão cair,
a tela mudar, o gov.br pedir o código de novo ou mostrar captcha, o
Shoyu para e chama a pessoa. Ele não repete nem adivinha nenhuma ação.
3.3. O Shoyu não contorna captcha. Com captcha ou código pedido de
novo, o navegador fica parado e a pessoa resolve na tela ao vivo.
3.4. O Shoyu não usa motor de lance próprio. O lance é o lance
automático oficial do Compras.gov.br, com o Piso aprovado.

## 4. Credencial gov.br e segundo fator

4.1. A empresa entrega CPF e senha gov.br, que ficam cifrados em cofre,
com AES-256-GCM e chave só no ambiente. Nada mais da credencial fica
no banco.
4.2. O segundo fator não fica no cofre. O código só sai do aplicativo
gov.br, no celular da pessoa. No primeiro login, a pessoa aprova no
celular, e o navegador do Shoyu vira dispositivo confiável do gov.br.
4.3. Nos relogins, o Shoyu entra sozinho com CPF e senha do cofre e com
o perfil confiável. Se o gov.br pedir o código de novo, a sessão para
e espera a pessoa.
4.4. A empresa entende que a credencial gov.br abre o gov.br inteiro
da pessoa, e não só as licitações, o que inclui outros serviços
vinculados a esse gov.br. A opção do colaborador, que só abre as
licitações, é a opção mais restrita, a validar com o advogado.
4.5. A empresa pode revogar a qualquer momento, no painel, apagando a
credencial. Apagar a credencial encerra a sessão e apaga o perfil do
navegador. A empresa também deve, fora do Shoyu, trocar a senha do
gov.br e tirar o navegador dos dispositivos confiáveis no app gov.br,
ou tirar o colaborador no Compras.gov.br.
4.6. Deixar de acompanhar a empresa, ou trocar por outra, também apaga
a credencial da empresa anterior.
4.7. O Shoyu nunca devolve a senha nem o CPF inteiro por API, e nenhuma
mensagem de erro leva o conteúdo da credencial.

## 5. Responsabilidade da empresa

5.1. A responsabilidade pelo conteúdo da proposta, pelo valor, pela
marca, pelos anexos, pelas declarações prestadas na plataforma e pelo
resultado é da empresa. Esta cláusula é rascunho e precisa ser validada
no parecer jurídico, inclusive quanto à responsabilidade por declaração
falsa e por lance, nos termos da Lei 14.133/2021, art. 155.
5.2. A empresa responde pelo Piso que aprovou, inclusive por lance
abaixo do custo e por lance que depois ela diga que não queria, quando
o lance seguiu o Piso aprovado e registrado.
5.3. A empresa responde por erro de digitação no valor, na marca ou no
anexo que ela aprovou, e por envio de versão que ela aprovou.
5.4. A empresa deve conferir a versão exata da proposta, o Piso por
item e os anexos antes de aprovar. O aprovo registrado, com versão
exata e foto da tela, é o registro do que foi aprovado.
5.5. A empresa deve manter seu cadastro no SICAF e suas certidões em
dia, e informar ao Shoyu qualquer fato que impeça sua participação.
5.6. A empresa responde por perda de prazo quando o Shoyu parou e
avisou a pessoa no painel e por e-mail, e a pessoa não agiu. O canal
de aviso e o prazo de resposta são pontos a validar no parecer.

## 6. Aprovação registrada antes de cada ação

6.1. O Shoyu só envia a versão da proposta que a empresa aprovou.
Qualquer mudança, inclusive edital retificado, pede um novo aprovo.
6.2. O envio acontece logo depois do aprovo. Uma nova aprovação
substitui a proposta enviada até a abertura da sessão.
6.3. O Piso pode mudar durante a sessão, só com nova aprovação da
empresa.
6.4. Anexar documentos, responder ao pregoeiro e registrar intenção de
recurso só acontecem com aprovação da empresa, com o conteúdo exato
aprovado.
6.5. Cada ação na plataforma fica gravada com foto da tela, com CPF,
senha e código cobertos antes da foto. A empresa vê o histórico no
painel.

## 7. Gravação das sessões

7.1. Cada passo da sessão na plataforma fica gravado com foto da tela,
em histórico próprio por usuário e empresa. Outro usuário que escolha
o mesmo CNPJ não vê a lista nem as fotos.
7.2. A foto não mostra a credencial: antes de fotografar, o navegador
cobre os campos de senha, de CPF e de código e qualquer texto com o CPF.
7.3. A retenção é das 200 ações mais novas por usuário e empresa,
exceto ações feitas por ordem da pessoa, que não saem. Apagar a
credencial não apaga o histórico, que é o registro do que o Shoyu fez
em nome da empresa. Trocar de empresa ou deixar de acompanhar apaga.
A retenção final é ponto a validar com o advogado e com a análise LGPD.
7.4. A gravação e o log da sessão no provedor do navegador ficam
desligados, porque a senha passa pelo navegador. O registro do que o
Shoyu fez é o histórico do painel.

## 8. Cobrança só por êxito

8.1. O Shoyu cobra só por êxito. O marco de êxito é a homologação
registrada no PNCP, que é pública e rastreável, salvo outro marco
definido no parecer jurídico e no contrato de cada cliente.
8.2. O valor por êxito, o teto por vitória e a forma de pagamento são
definidos no plano contratado e precisam ser confirmados no parecer.
8.3. Não há cobrança se não houver êxito, nos termos do marco da
cláusula 8.1.
8.4. O que acontece se a empresa desistir, for inabilitada ou o pregão
for revogado depois da homologação é ponto a validar no parecer.

## 9. LGPD e dados pessoais

9.1. O Shoyu trata CPF e senha gov.br, fotos de tela das sessões e
dados de contato da empresa, nos limites destes Termos e da análise
LGPD em `docs/juridico/03-analise-lgpd-rascunho.md`.
9.2. A base legal, a minimização, a retenção e os direitos do titular
são pontos a validar com advogado ou DPO, antes do lançamento.
9.3. A empresa indica quem é o titular da credencial gov.br entregue,
e confirma que essa pessoa autorizou o uso da credencial para os fins
destes Termos.

## 10. Vigência e rescisão

10.1. Estes Termos valem a partir do aceite registrado e enquanto a
empresa mantiver credencial guardada ou operação ativa no Shoyu.
10.2. A empresa pode rescindir a qualquer momento, apagando a
credencial no painel, o que encerra o mandato e a sessão.
10.3. O Shoyu pode suspender a operação, sem aviso prévio, se a
sessão cair, a tela mudar, o gov.br pedir o código de novo, houver
captcha, ou houver risco para a empresa ou para o Shoyu. Nesse caso,
ele avisa a empresa no painel e por e-mail.
10.4. A rescisão não apaga o histórico de ações já feitas, que é o
registro do que o Shoyu fez em nome da empresa, salvo decisão em
contrário no parecer jurídico.

## 11. Disposições finais - a validar

11.1. Foro, lei aplicável, limitação de responsabilidade do Shoyu,
suporte, disponibilidade e canal de contato são pontos a definir com
o advogado antes do lançamento.
11.2. Em caso de conflito entre este rascunho e o parecer jurídico
final, vale o parecer e a versão final dos Termos aprovada por ele.
11.3. O lançamento para clientes fica bloqueado até existirem parecer
jurídico, termos finais e análise LGPD final.
