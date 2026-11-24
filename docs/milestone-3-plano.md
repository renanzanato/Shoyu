# Milestone 3 — Plano de execução

Marco: [Interface unificada na raiz — Camada 1](https://github.com/renanzanato/Shoyu/milestone/3).
Decisão arquitetural relacionada: [ADR 0001 — Rotas na raiz e fronteira entre área pública e painel](./adr/0001-rotas-e-fronteira-publica.md).

**Norte:** promover a nova interface diretamente para a raiz do Shoyu e conectar 100% das capacidades já funcionais do backend (**Camada 1**), eliminando a duplicidade com `/prototipo/*`, removendo blocos simulados sem backend e respeitando o [GLOSSARY.md](../GLOSSARY.md) (**Oportunidades**, **Funil**, **Elegibilidade**, **Prontidão** e **"o Shoyu"**).

## Problema

Hoje o Shoyu mantém duas interfaces paralelas:

1. A **interface utilitária antiga na raiz** (`/`, `/entrar`, `/editais/[id]`, `/documentos`) entrega todo o backend funcional (elegibilidade com fonte e confirmação na origem, `fora_das_novas`, certidões automáticas, leitura de exigências com IA, checklist de prontidão com CEIS/CNEP e gestão de PDFs), mas sem o visual nem o fluxo contínuo do produto.
2. A **interface nova em `/prototipo/*`** está isolada num prefixo paralelo, mistura dados reais com blocos simulados da Camada 2 (Landing mockada, chat simulado em `#inicio`, preferências falsas em `#config`, planos pagos, vagas de fundador, "chance de vencer", checkbox LGPD sem persistência e links `#`), omite **Elegibilidade**, **Fonte**, **Confirmação na origem** e `fora_das_novas`, chama apenas "documentos em dia" de "estar apta", quebra CNPJs alfanuméricos na digitação e joga o usuário para telas legadas em `/editais/[id]` e `/documentos`.

## Solução (Camada 1 na raiz)

- **Rotas oficiais:** `/`, `/entrar`, `/cadastro`, `/app` (`#inicio`, `#oportunidades`, `#funil`, `#documentos`), `/editais/[id]` e `/documentos/como-obter/[tipo]`. `/documentos` redireciona para `/app#documentos` (ou `/entrar` se anônimo). `/prototipo/*` e a folha utilitária legada são removidos ao concluir a migração.
- **Home (`/`):** consulta real por CNPJ (numérico e alfanumérico) via `POST /api/v1/empresas` e `GET /api/v1/empresas/[cnpj]/oportunidades`, exibindo prévia de até 3 **Oportunidades** reais (encaixe, valor, prazo, elegibilidade) + CTA para `/cadastro` ou `/entrar` (e "Ir para o painel" no cabeçalho se já logado). Oculta blocos sem backend (planos pagos, vagas de fundador, lead no WhatsApp, "chance de vencer", links `#`).
- **Autenticação (`/entrar`, `/cadastro`):** login real sem senha (Google + WhatsApp) levando para `/app`, sem o checkbox de LGPD não persistido e sem links `#`.
- **Painel (`/app`):**
  - `#inicio`: onboarding real de CNPJ; com empresa vinculada, resumo operacional real (situação cadastral, disparo automático e status de certidões via `POST /api/v1/empresas/[cnpj]/certidoes`, contadores reais e atalhos). Sem chat simulado nem menção a sync com WhatsApp.
  - `#oportunidades`: oportunidades reais + resumos IA progressivos + **Elegibilidade** (com **Fonte**, motivo e **Confirmação na origem**) no cartão e drawer + seção recolhível **"Fora das novas oportunidades"** (`fora_das_novas`) + 5 chips de filtro atuais + KPIs consistentes + bloco de **Prontidão** no drawer apontando para `/editais/[id]?cnpj=...`.
  - `#funil`: Kanban completo com abrir drawer, avançar e voltar etapa (`PUT`), remover do funil (`DELETE`) e seção recolhível de **Descartados** com _"Restaurar"_.
  - `#documentos`: tabela dos 9 documentos com envio, substituição, validade e download de PDFs inline (`GET/PUT /api/v1/minha-empresa/documentos/[tipo]`) + botão _"Como obter"_.
  - `#config`: oculto da barra lateral até a Camada 2 (menu da conta mantém _"Trocar de empresa"_ e _"Sair"_).
- **Páginas dedicadas no visual novo:**
  - `/editais/[id]`: página SSR compartilhável no visual unificado com **Elegibilidade** + fase na origem, Como participar, leitura automática de exigências com IA, checklist completo de **Prontidão** (situação cadastral, sanções CEIS/CNEP, porte/ramo, certidões automáticas e marcações), itens e arquivos do PNCP.
  - `/documentos/como-obter/[tipo]`: guias estáticos reestilizados no visual unificado.
- **Padronização:** copy inteira em **"o Shoyu"** e terminologia alinhada ao glossário; correção de formatação para **CNPJ alfanumérico**; sem novas migrations nem novos endpoints REST.

## Estratégia de testes (seams)

- **Seam principal (Playwright E2E):** executa contra Next.js + Postgres reais, interceptando apenas na fronteira HTTP do navegador as rotas pagas/externas (resumos IA, exigências IA, certidões Infosimples e cadastro de CNPJ de teste na Receita). Cobre Home `/`, painel `/app` (`#inicio`, `#oportunidades`, `#funil`, `#documentos` + redirect `/documentos`) e `/editais/[id]?cnpj=...`.
- **Seam complementar (Jest):** fronteira SSR (`getServerSideProps` / HTML / redirects / 404 de `/prototipo/*` / viewport / sem emojis) e testes unitários puros de apresentação do painel e formatação de CNPJ alfanumérico.

## Pré-condição operacional

Isolar/commitar as alterações locais pendentes das Fases 2 e 3 da Milestone 2 antes de iniciar a execução das issues deste marco.

## Critério de encerramento

- Todas as rotas da raiz operam no visual unificado sem blocos simulados da Camada 2 e sem `/prototipo/*`.
- **Elegibilidade** (com fonte, motivo e confirmação na origem), `fora_das_novas`, **Prontidão**, certidões automáticas, **Funil** completo e gestão inline de documentos PDF funcionam de ponta a ponta.
- Suítes Jest (unit + integration) e Playwright E2E passando; issues do marco fechadas no GitHub.

## Fora do escopo (Camada 2)

- Chat real com IA e espelhamento de conversas do WhatsApp (`#inicio`).
- Aba `#config`, preferências de alertas (WhatsApp/e-mail), edição de "Onde vender" e motor de disparo proativo.
- Planos pagos, billing, vagas de fundador e múltiplos CNPJs por usuário.
- Captação de leads no WhatsApp na Home e limite mensal server-side de consultas.
- "Chance de vencer por histórico".
- Páginas oficiais de Termos/Privacidade e persistência de aceite LGPD.
- Unificação de conta Google + WhatsApp no mesmo usuário.
- Nova busca textual/UF no servidor dentro de `#oportunidades`.
