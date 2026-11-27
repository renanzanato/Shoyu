import Cabecalho from "components/Cabecalho.js";
import Logo from "components/Logo.js";

export default function Autenticacao({ titulo, lateral, children }) {
  return (
    <>
      <Cabecalho titulo={`Shoyu · ${titulo}`} />
      <div className="page">
        <aside className="side">
          <Logo className="logo-neg" claro />
          {lateral}
          <img className="cat" src="/assets/gato-papel.png" alt="" />
        </aside>
        <main className="main">{children}</main>
      </div>
    </>
  );
}

export function Mensagem({ children }) {
  return (
    <div className={children ? "msg on" : "msg"} role="status">
      {children}
    </div>
  );
}
