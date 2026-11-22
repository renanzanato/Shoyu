import Autenticacao from "components/prototipo/Autenticacao.js";
import BotoesDeEntrar from "components/prototipo/BotoesDeEntrar.js";
import { propsDoLogin } from "models/prototipo/login.js";

// Entrar no Shoyu: Google ou WhatsApp, sem senha. Quem já entrou vai direto
// para o painel.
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
          <p>Editais do seu ramo, em linguagem simples, direto no WhatsApp.</p>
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
          Primeira vez? <a href="/prototipo/cadastro">Criar conta</a>
        </p>
      </div>
    </Autenticacao>
  );
}
