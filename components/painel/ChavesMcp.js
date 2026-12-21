import { useEffect, useRef, useState } from "react";
import {
  buscarChavesMcp,
  criarChaveMcp,
  revogarChaveMcp,
} from "models/cliente.js";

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
  const [criando, setCriando] = useState(false);
  const [revogando, setRevogando] = useState(null);
  // A trava do duplo clique vale já no primeiro clique, antes de a tela
  // redesenhar com o botão desabilitado.
  const criandoAgora = useRef(false);

  async function carregar() {
    try {
      const corpo = await buscarChavesMcp({ fetch });
      setChaves(corpo.chaves ?? []);
    } catch (falha) {
      setErro(
        falha.explicacao ??
          "Não foi possível carregar as chaves. Tente de novo.",
      );
    }
  }

  useEffect(() => {
    let ativo = true;
    buscarChavesMcp({ fetch })
      .then((corpo) => {
        if (ativo) setChaves(corpo.chaves ?? []);
      })
      .catch((falha) => {
        if (ativo) {
          setErro(
            falha.explicacao ??
              "Não foi possível carregar as chaves. Tente de novo.",
          );
        }
      });
    return () => {
      ativo = false;
    };
  }, []);

  async function criar() {
    if (criandoAgora.current) return;
    criandoAgora.current = true;
    setCriando(true);
    setErro(null);

    try {
      const corpo = await criarChaveMcp(nome.trim() || "Chave MCP", { fetch });
      setNova(corpo.chave.chave || corpo.chave);
      setCopiada(false);
      setNome("");
      await carregar();
    } catch (falha) {
      setErro(
        falha.explicacao ?? "Não foi possível criar a chave. Tente de novo.",
      );
    } finally {
      criandoAgora.current = false;
      setCriando(false);
    }
  }

  async function revogar(chave) {
    const confirmado = window.confirm(
      'Revogar a chave "' +
        chave.nome +
        '"? Quem usa essa chave perde o acesso na hora.',
    );
    if (!confirmado) return;

    setRevogando(chave.id);
    setErro(null);

    try {
      // Só some da lista se o servidor confirmar: resposta de erro vira
      // aviso na tela, e a chave continua valendo.
      await revogarChaveMcp(chave.id, { fetch });
      await carregar();
    } catch (falha) {
      setErro(
        falha.explicacao ??
          `Não foi possível revogar a chave "${chave.nome}". Ela continua valendo; tente de novo.`,
      );
    } finally {
      setRevogando(null);
    }
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(nova);
      setCopiada(true);
      setErro(null);
    } catch {
      setCopiada(false);
      setErro(
        "Não deu para copiar automaticamente. Selecione a chave acima e copie na mão antes de fechar.",
      );
    }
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
          {chaves === null && (
            <>
              {" "}
              <button type="button" className="mv" onClick={carregar}>
                Tentar de novo
              </button>
            </>
          )}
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
            disabled={criando}
          />
          <button type="submit" className="btn b2" disabled={criando}>
            {criando ? "Criando…" : "Criar chave"}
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
                disabled={revogando === chave.id}
              >
                {revogando === chave.id ? "Revogando…" : "Revogar"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
