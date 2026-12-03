import { Erro, useAcao } from "components/painel/Acao.js";
import { SemEmpresa } from "components/painel/Acompanhamento.js";

// A aba Configurações do painel (/app#configuracoes, issue #53): o
// endereço, o representante legal e os dados bancários que se repetem em
// toda Proposta. A página de proposta já abre com eles.
//
// configuracoes: undefined enquanto carrega, null antes de guardar, ou
// { endereco, representante, banco } como a API devolve, ou { erro } se não
// carregou (sem formulário: em branco, ele apagaria o que está guardado).
// guardar(dados)
// devolve uma promessa e lança Error com a mensagem para a pessoa.

const GRUPOS = [
  {
    titulo: "Endereço",
    grupo: "endereco",
    campos: [
      { nome: "logradouro", rotulo: "Rua" },
      { nome: "numero", rotulo: "Número" },
      { nome: "complemento", rotulo: "Complemento" },
      { nome: "bairro", rotulo: "Bairro" },
      { nome: "cep", rotulo: "CEP", numerico: true },
    ],
  },
  {
    titulo: "Representante legal",
    grupo: "representante",
    campos: [
      { nome: "nome", rotulo: "Nome do representante legal" },
      { nome: "cpf", rotulo: "CPF do representante legal", numerico: true },
    ],
  },
  {
    titulo: "Dados bancários",
    grupo: "banco",
    campos: [
      { nome: "banco", rotulo: "Banco", numerico: true },
      { nome: "agencia", rotulo: "Agência" },
      { nome: "conta", rotulo: "Conta" },
    ],
  },
];

function Formulario({ configuracoes, guardar }) {
  const { erro, ocupado, rodar } = useAcao();

  function aoGuardar(evento) {
    evento.preventDefault();
    const elementos = evento.currentTarget.elements;
    const dados = Object.fromEntries(
      GRUPOS.map(({ grupo, campos }) => [
        grupo,
        Object.fromEntries(
          campos.map(({ nome }) => [nome, elementos[`${grupo}-${nome}`].value]),
        ),
      ]),
    );

    return rodar(() => guardar(dados));
  }

  return (
    <form className="form-de-configuracoes" onSubmit={aoGuardar} noValidate>
      {GRUPOS.map(({ titulo, grupo, campos }) => (
        <fieldset key={grupo}>
          <legend>{titulo}</legend>
          {campos.map(({ nome, rotulo, numerico }) => {
            const id = `${grupo}-${nome}`;

            return (
              <div className="campo-de-configuracao" key={id}>
                <label htmlFor={`configuracoes-${id}`}>{rotulo}</label>
                <input
                  id={`configuracoes-${id}`}
                  name={id}
                  inputMode={numerico ? "numeric" : undefined}
                  defaultValue={configuracoes?.[grupo]?.[nome] ?? undefined}
                />
              </div>
            );
          })}
        </fieldset>
      ))}
      <button className="btn b2" type="submit" disabled={ocupado}>
        {ocupado ? "Guardando..." : "Guardar"}
      </button>
      <Erro texto={erro} />
    </form>
  );
}

export default function Configuracoes({ empresa, configuracoes, guardar }) {
  return (
    <>
      <p className="eyebrow">os dados de toda proposta</p>
      <h1>Configurações</h1>
      <p className="lead">
        O endereço, o representante legal e os dados bancários da empresa. A
        proposta de cada edital já abre com eles, e você ainda pode mudar lá. Só
        você vê.
      </p>
      {!empresa ? (
        <SemEmpresa oQue="guardar os dados da proposta" />
      ) : configuracoes === undefined ? (
        <div className="empty">Carregando…</div>
      ) : configuracoes?.erro ? (
        <Erro texto={configuracoes.erro} />
      ) : (
        <Formulario
          // Guardou: o formulário volta com o que a API devolveu (CEP e CPF
          // só com os números).
          key={JSON.stringify(configuracoes)}
          configuracoes={configuracoes}
          guardar={guardar}
        />
      )}
    </>
  );
}
