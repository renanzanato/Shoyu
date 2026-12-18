# Spec: frente MCP

Servidor MCP HTTP stateless em /api/v1/mcp expondo a base viva de editais para Claude, Codex, Gemini e ChatGPT do cliente, com a mesma qualidade de dados do painel e do WhatsApp.

## Fatias verticais

1. Endpoint + initialize/tools/list + buscar_editais com chave de homologação (#136, #138).
2. Chave por cliente com hash, revogação e identificação da empresa (#137).
3. Detalhe do edital, itens e documentos (#138).
4. Documentação de conexão por assistente (#139).

## Aceite da primeira fatia

- [ ] initialize, ping e tools/list respondem no protocolo.
- [ ] buscar_editais valida filtros pelo catálogo e pagina.
- [ ] Sem chave válida, 401; sem chave configurada, 503.
- [ ] Testes unitários e Qualidade verdes.
