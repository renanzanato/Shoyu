import { useEffect, useRef, useState } from "react";
import Logo from "components/Logo.js";

const abas = [
  {
    id: "inicio",
    titulo: "Início",
    icone: (
      <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
    ),
  },
  {
    id: "oportunidades",
    titulo: "Oportunidades",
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
    id: "avisos",
    titulo: "Avisos",
    icone: (
      <>
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10 21a2 2 0 0 0 4 0" />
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
    id: "configuracoes",
    titulo: "Configurações",
    icone: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
      </>
    ),
  },
  {
    id: "acesso",
    titulo: "Acesso",
    icone: (
      <>
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </>
    ),
  },
];

// Links antigos para #editais abrem as Oportunidades.
const APELIDOS = { editais: "oportunidades" };

// O aviso que o link do e-mail abre (#aviso-<id>, models/avisos.js), ou
// null.
export function avisoDoHash(hash) {
  return hash.startsWith("#aviso-") ? hash.slice("#aviso-".length) : null;
}

// O link do e-mail abre um aviso: #aviso-<id> é a aba Avisos.
export function abaDoHash(hash) {
  if (avisoDoHash(hash)) return "avisos";

  const id = APELIDOS[hash.slice(1)] ?? hash.slice(1);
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
  return (
    <aside>
      <Logo className="side-logo" href="#inicio" />
      <nav aria-label="Painel">
        {abas.map((aba) => (
          <Atalho
            key={aba.id}
            aba={aba}
            atual={atual}
            contagem={contagem[aba.id]}
          />
        ))}
      </nav>
      <div className="side-bottom">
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
