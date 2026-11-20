import { useState } from "react";
import Autenticacao, {
  Campo,
  Mensagem,
} from "components/prototipo/Autenticacao.js";
import { validarEntrada } from "models/prototipo/conta.js";

export default function Entrar() {
  const [erros, definirErros] = useState({});
  const [mensagem, definirMensagem] = useState("");

  function entrar(evento) {
    evento.preventDefault();
    const campos = evento.currentTarget.elements;
    const resultado = validarEntrada({
      email: campos.namedItem("mail").value,
      senha: campos.namedItem("pass").value,
    });
    definirErros(resultado);
    definirMensagem("");

    if (Object.values(resultado).every((erro) => !erro)) {
      window.location.assign("/prototipo/app");
    }
  }

  return (
    <Autenticacao
      titulo="Entrar"
      lateral={
        <>
          <h2>
            Sua empresa sempre pronta para vender <em>ao governo.</em>
          </h2>
          <p>Editais do seu ramo, em linguagem simples, direto no WhatsApp.</p>
        </>
      }
    >
      <form onSubmit={entrar} noValidate>
        <p className="eyebrow">bem-vindo de volta</p>
        <h1>Entrar</h1>
        <Campo
          id="mail"
          rotulo="E-mail"
          type="email"
          placeholder="voce@empresa.com.br"
          autoComplete="username"
          erro={erros.mail}
        />
        <Campo
          id="pass"
          rotulo="Senha"
          type="password"
          placeholder="••••••••"
          autoComplete="current-password"
          erro={erros.pass}
        />
        <button className="btn b1" type="submit">
          Entrar
        </button>
        <div className="or">ou</div>
        <button
          className="btn wbtn"
          type="button"
          onClick={() =>
            definirMensagem(
              "Aqui enviaríamos um código para o seu WhatsApp (integração pendente).",
            )
          }
        >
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
          Receber código no WhatsApp
        </button>
        <Mensagem>{mensagem}</Mensagem>
        <p className="small">
          <a
            href="#"
            onClick={(evento) => {
              evento.preventDefault();
              definirMensagem(
                "Aqui enviaríamos um link para criar uma nova senha (integração pendente).",
              );
            }}
          >
            Esqueci minha senha
          </a>
        </p>
        <p className="small">
          Ainda não tem conta? <a href="/prototipo/cadastro">Criar conta</a>
        </p>
      </form>
    </Autenticacao>
  );
}
