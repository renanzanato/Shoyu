import { useState } from "react";
import { SemEmpresa } from "components/painel/Acompanhamento.js";

// A aba Acesso do painel (/app#acesso): a credencial com que o Shoyu entra
// no Compras.gov.br como a empresa (issue #69, ADR 0003). Antes de entregar,
// o Usuário lê o que está concedendo e como cortar.
//
// credencial: undefined enquanto carrega, null se não há,
//   { erro } se o cofre não abriu, ou { tipo, cpf (mascarado), guardada_em }.
// guardar({ tipo, cpf, senha, aviso_aceito }) e apagar() devolvem promessas;
// lançam Error com a mensagem para a pessoa.

const APAGAR_AQUI =
  "Para cortar o acesso, apague a credencial aqui: o Shoyu esquece na hora.";

// O que a tela diz de cada tipo de acesso.
const TIPOS = {
  govbr: {
    titulo: "O seu gov.br",
    aviso: (
      <p>
        <b>
          Com o seu gov.br, o Shoyu passa a ter acesso a tudo o que ele abre
        </b>
        , não só às licitações: INSS, Receita Federal, imposto de renda e
        qualquer outro serviço do gov.br. O Shoyu só usa o Compras.gov.br, mas o
        acesso é o da conta inteira. Se preferir algo mais seguro, use um CPF
        colaborador da empresa.
      </p>
    ),
    comoCortar: `${APAGAR_AQUI} Por garantia, troque a senha do gov.br e tire o navegador do Shoyu dos dispositivos confiáveis no aplicativo gov.br.`,
  },
  colaborador: {
    titulo: "CPF colaborador da empresa (mais seguro)",
    aviso: (
      <p>
        <b>O Shoyu entra com o gov.br deste CPF</b>, cadastrado no
        Compras.gov.br como colaborador da empresa, com acesso só às licitações
        do CNPJ. É mais seguro porque não é o seu gov.br, mas a senha abre o
        gov.br inteiro de quem tem este CPF: INSS, Receita Federal, imposto de
        renda. Use o CPF de alguém da empresa que concorde com isso.
      </p>
    ),
    comoCortar: `${APAGAR_AQUI} Por garantia, troque a senha do gov.br deste CPF e tire o colaborador da empresa no Compras.gov.br.`,
  },
};

// Roda a ação da tela, com o erro para a pessoa e o botão travado enquanto
// espera. `aoTerminar` só roda se deu certo.
function useAcao() {
  const [erro, setErro] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  async function rodar(acao) {
    setErro(null);
    setOcupado(true);

    try {
      await acao();
    } catch (falha) {
      setErro(falha.message);
      setOcupado(false);
    }
  }

  return { erro, setErro, ocupado, rodar };
}

function Erro({ texto }) {
  return texto ? (
    <p className="erro" role="alert">
      {texto}
    </p>
  ) : null;
}

function Formulario({ guardar }) {
  const [tipo, setTipo] = useState("govbr");
  const { erro, setErro, ocupado, rodar } = useAcao();

  function aoGuardar(evento) {
    evento.preventDefault();
    const campos = evento.currentTarget.elements;

    if (!campos.aviso_aceito.checked) {
      return setErro("Leia e aceite o aviso de acesso antes de guardar.");
    }

    return rodar(() =>
      guardar({
        tipo,
        cpf: campos.cpf.value,
        senha: campos.senha.value,
        aviso_aceito: true,
      }),
    );
  }

  return (
    <form className="form-de-envio" onSubmit={aoGuardar} noValidate>
      <fieldset className="fld">
        <legend>Com que acesso o Shoyu entra</legend>
        {Object.entries(TIPOS).map(([valor, { titulo }]) => (
          <label key={valor}>
            <input
              type="radio"
              name="tipo"
              value={valor}
              checked={tipo === valor}
              onChange={() => setTipo(valor)}
            />{" "}
            {titulo}
          </label>
        ))}
      </fieldset>
      <div className="note" role="note">
        {TIPOS[tipo].aviso}
        <p>{TIPOS[tipo].comoCortar}</p>
      </div>
      <div className="fld">
        <label htmlFor="credencial-cpf">CPF</label>
        <input
          id="credencial-cpf"
          name="cpf"
          inputMode="numeric"
          autoComplete="off"
          required
        />
      </div>
      <div className="fld">
        <label htmlFor="credencial-senha">Senha do gov.br</label>
        <input
          id="credencial-senha"
          name="senha"
          type="password"
          autoComplete="off"
          required
        />
      </div>
      <label className="fld">
        <input type="checkbox" name="aviso_aceito" /> Li o aviso e autorizo o
        Shoyu a entrar no Compras.gov.br em nome da empresa.
      </label>
      <button className="btn b1" type="submit" disabled={ocupado}>
        Guardar no cofre
      </button>
      <Erro texto={erro} />
    </form>
  );
}

// A credencial guardada, ou o cofre que não abriu: nos dois casos, a pessoa
// pode apagar.
function Guardada({ credencial, apagar }) {
  const { erro, ocupado, rodar } = useAcao();
  const tipo = TIPOS[credencial.tipo];

  return (
    <div className="note">
      {credencial.erro ? (
        <p>
          <b>{credencial.erro}</b> Há uma credencial guardada que o Shoyu não
          conseguiu abrir. Você pode apagá-la mesmo assim.
        </p>
      ) : (
        <>
          <p>
            <b>{tipo.titulo}</b>, CPF {credencial.cpf}, guardado no cofre em{" "}
            {new Date(credencial.guardada_em).toLocaleDateString("pt-BR")}.
          </p>
          <p>{tipo.comoCortar}</p>
        </>
      )}
      <button
        className="btn b3"
        type="button"
        onClick={() => rodar(apagar)}
        disabled={ocupado}
      >
        Apagar a credencial
      </button>
      <Erro texto={erro} />
    </div>
  );
}

export default function AcessoAPlataforma({
  empresa,
  credencial,
  guardar,
  apagar,
}) {
  return (
    <>
      <p className="eyebrow">o Shoyu entra como a sua empresa</p>
      <h1>Acesso à plataforma</h1>
      <p className="lead">
        Para enviar a Proposta e acompanhar a disputa, o Shoyu entra no
        Compras.gov.br com o acesso que você entregar. A credencial fica num
        cofre, cifrada, e você apaga quando quiser.
      </p>
      {!empresa ? (
        <SemEmpresa oQue="entregar o acesso à plataforma" />
      ) : credencial === undefined ? (
        <div className="empty">Carregando…</div>
      ) : credencial ? (
        <Guardada credencial={credencial} apagar={apagar} />
      ) : (
        <Formulario guardar={guardar} />
      )}
    </>
  );
}
