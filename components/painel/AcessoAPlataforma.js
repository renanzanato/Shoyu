import { useEffect, useRef, useState } from "react";
import { SemEmpresa } from "components/painel/Acompanhamento.js";
import { planoDa, precoPorMes } from "models/planos.js";

// A aba Acesso do painel (/app#acesso): a credencial com que o Shoyu entra
// no Compras.gov.br como a empresa (issue #69, ADR 0003). Antes de entregar,
// o Usuário lê o que está concedendo e como cortar.
//
// credencial: undefined enquanto carrega, null se não há,
//   { erro } se o cofre não abriu, ou { tipo, cpf (mascarado), guardada_em }.
// guardar({ tipo, cpf, senha, aviso_aceito }) e apagar() devolvem promessas;
// lançam Error com a mensagem para a pessoa.
//
// Com a credencial guardada, a Sessão na plataforma (issue #96): sessao é
// undefined enquanto carrega, null antes da primeira entrada, ou
// { estado, motivo, pronta_em }. entrar({ codigo }) devolve uma promessa e
// lança Error com a mensagem para a pessoa.
//
// acoes: o histórico do Shoyu na plataforma (issue #97), undefined enquanto
// carrega, ou a lista de { id, descricao, detalhe, endereco, tem_tela,
// feita_em }, da mais nova para a mais velha.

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
    } finally {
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

// Enquanto o gov.br espera a aprovação no celular, o painel pergunta de
// novo a cada tantos segundos: o Shoyu continua sozinho quando a pessoa
// aprova.
const SEGUNDOS_ENTRE_CONFERENCIAS = 5;

function SessaoNaPlataforma({ sessao, entrar }) {
  const { erro, ocupado, rodar } = useAcao();
  const estado = sessao?.estado ?? null;
  // Esperando a pessoa (no celular ou na tela ao vivo): o painel pergunta de
  // novo, e o Shoyu continua quando a tela andar. Com a tela parada, ele
  // não mexe em nada.
  const esperando = [
    "entrando",
    "aguardando_aprovacao",
    "aguardando_codigo",
    "aguardando_pessoa",
  ].includes(estado);

  // A função muda a cada desenho do painel; o relógio não recomeça por isso.
  const entrarAgora = useRef(entrar);
  useEffect(() => {
    entrarAgora.current = entrar;
  });

  // Cada resposta nova (sessao), ou cada falha, marca a próxima
  // conferência: a espera não trava num erro de rede.
  const [falhas, setFalhas] = useState(0);
  useEffect(() => {
    if (!esperando) return undefined;

    const espera = setTimeout(
      () => entrarAgora.current({}).catch(() => setFalhas((n) => n + 1)),
      SEGUNDOS_ENTRE_CONFERENCIAS * 1000,
    );

    return () => clearTimeout(espera);
  }, [esperando, sessao, falhas]);

  if (sessao === undefined) return null;

  function aoMandarCodigo(evento) {
    evento.preventDefault();
    const codigo = evento.currentTarget.elements.codigo.value.trim();

    return rodar(() => entrar({ codigo }));
  }

  return (
    <div className="note" aria-live="polite">
      <p>
        <b>Sessão no Compras.gov.br</b>
      </p>
      {estado === null ? (
        <p>
          O Shoyu ainda não entrou. Tenha o celular com o app gov.br por perto:
          na primeira vez, o gov.br pede a sua aprovação. Depois, o navegador do
          Shoyu fica como dispositivo confiável, e ele entra sozinho.
        </p>
      ) : estado === "entrando" ? (
        <p>O Shoyu está entrando no Compras.gov.br…</p>
      ) : estado === "aguardando_aprovacao" ? (
        <p>
          <b>Abra o app gov.br no celular e aprove a entrada.</b> O Shoyu espera
          aqui e continua sozinho quando você aprovar.
        </p>
      ) : estado === "aguardando_codigo" ? (
        <form onSubmit={aoMandarCodigo} noValidate>
          <p>
            O gov.br pediu o código do app gov.br. Abra o app no celular e
            digite aqui o código que aparece nele. O Shoyu usa uma vez e não
            guarda.
          </p>
          <div className="fld">
            <label htmlFor="sessao-codigo">Código do app gov.br</label>
            <input
              id="sessao-codigo"
              name="codigo"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
            />
          </div>
          <button className="btn b1" type="submit" disabled={ocupado}>
            Continuar
          </button>
        </form>
      ) : estado === "aguardando_pessoa" ? (
        <p>
          <b>O Shoyu parou e precisa de você.</b> {sessao.motivo} Quando você
          resolver, ele continua de onde parou, sem repetir nada.
        </p>
      ) : estado === "pronta" ? (
        <p>
          O Shoyu entrou no Compras.gov.br como a sua empresa em{" "}
          {new Date(sessao.pronta_em).toLocaleString("pt-BR")}. Quando o login
          cair, ele entra de novo sozinho, sem o celular.
        </p>
      ) : (
        <p>
          <b>O Shoyu parou.</b> {sessao.motivo}
        </p>
      )}
      <TelaAoVivo sessao={sessao} />
      {esperando ? null : (
        <button
          className="btn b2"
          type="button"
          onClick={() => rodar(() => entrar({}))}
          disabled={ocupado}
        >
          {estado === null
            ? "Entrar no Compras.gov.br"
            : estado === "pronta"
              ? "Conferir a entrada agora"
              : "Tentar de novo"}
        </button>
      )}
      <Erro texto={erro} />
    </div>
  );
}

// A tela ao vivo do navegador do Shoyu (issue #98): a pessoa resolve o
// captcha ou o código ali mesmo. Só existe com o navegador na nuvem.
function TelaAoVivo({ sessao }) {
  if (!["aguardando_pessoa", "aguardando_codigo"].includes(sessao?.estado)) {
    return null;
  }

  if (!sessao.tela_ao_vivo) {
    return sessao.estado === "aguardando_pessoa" ? (
      <p>
        A tela ao vivo não está disponível agora. A espera acaba sozinha em
        alguns minutos, e aí você pode tentar de novo.
      </p>
    ) : null;
  }

  return (
    <iframe
      className="tela-ao-vivo"
      title="A tela do navegador do Shoyu, ao vivo"
      src={sessao.tela_ao_vivo}
      sandbox="allow-same-origin allow-scripts"
      allow="clipboard-read; clipboard-write"
    />
  );
}

// A credencial guardada, ou o cofre que não abriu: nos dois casos, a pessoa
// pode apagar.
function Guardada({ credencial, apagar, sessao, entrar }) {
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
      {credencial.erro ? null : (
        <SessaoNaPlataforma sessao={sessao} entrar={entrar} />
      )}
    </div>
  );
}

const SITUACOES = {
  active: "em dia",
  trialing: "em dia (período de teste)",
  past_due:
    "com a última cobrança recusada. O Stripe tenta de novo; confira o cartão",
  incomplete: "esperando a confirmação do pagamento",
  incomplete_expired: "não concluída: o pagamento não foi confirmado",
  unpaid: "suspensa por falta de pagamento",
  canceled: "cancelada",
  paused: "pausada",
};

// O Plano da empresa: o gratuito, ou o de R$ 90 por mês, com a Assinatura
// paga no Stripe (models/planos.js). O cartão é digitado na página do
// Stripe, nunca aqui. assinatura: undefined enquanto carrega (ou se o
// Shoyu não conseguiu ler), null se nunca assinou, ou { situacao,
// liberada, valida_ate }. assinar() e abrirPortal() levam a pessoa ao
// Stripe; lançam Error com a mensagem para a pessoa.
function Assinatura({ assinatura, assinar, abrirPortal }) {
  const { erro, ocupado, rodar } = useAcao();

  if (assinatura === undefined) return null;

  const pago = planoDa(assinatura) === "pago";
  const preco = precoPorMes();

  return (
    <section aria-labelledby="assinatura">
      <h2 id="assinatura">Plano</h2>
      {pago ? (
        <p>
          A sua empresa está no <b>plano de {preco}</b>, com a assinatura{" "}
          <b>{SITUACOES[assinatura.situacao] ?? assinatura.situacao}</b>
          {assinatura.valida_ate ? (
            <>
              , renovada em{" "}
              {new Date(assinatura.valida_ate).toLocaleDateString("pt-BR")}
            </>
          ) : null}
          .
        </p>
      ) : (
        <>
          <p>
            A sua empresa está no <b>plano gratuito</b>
            {assinatura ? (
              <>
                {" "}
                (a assinatura está{" "}
                {SITUACOES[assinatura.situacao] ?? assinatura.situacao})
              </>
            ) : null}
            .
          </p>
          <p>
            O plano pago custa <b>{preco}</b>, no cartão, na página segura do
            Stripe: o Shoyu não vê nem guarda o número do cartão.
          </p>
        </>
      )}
      {pago ? (
        <button
          className="btn b3"
          type="button"
          onClick={() => rodar(abrirPortal)}
          disabled={ocupado}
        >
          Cartão, faturas e cancelamento
        </button>
      ) : (
        <button
          className="btn"
          type="button"
          onClick={() => rodar(assinar)}
          disabled={ocupado}
        >
          Assinar por {preco}
        </button>
      )}
      <Erro texto={erro} />
    </section>
  );
}

// O que o Shoyu fez na plataforma, com a tela de cada passo. A foto vem só
// quando a pessoa abre: são dezenas de imagens.
function Historico({ acoes }) {
  if (acoes === undefined) return null;

  return (
    <section aria-labelledby="historico-na-plataforma">
      <h2 id="historico-na-plataforma">O que o Shoyu fez na plataforma</h2>
      {acoes.length === 0 ? (
        <div className="empty">O Shoyu ainda não fez nada na plataforma.</div>
      ) : (
        <ol className="historico">
          {acoes.map((acao) => (
            <li key={acao.id}>
              <p>
                <time dateTime={acao.feita_em}>
                  {new Date(acao.feita_em).toLocaleString("pt-BR")}
                </time>{" "}
                <b>{acao.descricao}</b>
                {acao.detalhe ? <> {acao.detalhe}</> : null}
              </p>
              {acao.endereco ? <p className="fonte">{acao.endereco}</p> : null}
              {acao.tem_tela ? (
                <details>
                  <summary>Ver a tela</summary>
                  {/* next/image não serve: o otimizador busca a foto sem o
                      cookie de quem entrou, e a rota só entrega a quem
                      entregou a credencial. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/v1/minha-empresa/acoes-na-plataforma/${acao.id}`}
                    alt={`A tela quando o Shoyu: ${acao.descricao}`}
                    loading="lazy"
                  />
                </details>
              ) : (
                <p className="fonte">Sem a foto desta tela.</p>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default function AcessoAPlataforma({
  empresa,
  credencial,
  guardar,
  apagar,
  sessao,
  entrar,
  acoes,
  assinatura,
  assinar,
  abrirPortal,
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
        <Guardada
          credencial={credencial}
          apagar={apagar}
          sessao={sessao}
          entrar={entrar}
        />
      ) : (
        <Formulario guardar={guardar} />
      )}
      {empresa ? (
        <Assinatura
          assinatura={assinatura}
          assinar={assinar}
          abrirPortal={abrirPortal}
        />
      ) : null}
      {empresa ? <Historico acoes={acoes} /> : null}
    </>
  );
}
