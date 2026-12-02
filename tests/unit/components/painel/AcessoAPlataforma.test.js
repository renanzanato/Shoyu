import { renderToStaticMarkup } from "react-dom/server";
import AcessoAPlataforma from "components/painel/AcessoAPlataforma.js";

// A aba Acesso do painel (/app#acesso): a credencial do Compras.gov.br no
// cofre (issue #69). O Usuário vê o aviso de acesso antes de entregar a
// credencial, e como cortar esse acesso.
const EMPRESA = { cnpj: "26546841000192" };

const GUARDADA = {
  tipo: "govbr",
  cpf: "***.982.247-**",
  guardada_em: "2026-12-01T15:00:00.000Z",
  aviso_aceito_em: "2026-12-01T15:00:00.000Z",
};

function html(props = {}) {
  return renderToStaticMarkup(
    <AcessoAPlataforma
      empresa={EMPRESA}
      credencial={null}
      guardar={async () => {}}
      apagar={async () => {}}
      {...props}
    />,
  ).replace(/<!-- -->/g, "");
}

test("sem empresa, pede para escolher antes", () => {
  const pagina = html({ empresa: null });

  expect(pagina).not.toContain("<form");
  expect(pagina).toMatch(/empresa/i);
});

test("antes de guardar, o aviso diz que o gov.br inteiro fica aberto ao Shoyu", () => {
  const pagina = html();

  expect(pagina).toContain("<form");
  expect(pagina).toMatch(/INSS/);
  expect(pagina).toMatch(/Receita Federal/);
  expect(pagina).toMatch(/imposto de renda/);
});

test("o aviso diz como cortar o acesso", () => {
  const pagina = html();

  expect(pagina).toMatch(/apague a credencial aqui/i);
  expect(pagina).toMatch(/troque a senha do gov\.br/i);
});

test("oferece o CPF colaborador como opção mais segura", () => {
  const pagina = html();

  expect(pagina).toMatch(/value="colaborador"/);
  expect(pagina).toMatch(/mais segur/i);
});

test("guardar só depois de marcar que leu o aviso", () => {
  const pagina = html();

  expect(pagina).toMatch(/type="checkbox"[^>]*name="aviso_aceito"/);
  expect(pagina).toMatch(/type="password"/);
});

test("com a credencial guardada, mostra o CPF mascarado e o botão de apagar", () => {
  const pagina = html({ credencial: GUARDADA });

  expect(pagina).toContain("***.982.247-**");
  expect(pagina).toMatch(/Apagar a credencial/);
  expect(pagina).toMatch(/troque a senha do gov\.br/i);
  expect(pagina).not.toMatch(/type="password"/);
});

test("enquanto carrega, não mostra o formulário", () => {
  const pagina = html({ credencial: undefined });

  expect(pagina).not.toContain("<form");
});

// O cofre não abriu (chave trocada, fora do ar): a pessoa sabe que algo
// ficou guardado e continua podendo apagar.
test("se o cofre não abre, mostra o problema e ainda deixa apagar", () => {
  const pagina = html({
    credencial: { erro: "O cofre está fora do ar agora." },
  });

  expect(pagina).toContain("O cofre está fora do ar agora.");
  expect(pagina).toMatch(/Apagar a credencial/);
  expect(pagina).not.toContain("<form");
});

// A Sessão na plataforma (issue #96): com a credencial guardada, a pessoa
// vê se o Shoyu já entrou no Compras.gov.br e o que falta da parte dela.
describe("Sessão no Compras.gov.br", () => {
  function comSessao(sessao) {
    return html({ credencial: GUARDADA, sessao, entrar: async () => {} });
  }

  test("antes da primeira entrada, avisa do celular e oferece entrar", () => {
    const pagina = comSessao(null);

    expect(pagina).toMatch(/app gov\.br por perto/);
    expect(pagina).toMatch(/Entrar no Compras\.gov\.br/);
  });

  test("esperando a aprovação, pede para aprovar no app e não mostra botão", () => {
    const pagina = comSessao({ estado: "aguardando_aprovacao" });

    expect(pagina).toMatch(/aprove a entrada/i);
    expect(pagina).not.toMatch(/Entrar no Compras\.gov\.br|Tentar de novo/);
  });

  test("com o gov.br pedindo o código, pede o código do app e diz que não guarda", () => {
    const pagina = comSessao({ estado: "aguardando_codigo" });

    expect(pagina).toMatch(/name="codigo"/);
    expect(pagina).toMatch(
      /autoComplete="one-time-code"|autocomplete="one-time-code"/,
    );
    expect(pagina).toMatch(/não\s+guarda/);
  });

  test("pronta, diz que entra de novo sozinho", () => {
    const pagina = comSessao({
      estado: "pronta",
      pronta_em: "2026-12-01T15:00:00.000Z",
    });

    expect(pagina).toMatch(/como a sua empresa/);
    expect(pagina).toMatch(/sozinho, sem o celular/);
    expect(pagina).toMatch(/Conferir a entrada agora/);
  });

  test("parou, mostra o motivo e deixa tentar de novo", () => {
    const pagina = comSessao({
      estado: "parou",
      motivo: "O gov.br mostrou o desafio anti-robô.",
    });

    expect(pagina).toContain("O gov.br mostrou o desafio anti-robô.");
    expect(pagina).toMatch(/Tentar de novo/);
  });

  // Issue #98: a pessoa resolve no navegador do Shoyu, pela tela ao vivo.
  test("com o captcha, mostra a tela ao vivo e não oferece tentar de novo", () => {
    const pagina = comSessao({
      estado: "aguardando_pessoa",
      motivo: "O gov.br mostrou o desafio anti-robô.",
      tela_ao_vivo: "https://www.browserbase.com/devtools/inspector.html?x=1",
    });

    expect(pagina).toContain("O gov.br mostrou o desafio anti-robô.");
    expect(pagina).toMatch(/<iframe[^>]*class="tela-ao-vivo"/);
    expect(pagina).toMatch(/sandbox="allow-same-origin allow-scripts"/);
    expect(pagina).not.toMatch(/Tentar de novo/);
  });

  test("com o código, mostra o campo e a tela ao vivo", () => {
    const pagina = comSessao({
      estado: "aguardando_codigo",
      tela_ao_vivo: "https://www.browserbase.com/devtools/inspector.html?x=1",
    });

    expect(pagina).toMatch(/name="codigo"/);
    expect(pagina).toMatch(/<iframe/);
  });

  test("sem a tela ao vivo, diz que a espera acaba sozinha", () => {
    const pagina = comSessao({
      estado: "aguardando_pessoa",
      motivo: "O gov.br mostrou o desafio anti-robô.",
      tela_ao_vivo: null,
    });

    expect(pagina).not.toMatch(/<iframe/);
    expect(pagina).toMatch(/não está disponível agora/);
  });

  test("com o cofre sem abrir, não oferece entrar", () => {
    const pagina = html({
      credencial: { erro: "O cofre está fora do ar agora." },
      sessao: null,
      entrar: async () => {},
    });

    expect(pagina).not.toMatch(/Entrar no Compras\.gov\.br/);
  });
});

// O histórico do Shoyu na plataforma (issue #97).
describe("O que o Shoyu fez na plataforma", () => {
  const ACAO = {
    id: "8f0c1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b",
    acao: "preencheu_a_senha",
    descricao: "Preencheu a senha e entrou",
    detalhe: null,
    endereco: "https://sso.acesso.gov.br/login",
    tem_tela: true,
    feita_em: "2026-12-01T15:00:00.000Z",
  };

  test("lista cada ação com a tela, que só carrega quando a pessoa abre", () => {
    const pagina = html({ credencial: GUARDADA, acoes: [ACAO] });

    expect(pagina).toContain("Preencheu a senha e entrou");
    expect(pagina).toContain("https://sso.acesso.gov.br/login");
    expect(pagina).toMatch(/<details><summary>Ver a tela<\/summary>/);
    expect(pagina).toContain(
      `src="/api/v1/minha-empresa/acoes-na-plataforma/${ACAO.id}"`,
    );
    expect(pagina).toMatch(/loading="lazy"/);
  });

  test("ação sem foto diz que não tem", () => {
    const pagina = html({
      credencial: GUARDADA,
      acoes: [{ ...ACAO, tem_tela: false }],
    });

    expect(pagina).toMatch(/Sem a foto desta tela/);
    expect(pagina).not.toContain("<img");
  });

  test("parou: mostra o motivo", () => {
    const pagina = html({
      credencial: GUARDADA,
      acoes: [
        {
          ...ACAO,
          acao: "parou",
          descricao: "Parou e chamou você",
          detalhe: "O gov.br mostrou o desafio anti-robô.",
        },
      ],
    });

    expect(pagina).toContain("Parou e chamou você");
    expect(pagina).toContain("O gov.br mostrou o desafio anti-robô.");
  });

  test("sem nenhuma ação, diz que o Shoyu ainda não fez nada", () => {
    expect(html({ credencial: GUARDADA, acoes: [] })).toMatch(
      /ainda não fez nada na plataforma/,
    );
  });

  test("continua visível depois de apagar a credencial", () => {
    expect(html({ credencial: null, acoes: [ACAO] })).toContain(
      "Preencheu a senha e entrou",
    );
  });

  test("sem empresa, não mostra histórico", () => {
    expect(html({ empresa: null, acoes: [ACAO] })).not.toContain(
      "Preencheu a senha",
    );
  });
});

describe("Plano", () => {
  test("enquanto carrega, a seção não aparece", () => {
    expect(html({ assinatura: undefined })).not.toMatch(/>Plano</);
  });

  test("sem assinatura: plano gratuito, o preço do pago e o cartão no Stripe", () => {
    const pagina = html({ assinatura: null });

    expect(pagina).toMatch(/>Plano</);
    expect(pagina).toMatch(/<b>plano gratuito<\/b>/);
    expect(pagina).toMatch(/O plano pago custa <b>R\$ 90 por mês<\/b>/);
    expect(pagina).toMatch(/não vê nem guarda o\s+número do cartão/);
    expect(pagina).toContain("Assinar por R$ 90 por mês");
    expect(pagina).not.toContain("Cartão, faturas e cancelamento");
  });

  test("em dia: plano de R$ 90, até quando, e o portal em vez de assinar", () => {
    const pagina = html({
      assinatura: {
        situacao: "active",
        liberada: true,
        valida_ate: "2027-01-02T12:00:00.000Z",
      },
    });

    expect(pagina).toMatch(/<b>plano de R\$ 90 por mês<\/b>/);
    expect(pagina).toMatch(/<b>em dia<\/b>/);
    expect(pagina).toContain("02/01/2027");
    expect(pagina).toContain("Cartão, faturas e cancelamento");
    expect(pagina).not.toContain("Assinar por");
  });

  test("cobrança recusada: continua no pago, mas pede para conferir o cartão", () => {
    const pagina = html({
      assinatura: { situacao: "past_due", liberada: true, valida_ate: null },
    });

    expect(pagina).toMatch(/plano de R\$ 90 por mês/);
    expect(pagina).toMatch(/confira o cartão/);
    expect(pagina).toContain("Cartão, faturas e cancelamento");
  });

  test("cancelada: volta ao gratuito e oferece assinar de novo", () => {
    const pagina = html({
      assinatura: {
        situacao: "canceled",
        liberada: false,
        valida_ate: "2026-11-01T12:00:00.000Z",
      },
    });

    expect(pagina).toMatch(/<b>plano gratuito<\/b>/);
    expect(pagina).toMatch(/a assinatura está cancelada/);
    expect(pagina).not.toContain("01/11/2026");
    expect(pagina).toContain("Assinar por R$ 90 por mês");
  });
});
