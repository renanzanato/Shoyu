import Autenticacao from "components/Autenticacao.js";
import BotoesDeEntrar from "components/BotoesDeEntrar.js";
import { propsDoLogin } from "models/paginas-de-login.js";

// /cadastro: criar conta é o mesmo login (Google ou WhatsApp), porque a conta
// nasce na primeira entrada. O CNPJ a pessoa informa já dentro do painel.
export function getServerSideProps(contexto) {
  return propsDoLogin(contexto);
}

export default function Cadastro({ google, whatsapp, erro }) {
  return (
    <Autenticacao
      titulo="Criar conta"
      lateral={
        <>
          <h2>
            Comece pelo CNPJ. <em>O resto o Shoyu organiza.</em>
          </h2>
          <p>Em poucos minutos você vê as oportunidades da sua empresa.</p>
          <ul>
            <li>Editais abertos do seu ramo</li>
            <li>Se ainda dá para mandar proposta</li>
            <li>Certidões e documentos em dia</li>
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
        <BotoesDeEntrar google={google} whatsapp={whatsapp} erro={erro} />
        <p className="small">
          Já tem conta? <a href="/entrar">Entrar</a>
        </p>
      </div>
    </Autenticacao>
  );
}
