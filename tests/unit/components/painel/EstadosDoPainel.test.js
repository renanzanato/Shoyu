import { renderToStaticMarkup } from "react-dom/server";
import AcessoAPlataforma from "components/painel/AcessoAPlataforma.js";
import Avisos from "components/painel/Avisos.js";
import ChancePro from "components/painel/Chance.js";
import Documentos from "components/painel/Documentos.js";
import { Funil } from "components/painel/Acompanhamento.js";
import { linhaDoDocumento } from "models/painel.js";

// Issue #140, fatia 1: carregando não é vazio, falha não é vazio, e a
// falha oferece tentar de novo. Fatia 4: documentos por urgência e vazio
// com mensagem. Fatia 6: a chance Pro sem número para quem não é Pro e
// sem base inventada para quem é.
const EMPRESA = { cnpj: "26546841000192" };
const FUNIL_VAZIO = { etapas: [], itens: [], descartados: [] };

function html(elemento) {
  return renderToStaticMarkup(elemento).replace(/<!-- -->/g, "");
}

describe("Funil", () => {
  const base = {
    empresa: EMPRESA,
    funil: FUNIL_VAZIO,
    abrir: () => {},
    mover: () => {},
    remover: () => {},
    restaurar: () => {},
  };

  test("carregando diz que está carregando, não que está vazio", () => {
    const pagina = html(<Funil {...base} estado="carregando" />);

    expect(pagina).toContain("Carregando o funil");
    expect(pagina).not.toContain("Nenhum edital em andamento");
  });

  test("erro diz que falhou e oferece tentar de novo", () => {
    const pagina = html(
      <Funil {...base} estado="erro" tentarDeNovo={() => {}} />,
    );

    expect(pagina).toContain("Não deu para carregar o funil agora");
    expect(pagina).toContain("Tentar de novo");
    expect(pagina).not.toContain("Nenhum edital em andamento");
  });

  test("pronto e vazio é o vazio de verdade", () => {
    const pagina = html(<Funil {...base} estado="pronto" />);

    expect(pagina).toContain("Nenhum edital em andamento");
  });
});

describe("Avisos", () => {
  const base = {
    empresa: EMPRESA,
    avisos: [],
    emFoco: null,
    marcarLido: () => {},
    aprovarPendencia: async () => {},
  };

  test("carregando, erro e vazio são três coisas diferentes", () => {
    expect(html(<Avisos {...base} estado="carregando" />)).toContain(
      "Carregando os avisos",
    );

    const erro = html(
      <Avisos {...base} estado="erro" tentarDeNovo={() => {}} />,
    );
    expect(erro).toContain("Não deu para carregar os avisos agora");
    expect(erro).toContain("Tentar de novo");
    expect(erro).not.toContain("Nenhum aviso por enquanto");

    expect(html(<Avisos {...base} estado="pronto" />)).toContain(
      "Nenhum aviso por enquanto",
    );
  });
});

function documento(tipo, situacao, validade) {
  return linhaDoDocumento({
    tipo,
    nome: tipo,
    temValidade: validade !== undefined,
    comoObter: null,
    enviado: validade
      ? { nomeArquivo: `${tipo}.pdf`, validade, enviadoEm: null, tamanho: 1 }
      : null,
    consultada: null,
    situacao,
  });
}

describe("Documentos", () => {
  const base = { empresa: EMPRESA, enviar: async () => {} };

  test("erro não vira lista vazia e oferece tentar de novo", () => {
    const pagina = html(
      <Documentos
        {...base}
        documentos={null}
        estado="erro"
        tentarDeNovo={() => {}}
      />,
    );

    expect(pagina).toContain("Não deu para carregar os documentos agora");
    expect(pagina).toContain("Tentar de novo");
    expect(pagina).not.toContain("Nenhum documento na lista");
  });

  test("vazio de verdade tem mensagem própria", () => {
    const pagina = html(
      <Documentos {...base} documentos={[]} estado="pronto" />,
    );

    expect(pagina).toContain("Nenhum documento na lista ainda");
  });

  test("ordem por urgência: vencido, vence em breve, faltando, em dia", () => {
    const documentos = [
      documento("em_dia", "valida", "2027-06-01"),
      documento("faltando", "faltando"),
      documento("vence_logo", "vence_em_breve", "2026-12-28"),
      documento("vencido_recente", "vencida", "2026-12-01"),
      documento("vencido_antigo", "vencida", "2026-01-01"),
    ];

    const pagina = html(
      <Documentos {...base} documentos={documentos} estado="pronto" />,
    );
    const ordem = [...pagina.matchAll(/data-tipo="([^"]+)"/g)].map(
      ([, tipo]) => tipo,
    );

    expect(ordem).toEqual([
      "vencido_antigo",
      "vencido_recente",
      "vence_logo",
      "faltando",
      "em_dia",
    ]);
  });

  test("validade e situação levam o rótulo para o celular", () => {
    const pagina = html(
      <Documentos
        {...base}
        documentos={[documento("em_dia", "valida", "2027-06-01")]}
        estado="pronto"
      />,
    );

    expect(pagina).toContain('data-rotulo="Validade"');
    expect(pagina).toContain('data-rotulo="Situação"');
  });
});

describe("Sessão e Histórico (aba Acesso)", () => {
  const credencial = {
    tipo: "govbr",
    cpf: "***.***.***-00",
    guardada_em: "2026-12-01T12:00:00.000Z",
  };
  const base = {
    empresa: EMPRESA,
    credencial,
    guardar: async () => {},
    apagar: async () => {},
    termos: { versao: "1", aceito: true, aceito_em: null },
    aceitar: async () => {},
    entrar: async () => {},
  };

  test("sessão carregando e com erro, sem sumir da tela", () => {
    const carregando = html(
      <AcessoAPlataforma
        {...base}
        sessao={undefined}
        acoes={[]}
        estadoDaSessao="carregando"
        estadoDoHistorico="pronto"
      />,
    );
    expect(carregando).toContain("Carregando a sessão na plataforma");

    const erro = html(
      <AcessoAPlataforma
        {...base}
        sessao={undefined}
        acoes={[]}
        estadoDaSessao="erro"
        tentarSessaoDeNovo={() => {}}
        estadoDoHistorico="pronto"
      />,
    );
    expect(erro).toContain("Não deu para carregar a sessão na plataforma");
    expect(erro).toContain("Tentar de novo");
  });

  test("histórico carregando, com erro e vazio são diferentes", () => {
    const comum = { ...base, sessao: null, estadoDaSessao: "pronto" };

    expect(
      html(
        <AcessoAPlataforma
          {...comum}
          acoes={undefined}
          estadoDoHistorico="carregando"
        />,
      ),
    ).toContain("Carregando o histórico na plataforma");

    const erro = html(
      <AcessoAPlataforma
        {...comum}
        acoes={undefined}
        estadoDoHistorico="erro"
        tentarHistoricoDeNovo={() => {}}
      />,
    );
    expect(erro).toContain("Não deu para carregar o histórico na plataforma");
    expect(erro).toContain("Tentar de novo");
    expect(erro).not.toContain("ainda não fez nada");

    expect(
      html(
        <AcessoAPlataforma {...comum} acoes={[]} estadoDoHistorico="pronto" />,
      ),
    ).toContain("O Shoyu ainda não fez nada na plataforma");
  });
});

describe("Chance Pro", () => {
  test("quem não é Pro vê o bloqueio, sem número", () => {
    const pagina = html(
      <ChancePro
        chance={{
          estado: "bloqueado_plano_pro",
          chance: null,
          faixa: null,
          preco_pro_centavos: 29700,
        }}
      />,
    );

    expect(pagina).toContain("exclusiva do plano Pro");
    expect(pagina).not.toMatch(/\d+%/);
    expect(pagina).not.toContain("297");
  });

  test("Pro sem base vê a ausência de base, sem número inventado", () => {
    const pagina = html(
      <ChancePro
        chance={{
          estado: "sem_base_suficiente",
          chance: null,
          faixa: null,
          base: { semelhantes: 0, minimo: 30 },
        }}
      />,
    );

    expect(pagina).toContain("sem base suficiente ainda");
    expect(pagina).toContain("0 pregões semelhantes");
    expect(pagina).not.toMatch(/\d+%/);
  });

  test("estimada mostra o número que veio do servidor", () => {
    const pagina = html(
      <ChancePro
        chance={{
          estado: "estimada",
          chance: 0.42,
          faixa: { minima: 0.3, maxima: 0.55 },
          base: { semelhantes: 80, minimo: 30 },
        }}
      />,
    );

    expect(pagina).toContain("42%");
    expect(pagina).toContain("30% a 55%");
  });

  test("carregando e erro da chance são honestos", () => {
    expect(html(<ChancePro chance={null} estado="carregando" />)).toContain(
      "carregando",
    );
    const erro = html(
      <ChancePro chance={null} estado="erro" tentarDeNovo={() => {}} />,
    );
    expect(erro).toContain("Não deu para carregar a chance");
    expect(erro).toContain("Tentar de novo");
  });
});
