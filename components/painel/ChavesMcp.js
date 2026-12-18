import { useEffect, useState } from "react";

export default function ChavesMcp() {
  const [chaves, setChaves] = useState(null);
  const [nova, setNova] = useState(null);
  const [erro, setErro] = useState(null);
  async function carregar() {
    const r = await fetch("/api/v1/minha-empresa/chaves-mcp");
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setErro(d.erro || "Não foi possível carregar as chaves.");
    setChaves(d.chaves);
  }
  useEffect(() => {
    let ativo = true;
    fetch("/api/v1/minha-empresa/chaves-mcp")
      .then((r) => r.json())
      .then((d) => {
        if (ativo) setChaves(d.chaves || []);
      })
      .catch(() => {
        if (ativo) setErro("Não foi possível carregar as chaves.");
      });
    return () => {
      ativo = false;
    };
  }, []);
  async function criar() {
    const r = await fetch("/api/v1/minha-empresa/chaves-mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nome: "Chave MCP" }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setErro(d.erro || "Não foi possível criar a chave.");
    setNova(d.chave.chave);
    carregar();
  }
  async function revogar(id) {
    await fetch("/api/v1/minha-empresa/chaves-mcp?id=" + id, {
      method: "DELETE",
    });
    carregar();
  }
  return (
    <section>
      <h2>Chaves do MCP</h2>
      <p>
        Use uma chave para conectar o Shoyu ao seu assistente. A chave aparece
        uma única vez ao criar.
      </p>
      {erro && <p role="alert">{erro}</p>}
      {nova && (
        <p>
          Sua chave nova: <code>{nova}</code>
        </p>
      )}
      <button type="button" onClick={criar}>
        Criar chave
      </button>
      {chaves && (
        <ul>
          {chaves.map((c) => (
            <li key={c.id}>
              {c.nome} · {c.prefixo}…{" "}
              {c.revogada_em ? (
                "(revogada)"
              ) : (
                <button type="button" onClick={() => revogar(c.id)}>
                  Revogar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
