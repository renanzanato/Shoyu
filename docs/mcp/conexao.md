# Conectar o MCP do Shoyu

Endereço: `https://shoyu-app.vercel.app/api/v1/mcp` (POST, JSON-RPC 2.0).

Autenticação: cabeçalho `Authorization: Bearer <sua chave>`. A chave é criada no painel, na aba Acesso, e aparece uma única vez. Guarde a chave; se vazar, revogue na mesma aba e crie outra.

Ferramentas: `buscar_editais`, `detalhar_edital`, `listar_itens_do_edital` e `listar_documentos_do_edital`. Todas só leem.

## Claude

Em Configurações > Conectores > Adicionar conector personalizado, informe o endereço acima e a chave como token Bearer, quando o cliente pedir.

## ChatGPT

Em Configurações > Conectores (modo desenvolvedor), adicione um servidor MCP com o endereço acima e autenticação Bearer com a sua chave.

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
