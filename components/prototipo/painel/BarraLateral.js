import { useEffect, useRef, useState } from "react";
import Logo from "components/prototipo/Logo.js";

const abas = [
  {
    id: "inicio",
    titulo: "Início",
    icone: (
      <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
    ),
  },
  {
    id: "editais",
    titulo: "Editais",
    icone: (
      <>
        <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" />
        <path d="M14 3v5h5M9 13h6M9 17h6" />
      </>
    ),
  },
  {
    id: "funil",
    titulo: "Funil",
    icone: (
      <>
        <rect x="3" y="4" width="5" height="16" rx="1" />
        <rect x="10" y="4" width="5" height="11" rx="1" />
        <rect x="17" y="4" width="4" height="7" rx="1" />
      </>
    ),
  },
  {
    id: "documentos",
    titulo: "Documentos",
    icone: (
      <>
        <path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z" />
        <path d="M9 12l2 2 4-4" />
      </>
    ),
  },
  {
    id: "config",
    titulo: "Configurações",
    icone: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
      </>
    ),
  },
];

export function abaDoHash(hash) {
  const id = hash.slice(1);
  return abas.some((aba) => aba.id === id) ? id : "inicio";
}

function Atalho({ aba, atual, contagem }) {
  const selecionada = atual === aba.id;

  return (
    <a
      href={`#${aba.id}`}
      className={selecionada ? "on" : undefined}
      aria-current={selecionada ? "page" : undefined}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {aba.icone}
      </svg>
      {aba.titulo}
      {contagem != null && (
        <span
          className="n"
          style={
            aba.id === "documentos"
              ? { background: "var(--amarelo)" }
              : undefined
          }
        >
          {contagem}
        </span>
      )}
    </a>
  );
}

function MenuDaConta({ usuario, empresa, trocarEmpresa, sair }) {
  const [aberto, setAberto] = useState(false);
  const area = useRef(null);
  const botao = useRef(null);
  const nome = usuario.nome || usuario.email || "Você";
  const contato = usuario.email || usuario.telefone || "";

  useEffect(() => {
    if (!aberto) return;
    function fecharAoClicar(evento) {
      if (!area.current?.contains(evento.target)) setAberto(false);
    }
    document.addEventListener("click", fecharAoClicar);
    return () => document.removeEventListener("click", fecharAoClicar);
  }, [aberto]);

  function fecharMenu() {
    setAberto(false);
    botao.current.focus();
  }

  function usarTeclado(evento) {
    if (aberto && evento.key === "Escape") fecharMenu();
  }

  function abrirConfiguracoes() {
    fecharMenu();
    window.location.hash = "config";
  }

  function trocar() {
    fecharMenu();
    trocarEmpresa();
  }

  return (
    <div className="user" ref={area} onKeyDown={usarTeclado}>
      <button
        type="button"
        className="user-trigger"
        ref={botao}
        aria-expanded={aberto}
        aria-controls="umenu"
        onClick={() => setAberto((visivel) => !visivel)}
      >
        <span className="av" aria-hidden="true">
          {nome.charAt(0).toUpperCase()}
        </span>
        <span>
          <span style={{ display: "block", fontWeight: 600 }}>
            {nome.split(/\s+/)[0]}
          </span>
          <span className="meta">
            {empresa
              ? empresa.nome_fantasia || empresa.razao_social
              : "sem empresa"}
          </span>
        </span>
      </button>
      <div className={aberto ? "umenu on" : "umenu"} id="umenu">
        {contato && <div className="em">{contato}</div>}
        <button onClick={abrirConfiguracoes}>Minha conta</button>
        {empresa && <button onClick={trocar}>Trocar de empresa</button>}
        <button onClick={sair}>Sair</button>
      </div>
    </div>
  );
}

export default function BarraLateral({
  atual,
  contagem,
  usuario,
  empresa,
  trocarEmpresa,
  sair,
}) {
  const configuracoes = abas[abas.length - 1];

  return (
    <aside>
      <Logo className="side-logo" href="#inicio" />
      <nav aria-label="Painel">
        {abas.slice(0, -1).map((aba) => (
          <Atalho
            key={aba.id}
            aba={aba}
            atual={atual}
            contagem={contagem[aba.id]}
          />
        ))}
      </nav>
      <div className="side-bottom">
        {usuario.telefone && (
          <div className="wa">
            <span className="dot" />
            WhatsApp conectado
          </div>
        )}
        <nav aria-label="Configurações">
          <Atalho aba={configuracoes} atual={atual} />
        </nav>
        <MenuDaConta
          usuario={usuario}
          empresa={empresa}
          trocarEmpresa={trocarEmpresa}
          sair={sair}
        />
      </div>
    </aside>
  );
}
