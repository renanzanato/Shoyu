import { useState } from "react";
import Autenticacao, {
  Campo,
  Mensagem,
} from "components/prototipo/Autenticacao.js";
import { formatarCnpj, formatarTelefone } from "models/prototipo/campos.js";
import { forcaDaSenha, validarCadastro } from "models/prototipo/conta.js";

const DICAS = ["use letras e números", "fraca", "boa", "forte"];
const CORES = ["var(--err)", "var(--err)", "#E5B800", "var(--verde)"];

export default function Cadastro() {
  const [erros, definirErros] = useState({});
  const [mensagem, definirMensagem] = useState("");
  const [forca, definirForca] = useState(0);

  function cadastrar(evento) {
    evento.preventDefault();
    const campos = evento.currentTarget.elements;
    const resultado = validarCadastro({
      nome: campos.namedItem("nome").value,
      email: campos.namedItem("mail").value,
      telefone: campos.namedItem("cel").value,
      cnpj: campos.namedItem("cnpj").value,
      senha: campos.namedItem("pass").value,
    });
    const consentimento = campos.namedItem("ok").checked;
    definirErros(resultado);
    definirMensagem(
      consentimento
        ? ""
        : "Para continuar, aceite os Termos e a Política de privacidade.",
    );

    if (consentimento && Object.values(resultado).every((erro) => !erro)) {
      window.location.assign("/prototipo/app#inicio");
    }
  }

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
      <form onSubmit={cadastrar} noValidate>
        <p className="eyebrow">crie sua conta</p>
        <h1>Criar conta</h1>
        <p className="lead">Leva menos de 2 minutos.</p>
        <Campo
          id="nome"
          rotulo="Seu nome"
          autoComplete="name"
          placeholder="Como devemos te chamar?"
          erro={erros.nome}
        />
        <Campo
          id="mail"
          rotulo="E-mail"
          type="email"
          autoComplete="email"
          placeholder="voce@empresa.com.br"
          erro={erros.mail}
        />
        <div className="two">
          <Campo
            id="cel"
            rotulo="WhatsApp"
            inputMode="tel"
            autoComplete="tel"
            placeholder="(11) 90000-0000"
            dica="onde chegam os alertas"
            erro={erros.cel}
            onChange={(evento) => {
              evento.target.value = formatarTelefone(evento.target.value);
            }}
          />
          <Campo
            id="cnpj"
            rotulo="CNPJ da empresa"
            inputMode="numeric"
            placeholder="00.000.000/0001-00"
            erro={erros.cnpj}
            onChange={(evento) => {
              evento.target.value = formatarCnpj(evento.target.value);
            }}
          />
        </div>
        <Campo
          id="pass"
          rotulo="Senha"
          type="password"
          autoComplete="new-password"
          placeholder="mínimo 8 caracteres"
          erro={erros.pass}
          dica={DICAS[forca]}
          onChange={(evento) => definirForca(forcaDaSenha(evento.target.value))}
          medidor={
            <div className="meter" aria-hidden="true">
              <i
                style={{
                  width: `${(forca / 3) * 100}%`,
                  background: CORES[forca],
                }}
              />
            </div>
          }
        />
        <label className="chk">
          <input type="checkbox" id="ok" />
          <span>
            Li e aceito os <a href="#">Termos de uso</a> e a{" "}
            <a href="#">Política de privacidade</a> (LGPD).
          </span>
        </label>
        <button className="btn b1" type="submit">
          Criar conta
        </button>
        <Mensagem>{mensagem}</Mensagem>
        <p className="small">
          Já tem conta? <a href="/prototipo/entrar">Entrar</a>
        </p>
      </form>
    </Autenticacao>
  );
}
