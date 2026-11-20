import { useEffect, useState } from "react";
import apresentacao from "models/apresentacao.js";

// Quem entrou, no topo da página: "Entrar" ou o nome e "Sair".
// `usuario` undefined é "ainda conferindo": não mostra nada, para o link
// não piscar antes do nome aparecer.
export default function Conta({ usuario, onSair }) {
  if (usuario === undefined) return null;

  if (usuario === null) {
    return (
      <nav className="conta" aria-label="Conta">
        <a href="/entrar">Entrar</a>
      </nav>
    );
  }

  const nome =
    usuario.nome ||
    usuario.email ||
    apresentacao.formatarTelefone(usuario.telefone);

  return (
    <nav className="conta" aria-label="Conta">
      <a href="/documentos">Documentos</a>
      <span>{nome}</span>
      <button className="link" type="button" onClick={onSair}>
        Sair
      </button>
    </nav>
  );
}

// A Conta já perguntando ao servidor quem entrou.
export function ContaDoTopo() {
  const [usuario, setUsuario] = useState(undefined);

  useEffect(() => {
    let ativo = true;

    fetch("/api/v1/sessao")
      .then((resposta) => resposta.json())
      .then((corpo) => ativo && setUsuario(corpo.usuario ?? null))
      .catch(() => ativo && setUsuario(null));

    return () => {
      ativo = false;
    };
  }, []);

  async function sair() {
    await fetch("/api/v1/sessao", { method: "DELETE" }).catch(() => {});
    setUsuario(null);
  }

  return <Conta usuario={usuario} onSair={sair} />;
}
