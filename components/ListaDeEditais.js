import Link from "next/link";
import Elegibilidade from "components/Elegibilidade.js";
import apresentacao from "models/apresentacao.js";
import documentos from "models/documentos.js";
import encaixe from "models/encaixe.js";

// Vai em todo card que mostra um resumo feito por IA, sem exceção.
export const SELO_DA_IA = "Resumo gerado por IA. Confira o edital original.";

const MAXIMOS = encaixe.maximos();

function Nota({ nota, detalhamento }) {
  return (
    <details className="nota">
      <summary>
        <span className="nota-valor">{nota}/100</span>
        <span className="suave"> encaixe com a sua empresa</span>
      </summary>
      <ul className="nota-conta" aria-label="Como a nota foi calculada">
        {apresentacao
          .detalhamentoEmTexto(detalhamento, MAXIMOS)
          .map((linha) => (
            <li key={linha}>{linha}</li>
          ))}
      </ul>
    </details>
  );
}

function Prazo({ prazo }) {
  const faltam = apresentacao.faltamDias(prazo);

  return (
    <>
      {apresentacao.formatarPrazo(prazo)}
      {faltam && <strong> ({faltam})</strong>}
    </>
  );
}

// Quantos documentos faltam para a empresa, se o edital já foi lido
// (models/documentos.js, a mesma conta do checklist). Nada se não foi.
function Pendencias({ edital, empresa, marcados, certidoes }) {
  if (!edital.exigencias || !empresa) return null;

  const { resumo } = documentos.montarChecklist({
    exigencias: edital.exigencias,
    empresa,
    marcados,
    certidoes,
    prazo: edital.data_encerramento_proposta,
  });

  return (
    <p>
      <strong>
        {resumo.faltam === 0
          ? `Nenhum documento faltando (${resumo.total} pedidos)`
          : `Faltam ${resumo.faltam} de ${resumo.total} documentos`}
      </strong>
    </p>
  );
}

function CardDeEdital({ edital, cnpj, resumindo, ...daEmpresa }) {
  const resumo = apresentacao.textoDoResumo(edital.resumo);

  return (
    <li className="cartao card" data-nota={edital.nota}>
      <Nota nota={edital.nota} detalhamento={edital.detalhamento} />

      <h3>
        <Link href={`/editais/${edital.id}`}>
          {resumo ?? edital.objeto_compra}
        </Link>
      </h3>
      {resumo && <p className="selo">{SELO_DA_IA}</p>}
      {!resumo && resumindo && <p className="suave">Resumindo com IA...</p>}

      <dl className="dados">
        <dt>Órgão</dt>
        <dd>{edital.orgao_razao_social ?? "não informado"}</dd>
        <dt>Local</dt>
        <dd>
          {apresentacao.cidadeUf(
            edital.unidade_municipio_nome,
            edital.unidade_uf_sigla,
          )}
        </dd>
        <dt>Valor estimado</dt>
        <dd>{apresentacao.formatarValor(edital.valor_total_estimado)}</dd>
        <dt>Prazo</dt>
        <dd>
          <Prazo prazo={edital.data_encerramento_proposta} />
        </dd>
      </dl>

      <Elegibilidade decisao={edital.elegibilidade} />

      <ul className="motivos" aria-label="Por que combinou">
        {edital.motivos.map((motivo) => (
          <li key={`${motivo.tipo}:${motivo.descricao}`}>{motivo.descricao}</li>
        ))}
      </ul>

      {edital.link_original && (
        <a
          className="botao botao-secundario"
          href={edital.link_original}
          target="_blank"
          rel="noopener noreferrer"
        >
          Ver edital original
        </a>
      )}

      <Pendencias edital={edital} {...daEmpresa} />

      {cnpj && (
        <Link
          className="botao botao-secundario"
          href={`/editais/${edital.id}?cnpj=${cnpj}`}
        >
          Ver o que falta
        </Link>
      )}
    </li>
  );
}

// Os editais que combinam com a empresa, mas não entram em Novas
// oportunidades: restritos a convocados, encerrados, suspensos ou não
// confirmados como abertos.
export function ForaDasNovas({ editais }) {
  if (!editais?.length) return null;

  const titulo =
    editais.length === 1
      ? "1 edital combina, mas ficou fora das novas oportunidades"
      : `${editais.length} editais combinam, mas ficaram fora das novas oportunidades`;

  return (
    <section
      className="fora-das-novas"
      aria-label="Fora das novas oportunidades"
    >
      <details>
        <summary>
          <strong>{titulo}</strong>
        </summary>
        <ul className="lista">
          {editais.map((edital) => (
            <li className="cartao" key={edital.id}>
              <h3>
                <Link href={`/editais/${edital.id}`}>
                  {apresentacao.textoDoResumo(edital.resumo) ??
                    edital.objeto_compra}
                </Link>
              </h3>
              <Elegibilidade decisao={edital.elegibilidade} />
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

// Os cards dos editais, na ordem em que vieram (a API já ordena pela nota).
// Com o `cnpj` da empresa, cada card leva ao checklist dela para o edital.
// `resumindo`: ids dos editais que a IA está resumindo agora. Com a
// `empresa`, as `marcados` (do navegador) e as `certidoes` dela, o card dos
// editais já lidos diz quantos documentos faltam.
function ListaDeEditais({
  editais,
  cnpj = null,
  resumindo = [],
  empresa = null,
  marcados = {},
  certidoes = {},
}) {
  return (
    <ul className="lista">
      {editais.map((edital) => (
        <CardDeEdital
          edital={edital}
          cnpj={cnpj}
          resumindo={resumindo.includes(edital.id)}
          empresa={empresa}
          marcados={marcados}
          certidoes={certidoes}
          key={edital.id}
        />
      ))}
    </ul>
  );
}

export default ListaDeEditais;
