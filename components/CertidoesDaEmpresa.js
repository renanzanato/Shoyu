import documentos from "models/documentos.js";

// As certidões federal, FGTS e trabalhista da empresa, no cartão da busca
// por CNPJ. A página inicial consulta sozinha assim que acha a empresa (POST
// /api/v1/empresas/<cnpj>/certidoes, models/busca-por-cnpj.js); aqui só
// mostra o que já veio e o que ainda está vindo.

// As que a Infosimples consulta (infra/infosimples.js, DOCUMENTOS_AUTOMATICOS).
const AUTOMATICAS = [
  "certidao_federal",
  "certidao_fgts",
  "certidao_trabalhista",
];

const DIA_ISO_EM_BRASILIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
});

// "2026-12-10" → "10/12/2026".
function emDiaMesAno(data) {
  const [ano, mes, dia] = data.split("-");

  return `${dia}/${mes}/${ano}`;
}

function situacaoEmTexto(certidao, hoje) {
  if (certidao.situacao !== "regular") {
    return "Com pendência (certidão positiva). Resolva no órgão antes de licitar.";
  }

  if (!certidao.validade) return "Regular";

  if (certidao.validade < DIA_ISO_EM_BRASILIA.format(hoje)) {
    return `Vencida em ${emDiaMesAno(certidao.validade)}`;
  }

  return `Regular, vale até ${emDiaMesAno(certidao.validade)}`;
}

function CertidoesDaEmpresa({
  certidoes,
  consultando,
  falhas,
  erro,
  hoje = new Date(),
}) {
  const temAlgo =
    consultando ||
    erro ||
    AUTOMATICAS.some((documento) => certidoes[documento] || falhas[documento]);

  if (!temAlgo) return null;

  return (
    <div style={{ margin: "12px 0 0" }}>
      <h3 style={{ fontSize: "1rem", margin: "0 0 4px" }}>Certidões</h3>
      {consultando && (
        <p className="suave" style={{ margin: "0 0 4px" }} role="status">
          Consultando nos sites oficiais... pode levar até 2 minutos. Pode ir
          olhando os editais enquanto isso.
        </p>
      )}
      <ul style={{ paddingLeft: 20, margin: 0 }}>
        {AUTOMATICAS.map((documento) => {
          const certidao = certidoes[documento];
          const nome = documentos.DOCUMENTOS[documento].nome;

          let texto;

          if (certidao) texto = situacaoEmTexto(certidao, hoje);
          else if (falhas[documento]) texto = falhas[documento];
          else if (consultando) texto = "consultando...";
          else return null;

          return (
            <li key={documento} data-documento={documento}>
              <strong>{nome}</strong>: {texto}
              {certidao?.comprovante && (
                <>
                  {" "}
                  <a
                    href={certidao.comprovante}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Ver a certidão
                  </a>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {erro && (
        <p className="mensagem mensagem-alerta" role="status">
          {erro}
        </p>
      )}
    </div>
  );
}

export default CertidoesDaEmpresa;
