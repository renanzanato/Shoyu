# Conectar o MCP do Shoyu

Endereço: `https://shoyu-app.vercel.app/api/v1/mcp` (POST, JSON-RPC 2.0).

Autenticação: chave Bearer da empresa (criada no painel, na aba Acesso, aparece uma única vez) ou OAuth com PKCE, que é o caminho do ChatGPT. Os dois resolvem para a mesma empresa e só leem.

Ferramentas: `buscar_editais`, `detalhar_edital`, `listar_itens_do_edital` e `listar_documentos_do_edital`. Todas só leem.

## Claude

Em Configurações > Conectores > Adicionar conector personalizado, informe o endereço acima e a chave como token Bearer, quando o cliente pedir.

## ChatGPT

O ChatGPT não aceita chave colada: ele usa OAuth. Em Configurações > Conectores (modo desenvolvedor), adicione um servidor MCP com o endereço acima e escolha OAuth. O ChatGPT descobre o servidor pelos metadados em `/.well-known/oauth-protected-resource/api/v1/mcp` e `/.well-known/oauth-authorization-server`, registra-se em `/api/v1/oauth/registrar`, manda você para `/api/v1/oauth/autorizar` (login com Google se ainda não tiver sessão, depois a tela de autorização da sua empresa) e troca o código em `/api/v1/oauth/token` com PKCE S256. O token de acesso vale 1 hora e renova sozinho por até 30 dias, com rotação a cada renovação.

Rotas do OAuth: `/api/v1/oauth/metadados-servidor`, `/api/v1/oauth/metadados-recurso`, `/api/v1/oauth/registrar`, `/api/v1/oauth/autorizar` e `/api/v1/oauth/token`. Escopo único: `mcp:read`.

## Gemini

Num cliente Gemini com suporte a MCP, cadastre um servidor MCP remoto (Streamable HTTP) com o endereço acima e o cabeçalho Authorization Bearer.

## Codex

No arquivo de configuração do Codex, adicione um servidor MCP remoto:

```toml
[mcp_servers.shoyu]
url = "https://shoyu-app.vercel.app/api/v1/mcp"
bearer_token_env_var = "SHOYU_MCP_CHAVE"
```

E exporte `SHOYU_MCP_CHAVE` com a sua chave no ambiente.

Se a resposta for 401, a chave está errada ou foi revogada. Se for 429, espere um minuto e tente de novo.
