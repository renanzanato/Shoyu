# Grill-with-docs: frente MCP (18/12/2026)

Tese já aprovada pelo Renan, sem redecidir: base de dados viva de compras do governo em três frentes de mesmo peso (MCP, painel, WhatsApp), MCP para Claude/Codex/Gemini/ChatGPT do cliente, R$ 97/mês + 1% por vitória, GTM depois, projeto visando 2027, sem pressa. Segmentação e modelo de negócio são do Renan.

## Decisões técnicas respondidas no grill

- Transporte: Streamable HTTP stateless em POST /api/v1/mcp, JSON-RPC 2.0, sem sessão no servidor na primeira fatia.
- Protocolo: initialize negocia 2025-03-26; ping, tools/list e tools/call. Notificações sem id retornam 202 sem corpo.
- Autenticação da primeira fatia: Bearer com chave de homologação vinda de variável de ambiente SHOYU_MCP_CHAVE; sem a variável, 503. Chave por cliente, com hash e revogação, é o ticket #137. Nenhum secret no repositório.
- Primeira ferramenta: buscar_editais, reaproveitando catalogo.validar e catalogo.buscar, com limite de página e resposta em texto JSON para o modelo.
- Erros: JSON-RPC -32601 método desconhecido, -32602 parâmetros inválidos, -32000 falha da ferramenta; 401 sem chave válida.
- Sem escrita na primeira fatia: só leitura da base viva. Ações no funil/sessão ficam para tickets próprios, com confirmação humana.

## Glossário

- Base viva: editais coletados e atualizados do governo, consultáveis pelas três frentes.
- Ferramenta MCP: função nomeada que o assistente do cliente chama, com schema de entrada.
- Chave do cliente: credencial por empresa que identifica quem consulta (ticket #137).

## Perguntas abertas para o Renan (modelo de negócio, não decididas aqui)

- Segmentação por indústria e público inicial.
- Oferta, posicionamento e GTM.
- Regras comerciais da cobrança além do preço já aprovado e da homologação sem cobrar cliente.
