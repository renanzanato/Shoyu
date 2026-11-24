import Autenticacao from "components/Autenticacao.js";
import BotoesDeEntrar from "components/BotoesDeEntrar.js";
import { propsDoLogin } from "models/paginas-de-login.js";

// /entrar: Google ou WhatsApp, sem senha. Quem entra pela primeira vez já
// ganha a conta, e quem já entrou vai direto para o painel (/app).
export function getServerSideProps(contexto) {
  return propsDoLogin(contexto);
}

export default function Entrar({ google, whatsapp, erro }) {
  return (
    <Autenticacao
      titulo="Entrar"
      lateral={
        <>
          <h2>
            Sua empresa sempre pronta para vender <em>ao governo.</em>
          </h2>
          <p>
            O Shoyu acha os editais do seu ramo e mostra, em linguagem simples,
            o que falta para participar.
          </p>
        </>
      }
    >
      <div className="form">
        <p className="eyebrow">bem-vindo de volta</p>
        <h1>Entrar</h1>
        <p className="lead">
          Sem senha: entre com a sua conta Google ou pelo WhatsApp.
        </p>
        <BotoesDeEntrar google={google} whatsapp={whatsapp} erro={erro} />
        <p className="small">
          Primeira vez? <a href="/cadastro">Criar conta</a>
        </p>
      </div>
    </Autenticacao>
  );
}
