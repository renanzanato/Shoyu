import { useEffect, useState } from "react";

function quando(iso) {
  if (!iso) return "nunca usada";
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Acesso como cofre: nome antes de criar, chave mostrada uma única vez
// com copiar, lista so com prefixo mascarado e último uso, revogar com
// confirmação nomeada. No banco fica só o hash da chave.
export default function ChavesMcp() {
  const [chaves, setChaves] = useState(null);
  const [nova, setNova] = useState(null);
  const [nome, setNome] = useState("");
  const [copiada, setCopiada] = useState(false);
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
    setErro(null);
    const r = await fetch("/api/v1/minha-empresa/chaves-mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nome: nome.trim() || "Chave MCP" }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setErro(d.erro || "Não foi possível criar a chave.");
    setNova(d.chave.chave || d.chave);
    setCopiada(false);
    setNome("");
    carregar();
  }

  async function revogar(chave) {
    const confirmado = window.confirm(
      'Revogar a chave "' +
        chave.nome +
        '"? Quem usa essa chave perde o acesso na hora.',
    );
    if (!confirmado) return;
    await fetch("/api/v1/minha-empresa/chaves-mcp?id=" + chave.id, {
      method: "DELETE",
    });
    carregar();
  }

  async function copiar() {
    await navigator.clipboard.writeText(nova);
    setCopiada(true);
  }

  return (
    <section className="cofre" aria-labelledby="cofre-titulo">
      <div className="cofre-cabecalho">
        <h2 id="cofre-titulo">Chaves de acesso (MCP)</h2>
        <p>
          Cada chave liga um assistente de IA a sua empresa, somente leitura. No
          banco fica só o hash da chave: nem o Shoyu consegue mostrar a chave de
          novo depois que você fecha este aviso.
        </p>
      </div>
      {erro && (
        <p className="cofre-erro" role="alert">
          {erro}
        </p>
      )}
      {nova && (
        <div className="cofre-nova" role="status">
          <strong>Copie agora: esta chave só aparece uma vez.</strong>
          <code>{nova}</code>
          <div className="cofre-acoes">
            <button type="button" className="btn b1" onClick={copiar}>
              {copiada ? "Copiada" : "Copiar chave"}
            </button>
            <button
              type="button"
              className="btn b3"
              onClick={() => setNova(null)}
            >
              Já guardei, fechar
            </button>
          </div>
        </div>
      )}
      <form
        className="cofre-criar"
        onSubmit={(evento) => {
          evento.preventDefault();
          criar();
        }}
      >
        <label htmlFor="cofre-nome">Nome da nova chave</label>
        <div className="cofre-acoes">
          <input
            id="cofre-nome"
            value={nome}
            onChange={(evento) => setNome(evento.target.value)}
            placeholder="Ex.: assistente do comercial"
            maxLength={60}
          />
          <button type="submit" className="btn b2">
            Criar chave
          </button>
        </div>
      </form>
      {chaves === null && !erro && (
        <p className="cofre-vazio">Carregando chaves...</p>
      )}
      {chaves !== null && chaves.length === 0 && (
        <p className="cofre-vazio">
          Nenhuma chave ainda. Crie a primeira para ligar seu assistente.
        </p>
      )}
      {chaves !== null && chaves.length > 0 && (
        <ul className="cofre-lista">
          {chaves.map((chave) => (
            <li key={chave.id} className="cofre-item">
              <div>
                <strong>{chave.nome}</strong>
                <span className="cofre-prefixo">{chave.prefixo}••••••••</span>
                <small>
                  Criada em {quando(chave.criada_em)} · Último uso:{" "}
                  {quando(chave.ultimo_uso_em)}
                </small>
              </div>
              <button
                type="button"
                className="btn b3 cofre-revogar"
                onClick={() => revogar(chave)}
              >
                Revogar
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
