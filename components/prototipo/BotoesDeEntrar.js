import { useCallback, useEffect, useRef, useState } from "react";
import { Mensagem } from "./Autenticacao.js";

// Os botões de entrar do protótipo: Google e WhatsApp, os mesmos do login
// do Shoyu (docs/login.md). Quem entra vai para o painel.
//
// google: a URL de início do login (ou null, sem Google configurado).
// whatsapp: { codigo, link, numero } do login começado no servidor (ou null).
// liberado: false enquanto falta aceitar os termos (na tela de criar conta).

const PAINEL = "/prototipo/app";
const INTERVALO_DA_CONFERENCIA_MS = 2500;

function IconeGoogle() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}

function IconeWhatsapp() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.4A8.4 8.4 0 1 1 21 11.5z" />
    </svg>
  );
}

function PeloWhatsapp({ inicial, liberado, pedirAceite }) {
  const [login, setLogin] = useState(inicial);
  // aguardando | expirado | entrou
  const [estado, setEstado] = useState("aguardando");
  const [gerando, setGerando] = useState(false);
  const conferindo = useRef(false);

  const conferir = useCallback(async () => {
    if (conferindo.current) return;
    conferindo.current = true;

    try {
      const resposta = await fetch("/api/v1/login/whatsapp");

      if (resposta.status === 200) {
        setEstado("entrou");
        window.location.assign(PAINEL);
      } else if (resposta.status === 410) {
        setEstado("expirado");
      }
    } catch {
      // Sem rede agora: tenta na próxima.
    } finally {
      conferindo.current = false;
    }
  }, []);

  useEffect(() => {
    if (estado !== "aguardando") return;

    const intervalo = setInterval(conferir, INTERVALO_DA_CONFERENCIA_MS);

    // No celular a pessoa sai para o WhatsApp e volta: confere na hora.
    function aoVoltar() {
      if (document.visibilityState === "visible") conferir();
    }
    document.addEventListener("visibilitychange", aoVoltar);

    return () => {
      clearInterval(intervalo);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [estado, conferir]);

  async function gerarOutro() {
    setGerando(true);

    try {
      const resposta = await fetch("/api/v1/login/whatsapp", {
        method: "POST",
      });

      if (resposta.ok) {
        setLogin(await resposta.json());
        setEstado("aguardando");
      }
    } finally {
      setGerando(false);
    }
  }

  if (estado === "expirado") {
    return (
      <>
        <Mensagem>O código expirou. Gere outro e mande de novo.</Mensagem>
        <button
          className="btn wbtn"
          type="button"
          onClick={gerarOutro}
          disabled={gerando}
        >
          <IconeWhatsapp />
          Gerar outro código
        </button>
      </>
    );
  }

  return (
    <>
      <a
        className="btn wbtn"
        href={login.link}
        target="_blank"
        rel="noopener noreferrer"
        aria-disabled={!liberado || undefined}
        onClick={(evento) => {
          if (!liberado) {
            evento.preventDefault();
            pedirAceite();
            return;
          }
          setTimeout(conferir, 1500);
        }}
      >
        <IconeWhatsapp />
        Continuar com WhatsApp
      </a>
      <p className="small">
        {estado === "entrou"
          ? "Pronto, entrando…"
          : "Abre o WhatsApp com a mensagem pronta: é só enviar."}{" "}
        Em outro aparelho? Mande <span className="code">{login.codigo}</span>{" "}
        para {login.numero}.
      </p>
    </>
  );
}

export default function BotoesDeEntrar({
  google,
  whatsapp,
  erro,
  liberado = true,
  avisoDeAceite = "",
}) {
  const [mensagem, setMensagem] = useState(erro ?? "");

  // Aceitou os termos: o pedido de aceite sai da tela.
  useEffect(() => {
    if (liberado)
      setMensagem((atual) => (atual === avisoDeAceite ? "" : atual));
  }, [liberado, avisoDeAceite]);

  function pedirAceite() {
    setMensagem(avisoDeAceite);
  }

  if (!google && !whatsapp) {
    return <Mensagem>O login ainda não está disponível.</Mensagem>;
  }

  return (
    <>
      {google && (
        <a
          className="btn gbtn"
          href={google}
          aria-disabled={!liberado || undefined}
          onClick={(evento) => {
            if (!liberado) {
              evento.preventDefault();
              pedirAceite();
            }
          }}
        >
          <IconeGoogle />
          Continuar com Google
        </a>
      )}
      {google && whatsapp && <div className="or">ou</div>}
      {whatsapp && (
        <PeloWhatsapp
          inicial={whatsapp}
          liberado={liberado}
          pedirAceite={pedirAceite}
        />
      )}
      <Mensagem>{mensagem}</Mensagem>
    </>
  );
}
