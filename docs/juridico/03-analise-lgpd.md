# Análise LGPD — credencial, segundo fator e telas

> **Análise interna. Não é parecer de advogado. Não é aconselhamento legal.**
> Fecha, para a issue #73, a análise que o rascunho deixava em aberto, no
> que o texto da lei e o código permitem afirmar. O que não deu para
> verificar está **a confirmar**. Um advogado ou encarregado revisa antes
> do primeiro cliente pagante.

Lei conferida em 08/12/2026: [Lei nº 13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm). Fatos: `docs/cofre.md` e o código citado. O rascunho `03-analise-lgpd-rascunho.md` erra onde diz que mudar o Piso na disputa pede outra aprovação da proposta inteira; o código não faz isso (`models/disputa.js`). Este arquivo segue o código.

## 1. Escopo

Cobre guardar a credencial gov.br, o segundo fator e o dispositivo confiável, e gravar as telas da sessão. Fora: editais do PNCP, dados cadastrais públicos de empresa, contato comercial e pagamento.

CNPJ e razão social são da pessoa jurídica. CPF, senha, código e foto com dado de pessoa são dados pessoais.

## 2. O que o código trata

### Credencial

- CPF e senha, juntos, cifrados. Nada mais da credencial fica no banco (`docs/cofre.md`, `infra/cofre.js`).
- Tipo `govbr` ou `colaborador`.
- Data em que o aviso de acesso foi aceito e em que a credencial foi guardada (`aviso_aceito_em`, `guardada_em`).
- Perfil de navegador por Usuário e empresa, com cookies e o dispositivo confiável do gov.br.

### Segundo fator

- Não há semente TOTP. O código não fica guardado.
- No primeiro login a pessoa aprova no app ou digita no painel o código que o app mostra. O código passa pelo navegador uma vez.
- O Shoyu marca "não pedir de novo neste navegador".
- O endereço da tela ao vivo fica cifrado com a chave do cofre, só no meio do login, e não vai para o banco em texto claro.

### Telas

- Foto de cada passo, com senha, CPF e código cobertos antes (`fotografar` em `infra/compras-gov.js`).
- Endereço da tela sem a consulta.
- Histórico por Usuário e empresa: as 200 ações mais novas, fora as feitas por ordem da pessoa, que não saem (`models/acoes-na-plataforma.js`).
- Apagar a credencial não apaga esse histórico. Trocar de empresa ou deixar de acompanhar apaga.

### Aceite dos Termos

- Uma linha por Usuário, empresa e versão (`aceites_dos_termos`), com a data.
- Trocar de empresa não apaga o aceite: ele volta se a pessoa escolher a empresa de novo e a versão for a mesma. A credencial da empresa anterior sai.

## 3. Base legal

O art. 7º lista as hipóteses em que o tratamento pode ocorrer. As que importam aqui, no texto conferido:

- I: consentimento do titular.
- V: execução de contrato ou de procedimentos preliminares de contrato do qual seja parte o titular, a pedido do titular.
- VI: exercício regular de direitos em processo judicial, administrativo ou arbitral.
- IX: interesses legítimos do controlador ou de terceiro, exceto se prevalecerem direitos e liberdades fundamentais do titular.

O art. 8º diz que o consentimento do inciso I é por escrito ou por outro meio que demonstre a vontade do titular, e que o ônus da prova é do controlador. Autorização genérica é nula. O consentimento pode ser revogado a qualquer momento.

O art. 10 diz que o legítimo interesse só fundamenta tratamento para finalidades legítimas, consideradas a partir de situações concretas, e que, nessa hipótese, só os dados estritamente necessários podem ser tratados, com transparência.

### Posição interna

**Credencial.** Quando quem aceita os Termos é a pessoa cujo gov.br é guardado, o aceite da versão publicada, com a cláusula de mandato e o aviso de que a conta abre o gov.br inteiro, é o meio que o produto usa para demonstrar a vontade do titular (art. 7º, I, e art. 8º). Quando o CPF é de outra pessoa, o aceite da empresa não é o consentimento desse titular. O art. 7º, V, só cabe se o titular for parte do contrato. Isso **não** está demonstrado no produto. **A confirmar** antes de guardar CPF de colaborador para cliente pagante. Os Termos pedem que quem aceita confirme a autorização dessa pessoa. Confirmação não é o consentimento do art. 8º.

**Segundo fator e dispositivo confiável.** A aprovação no celular, ou o código digitado no painel, é ato do titular no primeiro login. O relogin seguinte usa o dispositivo confiável sem novo ato. Se isso ainda cabe no consentimento dado no aceite, ou se cada login pede nova manifestação, **a confirmar**. O código em si não fica guardado.

**Telas.** A finalidade é registrar o que o Shoyu fez em nome da empresa, para a empresa ver e para o Shoyu prestar contas do ato. A hipótese interna é o art. 7º, IX, com o limite do art. 10: só o estritamente necessário, e com transparência (os Termos, cláusula 6, dizem que há foto). Foto de cada passo, e não só da ação com efeito, pode passar desse limite. **A confirmar** se o registro em texto mais a foto só da ação com efeito basta. A foto pode mostrar dado de terceiro, como o nome do pregoeiro. A base para esse dado também está **a confirmar**.

**Histórico depois de apagar a credencial.** O art. 16 diz que os dados pessoais serão eliminados após o término do tratamento, autorizada a conservação para hipóteses que incluem cumprimento de obrigação legal e, no inciso IV, uso exclusivo do controlador, vedado o acesso por terceiro, e desde que anonimizados. O código conserva a foto identificável depois que a credencial sai. Isso não se encaixa com clareza no inciso IV, porque a foto não é anonimizada. Se o art. 7º, VI (exercício regular de direitos), sustenta essa conservação, **a confirmar**. Enquanto não houver decisão, o lançamento para cliente pagante não trata essa conservação como resolvida. A recomendação virou issue.

## 4. Minimização

Já está no código: só CPF e senha no cofre; segundo fator não guardado; foto com a credencial coberta; endereço sem a consulta; outro Usuário no mesmo CNPJ não vê a credencial nem as fotos.

Ainda largo, e dito acima: perfil de navegador com dispositivo confiável; foto de cada passo; 200 ações mais novas, que podem guardar passo sem efeito.

O gov.br próprio abre a conta inteira. O colaborador restringe o Compras.gov.br ao CNPJ, não a senha do gov.br dessa pessoa. A tela diz isso antes de guardar. Não se conclui daqui que o colaborador deva ser o único tipo.

## 5. Retenção

- Credencial: enquanto a empresa é a acompanhada e a pessoa não apaga. Apagar é DELETE da linha. Trocar de empresa ou deixar de acompanhar também apaga a credencial da anterior.
- Perfil de navegador: sai na hora ao revogar; se o provedor falha, a credencial sai mesmo assim e o cron `modo=perfis` apaga o perfil depois.
- Histórico: 200 ações mais novas, mais as feitas por ordem da pessoa. Não sai com a credencial. Sai ao trocar de empresa ou deixar de acompanhar.
- Aceite dos Termos: fica, com versão e data, para a empresa. Não sai na troca de empresa.

## 6. Segurança

O art. 46 diz que os agentes de tratamento devem adotar medidas de segurança, técnicas e administrativas, aptas a proteger os dados pessoais de acessos não autorizados e de situações acidentais ou ilícitas de destruição, perda, alteração, comunicação ou qualquer forma de tratamento inadequado ou ilícito. Não lista controle mínimo.

O que existe hoje:

- AES-256-GCM, IV novo a cada gravação. Chave `COFRE_CHAVE`, 32 bytes em base64, só no ambiente. Dado autenticado `credencial:<usuario_id>:<empresa_id>`.
- Sem a chave, a API responde 503 com mensagem neutra. O log não leva a credencial.
- Trocar a chave invalida o que está guardado.
- Perfil isolado por Usuário e empresa. Navegador desliga ao entrar ou parar; no máximo 9 minutos enquanto espera a pessoa.
- Gravação e log da sessão no Browserbase desligados. Captcha não é contornado.
- A tela ao vivo só vai para quem entregou a credencial, cifrada, e não fica no banco em texto claro.

O que não existe, e a análise não trata como feito: chave em gerenciador de segredos com rotação (o `docs/cofre.md` já pede isso antes de clientes), lista de quem acessa a chave, o banco e o provedor do navegador, e plano de resposta a incidente. Isso virou issue.

## 7. Direitos do titular

O art. 18 lista, entre outros: confirmação de tratamento, acesso, correção, anonimização, bloqueio ou eliminação, portabilidade, informação de compartilhamento, informação sobre não consentir, e revogação do consentimento. O § 5º remete prazo e forma a regulamento. O prazo concreto **não** foi conferido aqui. **A confirmar** no regulamento da autoridade, antes de prometer um número de dias.

No produto, revogar é apagar a credencial no painel, que apaga a linha e encerra a sessão. A tela lembra os passos fora do Shoyu: trocar a senha e tirar o dispositivo confiável, ou tirar o colaborador. Não há canal, prazo interno nem responsável nomeado para os outros direitos do art. 18. Isso virou issue.

Eliminação pedida pelo titular não apaga, hoje, o histórico de telas. A decisão está na seção 3.

## 8. Trava

Operar para cliente pagante espera a revisão por advogado e as três decisões que viraram issue: direitos do titular e encarregado, histórico depois da revogação, e chave com plano de incidente. Teste contra o Compras.gov.br simulado não espera isso.
