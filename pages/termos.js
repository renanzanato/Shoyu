import Cabecalho from "components/Cabecalho.js";
import termos from "models/termos-texto.js";

// /termos: os Termos de Uso publicados, com o mandato (issue #73). Qualquer
// pessoa lê. O aceite, com versão e data, é da empresa no painel, antes de
// guardar a credencial.
export default function Termos() {
  return (
    <>
      <Cabecalho
        titulo="Termos de Uso · Shoyu"
        descricao="A empresa autoriza o Shoyu a agir no Compras.gov.br em nome dela, nos limites do que ela aprovou."
      />
      <main className="guia termos">
        <p className="topo">
          <a className="volta" href="/">
            ← Shoyu
          </a>
        </p>
        <p className="eyebrow">Versão {termos.VERSAO}</p>
        <h1>Termos de Uso</h1>
        <p className="lead">{termos.AVISO}</p>
        {termos.CLAUSULAS.map((clausula) => (
          <section key={clausula.titulo}>
            <h2>{clausula.titulo}</h2>
            {clausula.paragrafos.map((paragrafo) => (
              <p key={paragrafo}>{paragrafo}</p>
            ))}
          </section>
        ))}
      </main>
    </>
  );
}
