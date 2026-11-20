import Cabecalho from "./Cabecalho.js";
import Logo from "./Logo.js";

export default function Autenticacao({ titulo, lateral, children }) {
  return (
    <>
      <Cabecalho titulo={`Shoyu · ${titulo}`} estilo="auth" />
      <div className="page">
        <aside className="side">
          <Logo className="logo-neg" claro />
          {lateral}
          <img className="cat" src="/prototipo/assets/gato-papel.png" alt="" />
        </aside>
        <main className="main">{children}</main>
      </div>
    </>
  );
}

export function Campo({ id, rotulo, erro, dica, medidor, ...input }) {
  const dicaId = `${id}-dica`;

  return (
    <div className={erro ? "fld bad" : "fld"}>
      <label htmlFor={id}>{rotulo}</label>
      <input
        id={id}
        required
        aria-describedby={dicaId}
        aria-invalid={Boolean(erro)}
        {...input}
      />
      {medidor}
      <span className="hint" id={dicaId}>
        {erro || dica}
      </span>
    </div>
  );
}

export function Mensagem({ children }) {
  return (
    <div className={children ? "msg on" : "msg"} role="status">
      {children}
    </div>
  );
}
