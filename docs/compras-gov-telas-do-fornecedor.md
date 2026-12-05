# Telas do fornecedor no Compras.gov.br

Issue #76 (parte de #69). Registro das telas que o fornecedor percorre no
Compras.gov.br, com uma conta gov.br real ligada a um CNPJ. É a base do
Compras.gov.br simulado dos testes e dos seletores de `infra/compras-gov.js`.

Mapeado em 05/12/2026. As capturas ficam em `docs/compras-gov-telas/`, com o
nome de arquivo da tabela. Nome, CPF, CNPJ, e-mail, data de nascimento, endereço e telefone da conta usada estão cobertos por tarjas pretas.

## Onde há bloqueio

| Onde                                                                                                                        | O que aparece                                                                                            | Efeito                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Acompanhamento público de uma compra (`/comprasnet-web/public/compras/acompanhamento-compra`), sem login, de fora do Brasil | hCaptcha de imagens antes de mostrar a compra                                                            | Não dá para ler a compra pela página pública sem resolver captcha                                      |
| `comprasnet.gov.br/seguro/loginPortal.asp` de fora do Brasil                                                                | "upstream connect error ... remote connection failure" (2 tentativas)                                    | O login só abre de um IP no Brasil. A máquina da sessão (#96) precisa sair por IP brasileiro           |
| Volta do gov.br com um CPF sem acesso de fornecedor                                                                         | "Prezado Usuário" em `seguro/ajudaSicaf.asp`                                                             | Manda falar com o Usuário Administrador da empresa ou credenciar a empresa no SICAF. O login não segue |
| Área do fornecedor com cadastro desatualizado                                                                               | "Atualize o cadastro de sua empresa" e, no fim da página, "Dados não atualizados!" com o botão Atualizar | O menu Compras não abre até clicar em Atualizar. Depois aparece "Email informativo enviado."           |
| Cadastrar propostas                                                                                                         | Caixa "Termo de Aceitação" e declarações ME/EPP e de desempate                                           | Os campos da proposta só abrem depois do aceite. É declaração da empresa: o Shoyu não marca sozinho    |

Segundo fator: ainda não registrado (ver "O que falta").

## Passo a passo

### 1. Portal e consulta pública (sem login)

| Captura                                                       | Tela                                 | Como chegar                                                                                                          | Observação                                                                                                                 |
| ------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 01-portal-compras-home.png (+ -miniatura.png, página inteira) | Portal Compras.gov.br                | https://www.gov.br/compras/pt-br                                                                                     | Banner de cookies. "Entrar com gov.br" no topo; "Acesso ao Sistema" aponta para `comprasnet.gov.br/seguro/loginPortal.asp` |
| 02-portal-fornecedor.png                                      | Página do Fornecedor                 | Portal > Fornecedor                                                                                                  | Links para SICAF (`www3.comprasnet.gov.br/sicaf-web`), guia do fornecedor e Acesso ao Sistema                              |
| 03-consulta-compras-publica.png                               | Consulta pública de compras          | Portal > Consultar Oportunidades > Contratações (`cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras`) | Filtros: situação, etapa (abertas, em disputa, seleção), ME/EPP, modalidade, critério, UASG, número da compra              |
| 04-acompanhamento-compra-hcaptcha.png                         | Acompanhamento de uma compra         | `.../public/compras/acompanhamento-compra?compra=<número>`                                                           | hCaptcha antes da compra, mesmo sem login                                                                                  |
| 05-acesso-sistema-loginPortal-erro.png                        | Acesso ao Sistema, de fora do Brasil | Portal > Acesso ao Sistema                                                                                           | Erro de conexão: precisa de IP no Brasil                                                                                   |

### 2. Login

| Captura                                         | Tela                                   | Como chegar                                                           | Observação                                                                    |
| ----------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 06-login-compras-selecao-perfil.jpg             | "Acesse sua Conta": escolha de perfil  | `comprasnet.gov.br/seguro/loginPortal.asp`, de um navegador no Brasil | Perfis: Fornecedor Brasileiro, Fornecedor Estrangeiro, Governo                |
| 07-login-fornecedor-brasileiro-entrar-govbr.jpg | Card Fornecedor Brasileiro aberto      | Clique no card (vira `loginPortalFornecedor.asp`)                     | Botões "Ajuda" e "Entrar com Gov.br"                                          |
| 08-govbr-login-cpf.jpg                          | gov.br: "Identifique-se no gov.br com" | `sso.acesso.gov.br/login?client_id=comprasnet.gov.br`                 | CPF. Outras opções: banco, QR code, certificado digital, certificado em nuvem |
| 09-pos-login-sem-acesso-fornecedor.jpg          | "Prezado Usuário"                      | Retorno do gov.br com CPF sem acesso de fornecedor                    | Bloqueio da tabela acima. Botões Voltar e "Credencie-se aqui"                 |

### 3. SICAF (credenciamento)

Antes do credenciamento, a consulta de fornecedor nos dados abertos
(`dadosabertos.compras.gov.br/modulo-fornecedor/1_consultarFornecedor`, com
`ativo=true` e `ativo=false`) voltou vazia para o CNPJ; a mesma consulta com
o CNPJ de outra empresa grande voltou o cadastro completo (captura
10-dadosabertos-cnpj-sem-registro-sicaf.png). Serve para o Shoyu saber,
sem login, se a empresa já está no SICAF.

| Captura                               | Tela                                                        | Como chegar                                                       | Observação                                                                                                                               |
| ------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 11-govbr-autorizacao-dados-sicaf.jpg  | gov.br: autorizar o compartilhamento com o SICAF            | "Prezado Usuário" > Credencie-se aqui > SICAF "Entrar Com Gov.Br" | Pede identidade, nome e foto, e-mail, celular e confiabilidades. Botões Negar e Autorizar                                                |
| 12-sicaf-inicio-logado-aviso.jpg      | SICAF logado, aviso "Informação Importante" sobre certidões | Depois de Autorizar                                               | Menu: Cadastro (Níveis I a VI), Consulta, Segurança, Utilitários, Compras.gov.br, Sair                                                   |
| 13-sicaf-credenciamento-pesquisar.jpg | Nível I - Credenciamento: pesquisar fornecedor              | Cadastro > Nível I - Credenciamento                               | Tipo de pessoa e CNPJ, botão Pesquisar                                                                                                   |
| 14-sicaf-nivel1-credenciado.jpg       | Resultado do Nível I                                        | CNPJ > Pesquisar                                                  | Situação Credenciado, vencimento em um ano, "Parabéns! Você já está apto para participar de licitações". Linhas de fornecimento: nenhuma |

### 4. Área de Trabalho do Fornecedor

| Captura                                          | Tela                  | Como chegar                                        | Observação                                                                                                                                                                          |
| ------------------------------------------------ | --------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 15-area-fornecedor-dados-cadastrais.jpg          | Seus Dados Cadastrais | Login Fornecedor Brasileiro com o CNPJ credenciado | Cai direto em `comprasnet.gov.br/intro.htm`, página com frames. Menu: Dados Cadastrais, Compras, SICAF, Contratos, Sair. RG, emissor e data de emissão em branco                    |
| 16-area-fornecedor-dados-nao-atualizados.jpg     | Mesma tela, rolada    | Rolar até o fim                                    | "Dados não atualizados!" e botão Atualizar; Compras não abre                                                                                                                        |
| 17-area-fornecedor-email-informativo-enviado.jpg | Depois de Atualizar   | Botão Atualizar                                    | "Email informativo enviado." e Voltar                                                                                                                                               |
| 18-area-fornecedor-menu-compras.jpg              | Menu Compras aberto   | Recarregar `intro.htm` e passar o mouse em Compras | Licitação e Dispensa (novo), Pregão e Concorrência (legado), Dispensa e Cotação Eletrônica (legado), RDC Eletrônico, Aviso de Licitações por e-mail, Serviço de download de Editais |

### 5. Compras eletrônicas e proposta

| Captura                                                                          | Tela                                                                            | Como chegar                                                                                          | Observação                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 19-redirecionando-modulo-licitacoes.jpg                                          | "Você está sendo redirecionado ao módulo de Dispensas e Licitações Eletrônicas" | Compras > Licitação e Dispensa (novo)                                                                | A página envia um formulário para `cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/seguro/fornecedor/compras` com `target=_blank` (aba nova). Abrir esse endereço direto dá "Acesso não autorizado": a sessão do módulo nasce do formulário |
| 20-compras-eletronicas-minhas-participacoes.jpg                                  | Aba Minhas participações                                                        | Reenviar o formulário na mesma aba                                                                   | "Nenhuma participação encontrada", filtro Em andamento                                                                                                                                                                                        |
| 21-compras-eletronicas-todas-as-compras.jpg                                      | Aba Todas as compras                                                            | Aba Todas as compras                                                                                 | Filtros: situação, etapa, ME/EPP, modalidade, critério, UASG, número da compra (número + ano, ex. `2922026`). Por linha: Favoritos, Acompanhar compra, Mostrar detalhes                                                                       |
| 22-compras-pesquisa-numero-e-detalhes.jpg                                        | Busca por número com detalhes abertos                                           | Número da compra > Pesquisar > Mostrar detalhes                                                      | A busca por número traz compras de várias UASGs com o mesmo número; filtrar também pela UASG                                                                                                                                                  |
| 25-compras-filtro-uasg-pe113-objeto.jpg                                          | Todas as compras filtrado por Pregão + UASG                                     | Modalidade Pregão, Unidade compradora, Pesquisar, Mostrar detalhes                                   | Ícones por linha: favorito, Quadro Informativo (prancheta), Acompanhar compra (lista), expandir                                                                                                                                               |
| 26-quadro-informativo-avisos.jpg                                                 | Quadro informativo (modal)                                                      | Ícone de prancheta                                                                                   | Abas Avisos, Impugnações, Esclarecimentos                                                                                                                                                                                                     |
| 23-cadastrar-propostas-termo-e-itens.jpg                                         | Cadastrar propostas                                                             | Acompanhar compra; `.../seguro/fornecedor/cadastro-propostas?compra=<UASG><modalidade><número><ano>` | Endereço do fornecedor (Sincronizar endereço) e, em "Termo/declarações", o Termo de Aceitação e as declarações ME/EPP e de desempate                                                                                                          |
| 24-cadastrar-propostas-itens-detalhe.jpg                                         | Lista de itens                                                                  | Expandir um item                                                                                     | Quantidade, valor estimado unitário e "Proposta não cadastrada"                                                                                                                                                                               |
| 27-cadastrar-propostas-pe113-topo.jpg + `html/27-cadastrar-propostas-pe113.html` | Cadastrar propostas de outro pregão                                             | Acompanhar compra                                                                                    | HTML do DOM renderizado (Angular 21 + PrimeNG), sem CSS e JS; nome, CPF, CNPJ e endereço trocados por valores fictícios. O botão de documento abre o edital no PNCP em aba nova                                                               |
| 28-cadastrar-propostas-pe113-item6-faixa.jpg                                     | Item expandido com a descrição detalhada                                        | Seta do item                                                                                         | Descrição completa do item, como no edital                                                                                                                                                                                                    |

O código da compra na URL junta UASG (6 dígitos), modalidade (2), número
(5) e ano (4): `155915` + `05` + `00113` + `2026` = `15591505001132026`.

O que o HTML da 27 mostra para os seletores de `infra/compras-gov.js`:

- A página marca os elementos com `data-test`: `btn-aceitar-declaracoes` (a
  caixa do Termo de Aceitação, um `p-checkbox`), `btn-expandir-proposta` (a
  seta de cada item), `situacao-item`, `valor-estimado-item`,
  `criterio-julgamento-item` e `tipo-item-catalogo` (escondidos, um por item).
- Nome e CPF de quem entrou, razão social e CNPJ ficam em `#usuarioAtual`,
  no cabeçalho. Serve para conferir que a sessão está na empresa certa.
- A lista de itens é paginada (`p-paginator`): o PE 113/2026 tem itens em
  duas páginas.
- Mesmo logado, o rodapé carrega o selo do hCaptcha (`app-captcha-badge`).
  Nenhum desafio apareceu nessa tela, mas o captcha está carregado e pode
  aparecer numa ação.

## O que o login do Shoyu supõe e falta conferir

O login (`infra/compras-gov.js`) e o Compras.gov.br simulado dos testes
(`tests/integration/plataforma-simulada.js`) seguem estas telas. Algumas
coisas não aparecem nas capturas e ficaram supostas:

- **Área do fornecedor (`intro.htm`)**: em que frame ficam a empresa, o CPF
  e o Sair. O simulado põe os três no frame do cabeçalho. Se o Sair vier
  antes da empresa, o Shoyu olha de novo uma vez antes de parar com "não
  como a sua empresa".
- **Cartão do perfil**: o Shoyu procura um elemento com o texto exato
  "Fornecedor Brasileiro". O cartão de verdade troca a página para
  `loginPortalFornecedor.asp`; o simulado só mostra o botão na mesma página.
- **"Prezado Usuário"**: o Shoyu procura o "Credencie-se aqui" só na
  página de cima. Se essa tela tiver frames, ela para como tela
  desconhecida, sem o motivo próprio.

Salvar o HTML do `intro.htm` (com os frames) e do `loginPortal.asp`
resolve as três.

## O que falta para fechar a #76

- **Segundo fator e sessão expirada**: a tela do código ou da aprovação no
  app gov.br e o que aparece quando a sessão cai.
- **Proposta depois do aceite**: onde se digita valor e marca, onde se
  anexam documentos, onde se define o valor final mínimo do lance
  automático e como se altera a proposta já enviada. Precisa marcar o Termo
  de Aceitação num pregão real em que a empresa queira participar.
- **Sala de disputa**: chat do pregoeiro, convocação para proposta ajustada
  ou documentos, habilitação e inabilitação, janela de intenção de recurso.
  Só abre na data da sessão; candidatos em `docs/compras-gov-telas/00-candidatos-pncp.md`.
- **HTML de cada tela**: só a 27 tem HTML. O navegador na nuvem não salva a
  página completa; as próximas telas precisam do HTML salvo do Chrome
  ("Salvar como > Página da Web, somente HTML" ou copiar o `outerHTML`).
