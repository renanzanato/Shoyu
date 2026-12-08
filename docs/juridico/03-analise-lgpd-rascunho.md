# Análise LGPD - Shoyu

> A análise usada na issue #73 é `03-analise-lgpd.md`. Este arquivo é o
> rascunho anterior.

> **RASCUNHO. NÃO É PARECER JURÍDICO. NÃO É ACONSELHAMENTO LEGAL.**
> Esta é uma análise preliminar para revisão por advogado ou DPO antes
> de qualquer lançamento para clientes. Nenhuma base legal indicada aqui
> deve ser tratada como definida até a revisão final. O parecer final
> precisa ser de um advogado.

## 1. Escopo

1.1. Esta análise cobre dois tratamentos: guardar a credencial gov.br
e o segundo fator, e gravar as telas das sessões no Compras.gov.br.
1.2. Fora do escopo, a validar depois: dados de editais do PNCP, dados
públicos de empresas, dados de contato comercial e dados de pagamento.
1.3. Base factual: `docs/adr/0003-shoyu-opera-na-plataforma.md` e
`docs/cofre.md`. Este rascunho não afirma que a operação é legal. Ele
organiza os fatos para o advogado ou DPO decidir.

## 2. Dados tratados

### 2.1. Credencial gov.br

- CPF da pessoa indicada pela empresa, cifrado no cofre.
- Senha gov.br dessa pessoa, cifrada no cofre, junto com o CPF.
- Tipo da credencial: gov.br próprio ou colaborador cadastrado pela
  empresa no Compras.gov.br.
- Quando o aviso de acesso foi aceito e quando a credencial foi guardada.
- Perfil de navegador por usuário e empresa, com cookies e dispositivo
  confiável do gov.br.

### 2.2. Segundo fator

- O segundo fator não fica no cofre. Não há semente TOTP guardada.
- O código do gov.br só sai do aplicativo gov.br, no celular da pessoa.
- No primeiro login, a pessoa aprova no app, ou digita no painel o
  código que o app mostra. O código passa pelo navegador uma vez e não
  fica guardado.
- O navegador do Shoyu vira dispositivo confiável do gov.br, com a
  caixa de não pedir de novo neste navegador marcada.
- O endereço da tela ao vivo do navegador, quando há captcha ou código
  pedido de novo, fica cifrado com a mesma chave do cofre, só no meio
  do login, e nunca vai para o banco em texto claro.

### 2.3. Gravação das telas das sessões

- Foto de cada passo da sessão na plataforma, com CPF, senha e código
  cobertos antes da foto.
- Endereço da tela sem a consulta, por onde o gov.br passa tíquetes.
- Estado da sessão, id do perfil de navegador e, só no meio do login,
  id do navegador e endereço dele.
- Histórico de ações por usuário e empresa, com retenção das 200 ações
  mais novas, exceto ações feitas por ordem da pessoa, que não saem.

### 2.4. O que não é guardado

- A senha e o CPF inteiro nunca são devolvidos por API. O CPF mascarado
  é calculado na hora, ao abrir o cofre.
- Nenhuma mensagem de erro leva o conteúdo da credencial.
- A gravação e o log da sessão no provedor do navegador ficam
  desligados, porque a senha passa pelo navegador.

## 3. Base legal - a validar, por tratamento

3.1. Guarda da credencial gov.br: a base legal é ponto a decidir com
advogado ou DPO. As hipóteses a avaliar são: consentimento do titular
da credencial, execução de contrato com a empresa, e cumprimento de
obrigação ligada à representação no Compras.gov.br. Nenhuma delas está
definida neste rascunho.
3.2. Ponto crítico: quem é o titular e quem consente. A credencial é de
uma pessoa física, e a empresa é outra pessoa, jurídica. O aceite dos
Termos pela empresa basta, ou é preciso consentimento próprio e
registrado do titular da credencial? A validar.
3.3. Segundo fator e dispositivo confiável: a base legal também é ponto
a decidir. A aprovação no celular é um ato do titular a cada primeiro
login, e o relogin automático depois disso é feito sem novo ato do
titular. O advogado ou DPO deve dizer se isso exige novo consentimento,
novo aprovo a cada login, ou outro limite.
3.4. Gravação das telas: a base legal é ponto a decidir. As hipóteses
a avaliar são: execução de contrato, legítimo interesse em registrar
o que foi feito em nome da empresa, e cumprimento de obrigação de
prestação de contas. Nenhuma delas está definida neste rascunho.
3.5. A gravação inclui telas que podem mostrar dados de terceiros, como
nome do pregoeiro e mensagens do chat da sessão pública. A base legal
para esses dados também precisa ser avaliada.
3.6. Dados de empresa, como CNPJ e razão social, são dados de pessoa
jurídica, e não dados pessoais por si. O CPF, a senha, o código e as
fotos com dados da pessoa são dados pessoais, e é sobre eles que esta
análise trata.

## 4. Minimização

4.1. O que já minimiza: só CPF e senha ficam no cofre, nada mais da
credencial fica no banco. O segundo fator não fica guardado. O código
passa uma vez e não fica. A foto cobre CPF, senha e código antes de ser
tirada. O endereço vai sem a consulta.
4.2. O que ainda precisa ser avaliado: o perfil de navegador guarda
cookies e dispositivo confiável, o que amplia o acesso além de uma
sessão. O histórico guarda foto de cada passo, e não só das ações com
efeito. A retenção das 200 ações mais novas pode guardar mais do que o
necessário para provar o que foi feito.
4.3. Pergunta para o DPO: dá para provar a ação com menos dados, por
exemplo com registro em texto e foto só das telas com efeito, em vez
de foto de cada passo? Se sim, o que muda no produto?
4.4. A opção do colaborador, que só abre as licitações, é a opção mais
minimizada. O gov.br próprio abre o gov.br inteiro. O produto deve
explicar essa diferença antes do aceite, e o advogado deve dizer se a
opção do colaborador deve ser a padrão.

## 5. Retenção

5.1. Credencial: fica guardada enquanto a empresa mantém o
acompanhamento e não revoga. Apagar a credencial no painel apaga a
linha de verdade, sem cópia, mesmo com a chave trocada. Deixar de
acompanhar a empresa, ou trocar por outra, também apaga a credencial
da anterior.
5.2. Histórico de ações: ficam as 200 ações mais novas por usuário e
empresa, exceto ações feitas por ordem da pessoa, que não saem.
Apagar a credencial não apaga o histórico. Trocar de empresa ou deixar
de acompanhar apaga.
5.3. Ponto a decidir com advogado ou DPO: por quanto tempo o histórico
deve ficar, e se apagar a credencial deve apagar também o histórico,
ou se o histórico deve ficar como prova do que foi feito. O prazo e a
regra de apagamento não estão definidos neste rascunho.
5.4. Perfil de navegador: apagar ou trocar a credencial, trocar de
empresa ou deixar de acompanhar marca a sessão como revogada, desliga
o navegador e apaga o perfil no provedor na hora. Se o provedor falhar,
a credencial sai mesmo assim e um cron apaga o perfil depois.

## 6. Segurança

6.1. Cifra: AES-256-GCM, com um IV novo a cada gravação. A chave é
`COFRE_CHAVE`, com 32 bytes em base64, só no ambiente, nunca no banco
nem no repositório. Quem tem só o banco não abre nada. O dado
autenticado é `credencial:<usuario_id>:<empresa_id>`, então uma
credencial copiada para outra linha não abre.
6.2. Trocar a chave invalida todas as credenciais guardadas. Os
usuários precisam guardar de novo. Em produção, a chave deve sair de
um gerenciador de segredos com rotação, e não de uma variável de
ambiente digitada à mão. Ponto a confirmar com o time de segurança.
6.3. Sem a chave, ou com outra chave, a API responde 503 com uma
mensagem neutra. O detalhe vai só para o log do servidor, sem nada da
credencial.
6.4. Perfil isolado por empresa: cada usuário e empresa tem um perfil
próprio de navegador, isolado dos outros. Os cookies e o dispositivo
confiável do gov.br ficam nele.
6.5. Live View só para quem entregou a credencial: o endereço da tela
ao vivo controla um navegador logado, vem na hora do provedor, só para
quem entregou a credencial, e nunca vai para o banco em texto claro.
Enquanto o desafio está na tela, o Shoyu não mexe em nada.
6.6. Captcha nunca é contornado. O resolvedor automático fica
desligado no provedor do navegador.
6.7. Outro usuário que escolha o mesmo CNPJ não vê nem apaga a
credencial de outro, nem vê a lista nem as fotos do histórico.
6.8. Ponto a avaliar com segurança e DPO: quem tem acesso à chave no
ambiente, quem tem acesso ao banco, quem tem acesso ao provedor do
navegador, e o que acontece se um desses acessos vazar. O plano de
resposta a incidente ainda não está escrito.

## 7. Direitos do titular

7.1. O titular da credencial é a pessoa física cujo gov.br foi
entregue. Os direitos a garantir, nos termos da LGPD, são ponto a
definir com advogado ou DPO, e incluem, no mínimo: confirmação e
acesso, correção, anonimização, bloqueio ou eliminação, portabilidade
quando aplicável, informação sobre compartilhamento, e revogação do
consentimento quando essa for a base legal.
7.2. Revogação na prática: apagar a credencial no painel apaga a linha
de verdade e encerra a sessão. A tela lembra os passos fora do Shoyu:
trocar a senha do gov.br e tirar o navegador dos dispositivos
confiáveis no app gov.br, ou tirar o colaborador no Compras.gov.br.
7.3. Ponto a decidir: quando o titular pede eliminação, o histórico de
ações também é apagado, ou fica como prova? E se a empresa pedir
eliminação, mas o titular for outra pessoa?
7.4. O canal para o titular exercer os direitos, o prazo de resposta e
o responsável pelo atendimento ainda não estão definidos. Ponto a
definir antes do lançamento.
7.5. A empresa deve indicar quem é o titular da credencial entregue, e
confirmar que essa pessoa autorizou o uso para os fins dos Termos de
Uso.

## 8. Riscos e mitigações

8.1. Risco: o cofre guarda o acesso ao gov.br inteiro de cada usuário,
que abre também INSS, Receita e imposto de renda, e não só as
licitações. Um vazamento expõe muito mais do que as licitações.
Mitigação atual: cifra AES-256-GCM, chave só no ambiente, perfil
isolado por empresa, sem senha em log ou em API. Mitigação a avaliar:
opção do colaborador como padrão, chave em gerenciador de segredos com
rotação, acesso mínimo ao ambiente e ao banco, e plano de resposta a
incidente.
8.2. Risco: vazamento da chave do cofre. Mitigação atual: chave só no
ambiente, nunca no banco nem no repositório. Falta: rotação da chave,
gerenciador de segredos, e procedimento para invalidar e pedir nova
guarda de credencial.
8.3. Risco: uso da credencial por quem não devia, por sessão esquecida
ou perfil não apagado. Mitigação atual: perfil por empresa, sessão
revogada e perfil apagado ao revogar, navegador só ligado no login,
no máximo 9 minutos enquanto espera aprovação. Falta: conferir se o
cron de perfis cobre todos os casos de falha do provedor.
8.4. Risco: gravação de tela vazar CPF, senha ou código. Mitigação
atual: cobertura antes da foto, endereço sem consulta, gravação e log
do provedor desligados. Falta: teste de cobertura em telas reais, e
revisão de quais telas mostram dados de terceiros.
8.5. Risco: Live View vazar o controle de um navegador logado.
Mitigação atual: endereço cifrado, só no meio do login, só para quem
entregou a credencial, nunca no banco. Falta: expiração curta do
endereço e registro de quem abriu a Live View.
8.6. Risco: base legal errada ou consentimento inválido. Mitigação:
não lançar até o parecer e a revisão do DPO definirem a base legal
para cada tratamento, e registrarem quem consentiu, quando e em qual
versão dos Termos.
8.7. Risco: retenção longa demais. Mitigação a definir: prazo de
retenção do histórico, regra de apagamento ao revogar, e eliminação
de fotos que não provam ação com efeito.

## 9. O que falta decidir com advogado ou DPO

- Base legal para guardar a credencial, para o segundo fator e o
  dispositivo confiável, e para gravar as telas.
- Quem consente: só a empresa, só o titular da credencial, ou os dois,
  e como registrar esse consentimento.
- Se a opção do colaborador deve ser a padrão, e se o gov.br próprio
  pode continuar como opção.
- Prazo de retenção do histórico e regra de apagamento ao revogar.
- Canal, prazo e responsável para atender os direitos do titular.
- Encarregado de dados, registro de operações de tratamento, e plano
  de resposta a incidente.
- Texto final do aviso de acesso que o usuário vê antes de guardar a
  credencial, com a explicação de que o gov.br abre outros serviços.
- Se a gravação das telas precisa de aviso próprio, além do aceite dos
  Termos.

## 10. Trava de lançamento

O lançamento para clientes fica bloqueado até existirem parecer
jurídico, termos finais e análise LGPD final, com as decisões da seção
9 registradas. O desenvolvimento não espera, mas a operação para
cliente real espera.
