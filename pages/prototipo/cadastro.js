import { useState } from "react";
import Autenticacao from "components/prototipo/Autenticacao.js";
import BotoesDeEntrar from "components/prototipo/BotoesDeEntrar.js";
import { propsDoLogin } from "models/prototipo/login.js";

// Criar conta é o mesmo login (Google ou WhatsApp): a conta nasce na
// primeira entrada. O CNPJ a pessoa informa já dentro do painel.
export function getServerSideProps(contexto) {
  return propsDoLogin(contexto);
}

const AVISO_DE_ACEITE =
  "Para continuar, aceite os Termos e a Política de privacidade.";

export default function Cadastro({ google, whatsapp, erro }) {
  const [aceitou, setAceitou] = useState(false);

  return (
    <Autenticacao
      titulo="Criar conta"
      lateral={
        <>
          <h2>
            Comece pelo CNPJ. <em>O resto a Shoyu organiza.</em>
          </h2>
          <p>Em poucos minutos você recebe os primeiros editais no WhatsApp.</p>
          <ul>
            <li>Editais do seu ramo, todo dia</li>
            <li>Se vale a pena participar</li>
            <li>Aviso de certidão vencendo</li>
          </ul>
        </>
      }
    >
      <div className="form">
        <p className="eyebrow">crie sua conta</p>
        <h1>Criar conta</h1>
        <p className="lead">
          Leva menos de 1 minuto. Sem senha: use a sua conta Google ou o
          WhatsApp. Depois, é só informar o CNPJ.
        </p>
        <label className="chk">
          <input
            type="checkbox"
            id="ok"
            checked={aceitou}
            onChange={(evento) => setAceitou(evento.target.checked)}
          />
          <span>
            Li e aceito os <a href="#">Termos de uso</a> e a{" "}
            <a href="#">Política de privacidade</a> (LGPD).
          </span>
        </label>
        <BotoesDeEntrar
          google={google}
          whatsapp={whatsapp}
          erro={erro}
          liberado={aceitou}
          avisoDeAceite={AVISO_DE_ACEITE}
        />
        <p className="small">
          Já tem conta? <a href="/prototipo/entrar">Entrar</a>
        </p>
      </div>
    </Autenticacao>
  );
}
