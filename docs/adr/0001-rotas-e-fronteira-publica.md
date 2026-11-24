---
status: accepted
---

# Rotas na raiz e fronteira entre área pública e painel

Promovemos a nova interface diretamente para a raiz da aplicação (`/`, `/entrar`, `/cadastro`, `/app`, `/editais/[id]`, `/documentos/como-obter/[tipo]`), removendo o prefixo paralelo `/prototipo/*` e aposentando a interface utilitária antiga. A Home pública (`/`) consulta as APIs reais por CNPJ mas limita a exibição a uma prévia de 3 oportunidades reais com convite para entrar no `/app`, onde ficam a lista completa, o funil e a gestão inline de documentos (`#documentos`, com `/documentos` redirecionando para lá); já `/editais/[id]` permanece como página SSR dedicada no visual novo por abrigar o checklist completo de prontidão, itens e anexos do PNCP em uma URL compartilhável.

## Opções consideradas

- **Evoluir `/prototipo/*` em paralelo até paridade e só depois migrar a raiz**: rejeitada para evitar manter duas interfaces e dois conjuntos de estilos competindo durante a integração.
- **Manter lista completa anônima em `/`**: rejeitada para concentrar o fluxo contínuo (oportunidades, certidões automáticas, funil e documentos) no painel autenticado `/app`, mantendo em `/` apenas a demonstração real com 3 editais.
- **Colocar todo o checklist e anexos dentro do drawer do `/app`**: rejeitada porque `/editais/[id]` precisa funcionar como destino direto e compartilhável com renderização no servidor (SSR).

## Consequências

- Os testes de página e E2E da raiz (`/`, `/editais/[id]`, `/documentos`) precisam ser atualizados junto com a virada para refletir a prévia na Home e o redirecionamento de `/documentos` para `/app#documentos`.
- Funcionalidades sem backend (chat com IA/WhatsApp, preferências de alertas em `#config`, planos pagos, captação de leads e histórico de chance de vencer) ficam ocultas até a Camada 2, evitando promessas não implementadas na interface pública.
