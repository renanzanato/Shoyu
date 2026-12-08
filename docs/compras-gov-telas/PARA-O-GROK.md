# Para colar no Grok - Mapeamento do processo de disputa do Compras.gov.br para o Shoyu

Copiar todo este arquivo e colar no Grok. Nenhum dado real, senha, CPF, código ou token está aqui.

## 1. Objetivo, correto?

Sim. Isto é só um mapeamento. O objetivo é mapear o processo de disputa do Compras.gov.br, tela por tela, para o Shoyu implementar no aplicativo. Não é para licitar de verdade, não é para enviar proposta real, não é para dar lance real.

O Shoyu encontra editais no PNCP para empresas pelo CNPJ e, com aprovação registrada da empresa, age por ela no Compras.gov.br: envia a proposta aprovada, acompanha a disputa e deixa o lance automático oficial pronto com um Piso, que é o valor final mínimo do lance automático, IN SEGES/ME 73/2022 art. 19, II, Lei 14.133/2021. A execução é 100 por cento por IA e o Shoyu cobra só por êxito.

## 2. O que já existe no repositório renanzanato/Shoyu

- `docs/adr/0003-shoyu-opera-na-plataforma.md`: decisão de operar na plataforma em nome da empresa, ordem de entrega, credencial, aprovação, lance com Piso, nada sem aprovação na disputa, tudo gravado, lançamento bloqueado até parecer jurídico, termos com mandato e análise LGPD.
- `docs/cofre.md`: credencial gov.br guardada em cofre AES-256-GCM, chave só no ambiente. Segundo fator NÃO fica no cofre, só sai do app gov.br. Primeiro login aprova no celular e o navegador vira dispositivo confiável. Se pedir código de novo ou mostrar captcha, o Shoyu para e chama a pessoa. Ele não contorna captcha.
- `infra/compras-gov.js`, objeto `TELAS`, login gov.br: captcha em iframe hcaptcha, recaptcha ou Cloudflare; CPF `input#accountId`, botão `button#enter-account-id`; senha `input#password`, botão `button#submit-button`; código `input#otpInput` ou `input[autocomplete="one-time-code"]`; texto de aprovação no app, padrão aprova no aplicativo ou app gov.br; caixa não pedir de novo neste navegador; botão Entrar com gov.br; botão Sair.
- `infra/compras-gov.js`, objeto `TELAS_DA_SESSAO`, sala de disputa, hoje só com seletores a validar na tela real, nenhum manual documenta essas telas do lado do fornecedor:
  - fase `#fase-da-compra`
  - situação `#situacao-do-fornecedor`
  - mensagem `li.mensagem`, com `.texto`, `.autor`, `.hora`, `.destino`
  - convocação `#convocacao`, prazo `.prazo`, pedidos `.pedidos li`, anexos `input[type="file"]`, botão enviar anexos
  - recurso `#recurso`, prazo `.prazo`, campo motivo, botão registrar intenção de recurso
  - resposta ao pregoeiro `#resposta-ao-pregoeiro`, campo mensagem ao pregoeiro, botão enviar mensagem, só aparece enquanto o pregoeiro está com a empresa selecionada
  - resultado da ação `[role="status"]`, feito quando o texto tem com sucesso, prazo encerrado quando o texto tem prazo encerrado
  - número da compra com 17 dígitos, UASG, modalidade, número e ano, o mesmo do parâmetro `compra=` do link do PNCP
- `infra/compras-gov.js`, seletores da tela de lances e do Piso, PR 119, issue 93, também escritos sem a tela real, e também entram na mesma revisão quando as capturas chegarem. O README do repositório diz que a tabela de lances e o campo do valor final mínimo na sala de disputa são supostos até a sala ser mapeada, issue 114:
  - lances `#lances tr[data-item]`
  - melhor lance `.melhor-lance`
  - meu lance `.meu-lance`
  - posição `.posicao`
  - valor final mínimo `.valor-final-minimo`
  - campo do mínimo, texto valor final mínimo
  - alterar mínimo, texto alterar valor final mínimo
  - leitura em `models/disputa.js`, tabela `lances_na_disputa`, com melhor lance, lance da empresa, posição e Piso por item. A página de proposta mostra uma seção Disputa com isso, e a pessoa pode mudar o Piso ali. O Shoyu nunca dá lance próprio, quem dá os lances é a plataforma, até o Piso.
  - as telas depois do Termo de Aceitação também ainda não foram mapeadas, issue 114: os testes simulados supõem os campos de valor, marca e valor final mínimo no item aberto, os anexos e um botão Salvar propostas para tudo.
  - página das participações em `COMPRAS_GOV_PARTICIPACOES`, entrada em `COMPRAS_GOV_ENTRADA`
- `models/sessao-publica.js`: leitura da sessão pública, anexar só com aprovação, registrar intenção de recurso só com aprovação, responder ao pregoeiro só com aprovação. Se a tela não é reconhecida, o Shoyu para e chama a pessoa, não adivinha.
- Merge 112: guarda o Piso por item na Proposta. Sem Piso, não há lance automático naquele item. O Piso pode mudar durante a sessão.
- `docs/juridico/01-briefing-parecer.md`, `02-termos-de-uso-rascunho.md`, `03-analise-lgpd-rascunho.md`: rascunhos, não são parecer jurídico. O parecer final precisa ser de um advogado.

## 3. Fluxo completo a mapear, na ordem em que aparece

1. Portal do Compras.gov.br.
2. Login com gov.br.
3. Segundo fator do gov.br, logo depois do login. Não é um passo solto no fim.
4. Escolha da empresa representada depois do login, se a conta representa mais de um CNPJ.
5. SICAF e Área do Fornecedor.
6. Cadastrar propostas até o Termo de Aceitação.
7. Declarações do cadastro da proposta, ME/EPP, cumprimento dos requisitos e outras. Anotar quais são obrigatórias, porque cada uma é uma declaração que a empresa tem que aprovar. Atenção: as declarações podem aparecer dentro do cadastro, antes do Termo de Aceitação, e não depois. Anotar em que ponto elas aparecem na tela real em vez de supor.
8. Proposta depois do Termo de Aceitação: valor e marca, anexos, campo de valor final mínimo do lance automático, alteração da proposta.
9. Retirada ou exclusão da proposta antes da abertura. O Shoyu precisa saber desfazer um envio se a empresa desistir.
10. Abertura da sessão e análise das propostas, incluindo a desclassificação antes dos lances.
11. Fase de lances, modo Aberto: o seu lance, o melhor lance, a sua posição, o envio de lance manual, o cronômetro e a prorrogação, e onde o lance automático aparece agindo. É aqui que entram o Piso e a issue 93.
12. Desempate de ME/EPP: a convocação para cobrir o lance e o prazo dela.
13. Negociação e aceite: a contraproposta do pregoeiro e a tela de aceite ou recusa da proposta.
14. Convocação para proposta ajustada ou documentos.
15. Habilitação e inabilitação.
16. Janela de intenção de recurso.
17. Adjudicação e homologação.
18. Ata e encerramento da sessão. É de onde o Shoyu lê o resultado final de cada item, para cobrar o êxito.
19. Sessão suspensa ou reaberta: o aviso de quando ela volta.

## 4. Seletores: ainda sem validação

Nenhuma captura ou HTML chegou. A pasta `docs/compras-gov-telas/` só tem o `_modelo.md`, mais as pastas vazias `capturas/` e `html/`. Todos os seletores de `TELAS_DA_SESSAO` continuam sem validação, e os seletores da tela de lances e do Piso que entraram na PR 119, issue 93, também, porque também foram escritos sem a tela real. Quando o material chegar, comparar os dois grupos juntos e listar as divergências uma por uma, seletor por seletor, sem inventar nada.

## 5. O que anotar em cada tela

Vale para todas: URL sem parâmetros sensíveis, título exato, texto exato de cada botão e mensagem, campos com tipo e obrigatoriedade, prazos, o texto e onde aparecem, se a tela atualiza sozinha ou precisa de recarga, e o que aparece depois de clicar, sucesso, erro ou prazo encerrado.

Além disso, por tela:

- Segundo fator: se é aprovação no app ou código, o texto exato, se a caixa não pedir de novo aparece, se tem captcha, quanto tempo leva para a sessão expirar e para onde ela redireciona.
- Proposta pós-aceite: onde fica o campo do valor final mínimo, se ele vale por item, e se dá para mudar com a sessão aberta.
- Lances: a precisão dos valores, o intervalo mínimo entre lances, e como aparece a sua posição.
- Chat: como se diferencia a mensagem para todos da mensagem para a sua empresa, e quando o campo de resposta abre e fecha.
- Convocação e recurso: o texto do prazo, os formatos e tamanhos de anexo aceitos, e o que acontece quando o prazo vence.
- Retirada ou exclusão da proposta: onde fica o botão, se pede confirmação, até quando dá para desfazer o envio e o que aparece depois.
- Ata e encerramento: onde fica o resultado final de cada item, vencedor, valor final e situação, e como baixar ou abrir a ata.

Regras para cada tela: nome da tela, URL sem parâmetros sensíveis, captura tarjada, HTML salvo com Cmd+S ou copiar outerHTML no DevTools, anotar se há captcha, segundo fator ou bloqueio. No HTML, trocar dados reais por valores fictícios. Nenhuma senha, CPF, código ou token vai para o repositório. Login só de IP brasileiro.

## 6. O que já foi mapeado, segundo o usuário

Portal, login, SICAF, Área do Fornecedor e Cadastrar propostas até o Termo de Aceitação.

Correção: esse mapeamento já está no repositório, em `docs/compras-gov-telas-do-fornecedor.md`, mapeado em 05/12/2026, com as capturas 01 a 28 em `docs/compras-gov-telas/`. O clone local estava desatualizado quando este handoff foi escrito, por isso a pasta local parecia vazia. Só a captura 27 tem HTML. O documento registra, entre outros: hCaptcha no acompanhamento público de fora do Brasil, login só de IP brasileiro, Termo de Aceitação e declarações ME/EPP e de desempate na seção Termo/declarações da tela Cadastrar propostas, com os campos da proposta só abrindo depois do aceite, e os seletores `data-test` dessa tela, como `btn-aceitar-declaracoes` e `btn-expandir-proposta`.

## 7. O que falta registrar

1. Segundo fator do gov.br e sessão expirada, na ordem certa, logo depois do login.
2. Escolha da empresa representada.
3. Declarações do cadastro da proposta, anotando em que ponto elas aparecem na tela real, dentro do cadastro e antes do Termo de Aceitação, ou depois dele, em vez de supor.
4. Proposta depois do Termo de Aceitação.
5. Retirada ou exclusão da proposta antes da abertura.
6. Abertura da sessão e análise das propostas, com desclassificação antes dos lances.
7. Fase de lances, modo Aberto, com Piso e issue 93.
8. Desempate de ME/EPP, negociação e aceite.
9. Convocação, habilitação, recurso, adjudicação e homologação.
10. Ata e encerramento da sessão, com o resultado final de cada item.
11. Sessão suspensa ou reaberta.
12. HTML das telas já capturadas que ainda não têm HTML.

## 8. Onde o Shoyu deve parar e chamar a pessoa

Ele para em qualquer captcha ou novo pedido de código, numa sessão que expira no meio da disputa, numa tela que ele não reconhece, num campo de declaração, em qualquer envio, proposta, anexo, mensagem, recurso ou lance manual, e numa contraproposta abaixo do Piso.

O maior risco é a sessão cair durante a fase de lances. O lance automático oficial continua rodando sem a gente, mas o chat e o desempate não.

## 9. Pregão escolhido para ver a sala de disputa ao vivo, e o aviso sobre quarta

- Pregão Eletrônico 241/2026, UASG 154034, UNIRIO
- Objeto: mobiliários para a área de convivência do CCET, 10 itens, modo Aberto, sem registro de preços
- Valor total estimado: R$ 47.343,19
- Sessão pública: quarta, 09/12/2026, 14:00, America/Sao_Paulo
- Edital no PNCP: https://pncp.gov.br/app/editais/34023077000107/2026/110
- Acompanhar no Compras.gov.br: https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=15403405002412026
- Para assistir não foi exigido login nas páginas públicas acessadas em 07/12/2026. Login só é necessário para atuar como fornecedor.
- Detalhes e checklist em `docs/compras-gov-telas/00-pregao-escolhido-241-2026-unirio.md`. Lembrete marcado para 09/12/2026 às 13:30.

Aviso: assistindo sem login às 14h, você vê o lado público, fase, chat e lances. Isso já serve para validar a fase de lances e o chat. Mas a convocação, o campo de resposta ao pregoeiro, o botão de recurso e o campo do valor final mínimo só aparecem para quem tem proposta naquele pregão. Para mapear esse lado vai precisar de uma proposta real num pregão pequeno, e a própria milestone já exige isso para fechar.

## 10. O que pedir ao Grok

1. Confirmar se o fluxo da seção 3 está completo e na ordem certa, e apontar telas que faltam.
2. Comparar os seletores da seção 2 com as telas reais quando as capturas e os HTML chegarem, e listar cada divergência, seletor por seletor.
3. Para cada tela faltante da seção 7, dizer exatamente o que observar e o que anotar, seguindo a seção 5, para o mapeamento ficar fiel e servir para implementar no aplicativo.
4. Apontar riscos de automação: onde a plataforma pode pedir captcha, segundo fator ou bloqueio, e onde o Shoyu deve parar e chamar a pessoa, seguindo a seção 8.
5. Não inventar seletor, texto de tela, valor ou data. Só usar o que está neste arquivo, no código citado ou nas capturas e HTML que forem anexados.
