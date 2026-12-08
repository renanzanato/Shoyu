# Cofre da credencial do Compras.gov.br

Como o Shoyu guarda o acesso que o Usuário entrega para operar no
Compras.gov.br em nome da empresa (issue #69, ADR 0003).

## O que se guarda

- **Tipo**: `govbr` (o gov.br do próprio Usuário, o padrão) ou
  `colaborador` (um CPF que a empresa cadastra como colaborador do CNPJ no
  Compras.gov.br, que só abre as licitações: a opção mais segura). Nunca o
  CPF de alguém da equipe do Shoyu.
- **CPF e senha**, juntos, cifrados. Nada mais da credencial fica no banco.
- **Quando o aviso de acesso foi aceito** e quando a credencial foi
  guardada.

O segundo fator **não** fica no cofre. O código do gov.br só sai do
aplicativo oficial, no celular do Usuário: não há semente TOTP para
guardar. Por isso a sessão (ver "A sessão") entra uma vez com a aprovação
no celular e marca o navegador do Shoyu como **dispositivo confiável** do
gov.br. Daí em diante, ela reloga sozinha com o CPF e a senha do cofre. Se
o gov.br pedir o código de novo ou mostrar o desafio anti-robô, o Shoyu
para e chama a pessoa. Ele não contorna captcha.

## Como se cifra

- AES-256-GCM (`infra/cofre.js`), com um IV novo a cada gravação.
- A chave é `COFRE_CHAVE`: 32 bytes em base64 (`openssl rand -base64 32`),
  só no ambiente, nunca no banco nem no repositório. Quem tem só o banco
  não abre nada.
- O dado autenticado é `credencial:<usuario_id>:<empresa_id>`: uma
  credencial copiada para outra linha não abre.
- Sem a chave, ou com outra chave, a API responde 503 com uma mensagem
  neutra; o detalhe vai só para o log do servidor, sem nada da credencial. **Trocar a chave invalida todas as credenciais
  guardadas**: os Usuários precisam guardar de novo.

## De quem é

A credencial é de quem a entregou, para a empresa que ele acompanha
(`credenciais`, chave `usuario_id` + `empresa_id`). Escolher a empresa não
prova que a pessoa é dela, como nos documentos: outro Usuário que escolha o
mesmo CNPJ não vê nem apaga.

## Revogar

`DELETE /api/v1/minha-empresa/credencial` apaga a linha (DELETE de verdade,
sem cópia), sem precisar abrir o cofre: apaga mesmo com a chave trocada.
Deixar de acompanhar a empresa, ou trocar por outra, também apaga a
credencial da anterior (`models/empresa-do-usuario.js`): senão ela ficaria
no cofre sem como apagar pelo painel. Se o cofre não abre, o painel mostra
o problema e o botão de apagar. A sessão na plataforma acaba junto (ver "A
sessão"). A tela
lembra os passos de fora do Shoyu: trocar a senha do gov.br e tirar o
navegador do Shoyu dos dispositivos confiáveis no aplicativo gov.br, ou
tirar o colaborador no Compras.gov.br.

## A sessão

A Sessão na plataforma (issue #96, `models/sessao-na-plataforma.js`) é o
Shoyu logado no Compras.gov.br como a empresa.

- **Perfil por empresa**: cada Usuário e empresa tem um perfil próprio de
  navegador (`infra/navegador.js`), isolado dos outros. No Browserbase, é um
  Context. Os cookies e o dispositivo confiável do gov.br ficam nele.
- **O navegador só fica ligado no login**: enquanto espera a aprovação no
  celular ou o código, no máximo 9 minutos. Entrou ou parou: desliga, e o
  perfil fica salvo. Da próxima vez, liga de novo com o perfil.
- **Primeiro login**: o CPF e a senha do cofre. O gov.br pede o segundo
  fator, e o Shoyu espera a pessoa: ela aprova no app gov.br, ou digita no
  painel o código que o app mostra (o código passa pelo navegador uma vez e
  não fica guardado). O Shoyu marca "não pedir de novo neste navegador".
- **Relogin**: com o login caído, o Shoyu entra sozinho, com o cofre e o
  perfil confiável. Se o gov.br pedir o segundo fator de novo, a sessão
  para e espera a pessoa.
- **Como a empresa**: depois do gov.br, o Shoyu escolhe o CNPJ da empresa,
  se o CPF representa mais de uma, e só conta como logado se a tela mostra
  esse CNPJ. Logado como outra empresa, ele para.
- **Para e chama a pessoa** (ADR 0003, issue #98): CPF ou senha
  recusados, código recusado, tela desconhecida ou que não anda, navegador
  fora do ar ou espera vencida. O Shoyu desliga o navegador, não repete
  nada e manda um Aviso (painel e e-mail). Cada tentativa preenche cada
  campo uma vez só, e só a pessoa começa outra.
- **Captcha e código, pela tela ao vivo**: o captcha nunca é contornado (no
  Browserbase, o resolvedor automático fica desligado,
  `solveCaptchas: false`). Com o captcha ou o código pedido de novo, o
  navegador fica ligado, o Shoyu avisa, e a pessoa resolve na tela ao vivo
  do Browserbase (Live View), num iframe da aba Acesso. Enquanto o desafio
  está na tela, o Shoyu não mexe em nada; quando a tela anda, ele continua
  de onde ela deixou. O endereço da tela ao vivo controla um navegador
  logado: vem na hora do Browserbase, só para quem entregou a credencial, e
  nunca vai para o banco.
- **Revogar**: apagar ou trocar a credencial, trocar de empresa ou deixar de
  acompanhar marca a sessão como revogada, desliga o navegador e apaga o
  perfil no provedor na hora (`models/perfis-do-navegador.js`). Se o
  provedor falhar, a credencial sai mesmo assim e o cron (`modo=perfis`)
  apaga o perfil depois. A tabela não tem chave estrangeira para o Usuário:
  apagar a pessoa não pode sumir com a linha antes de o perfil sair do
  provedor.
- **O que fica no banco** (`sessoes_na_plataforma`): o id do perfil, o
  estado e, só no meio do login, o id do navegador e o endereço dele. O
  endereço dá o controle de um navegador logado: fica cifrado com a mesma
  chave do cofre.
- **No Browserbase**, a gravação e o log da sessão ficam desligados
  (`recordSession` e `logSession`), porque a senha passa pelo navegador. O
  registro do que o Shoyu fez é o histórico, a seguir.

## O histórico

Cada passo da Sessão na plataforma fica gravado com a foto da tela (issue
#97, ADR 0003, "Tudo fica gravado"), em `acoes_na_plataforma`.

- **A foto não mostra a credencial**: antes de fotografar, o navegador
  cobre os campos de senha, de CPF e de código e qualquer texto com o CPF,
  com ou sem pontuação (`fotografar` em `infra/compras-gov.js`). O endereço
  vai sem a consulta, por onde o gov.br passa tíquetes.
- **De quem é**: de quem entregou a credencial, para a empresa que ele
  acompanha. Outro Usuário que escolha o mesmo CNPJ não vê a lista nem as
  fotos (404).
- **Quanto fica**: as 200 ações mais novas por Usuário e empresa, fora as
  feitas por ordem da pessoa (anexar, registrar a intenção de recurso), que
  não saem nem somem do painel atrás das leituras de 5 em 5 minutos. Apagar a
  credencial não apaga o histórico: é o registro do que o Shoyu fez em nome
  da empresa. Trocar de empresa ou deixar de acompanhar apaga.
- **Sem repetir**: enquanto o painel pergunta pela aprovação no celular, a
  mesma ação seguida, na mesma sessão, entra uma vez só.

### O que ainda falta conferir no site de verdade

Nenhuma plataforma documenta as telas do login. Os seletores de
`infra/compras-gov.js` (`TELAS`) seguem o que se sabe do gov.br, e os
testes usam uma plataforma simulada com essas mesmas telas. O primeiro
login de verdade, com uma credencial real e o celular, confirma ou ajusta:
os campos do gov.br, a tela da aprovação no app, a caixa "não pedir de
novo", a página de entrada do fornecedor (`COMPRAS_GOV_ENTRADA`) e a
escolha da empresa.

## A sessão pública

Com a sessão pronta, o Shoyu também lê a sessão pública das compras em que
a empresa participa e, só com a ordem da pessoa, anexa documentos numa
convocação, registra a intenção de recurso e responde ao pregoeiro (issue #70,
`models/sessao-publica.js`, README "Sessão pública").

- **Mesmo navegador, mesma regra**: cada leitura ou envio liga o navegador
  com o perfil da empresa, reloga sozinho se o login caiu e desliga no fim
  (`operar` em `models/sessao-na-plataforma.js`). Só roda com a sessão
  pronta: parada, espera a pessoa entrar de novo pela aba Acesso.
- **Tela fora do esperado**: a fase que não aparece, a convocação sem
  prazo, a ação que a plataforma não confirma. O Shoyu para a sessão,
  chama a pessoa com um Aviso, e o que ia enviar fica `falhou`, sem
  repetir.
- **A foto** de cada tela da sessão pública passa pela mesma cobertura do
  CPF que a do login.
- **A resposta ao pregoeiro** (#85): o fornecedor só responde enquanto o
  pregoeiro está com a empresa dele selecionada, e não responde à mensagem
  para todos ([FAQ do Pregão Eletrônico, fornecedor](https://www.gov.br/compras/pt-br/acesso-a-informacao/perguntas-frequentes/perguntas-frequentes/pregao-eletronico-fornecedor)). O Manual do
  Fornecedor (dez/2022, p. 36) fala só da mensagem para todos. Campo
  fechado no envio não é tela desconhecida: nada sai, a sessão segue, e a
  pessoa manda de novo quando o pregoeiro a selecionar.
- **A conferir no site de verdade**: nenhum manual mostra as telas do
  fornecedor depois dos lances (a convocação de anexo, a habilitação, a
  intenção de recurso, o campo de resposta ao pregoeiro). `TELAS_DA_SESSAO` em `infra/compras-gov.js` segue
  a plataforma simulada, e `COMPRAS_GOV_PARTICIPACOES` é a página das
  participações. A primeira sessão de verdade confirma ou ajusta os
  seletores, os nomes das fases e o formato das horas.

## Nunca vaza

- A API nunca devolve a senha nem o CPF inteiro. O CPF mascarado é
  calculado na hora, ao abrir o cofre.
- Nenhuma mensagem de erro leva o conteúdo (`infra/cofre.js`,
  `models/cofre.js`).
- Os testes usam CPF e senha de mentira e uma chave nova a cada teste.
  `tests/sem-ia-de-verdade.js` apaga a `COFRE_CHAVE` do desenvolvimento.
  O teste da rota confere que nem o CPF nem a senha aparecem no banco ou
  no log; o da sessão confere o mesmo, e o código do app, depois de um
  login inteiro.

## Antes de abrir para clientes

A análise interna da operação, os Termos de Uso publicados em `/termos` e a
análise de LGPD estão em `docs/juridico/`. Não são parecer de advogado. A
revisão por advogado continua recomendada antes do primeiro cliente pagante.
Em produção, a chave deve sair de um gerenciador de segredos com rotação
(KMS), e não de uma variável de ambiente digitada à mão. Sem o aceite da
versão publicada dos Termos, para a empresa, o cofre não guarda a credencial.
