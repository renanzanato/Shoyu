import { execSync } from "node:child_process";
import { renderToStaticMarkup } from "react-dom/server";
import database from "infra/database.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import Entrar, { getServerSideProps } from "pages/entrar.js";
import Cadastro, {
  getServerSideProps as propsDoCadastro,
} from "pages/cadastro.js";
import Conta from "components/Conta.js";

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const TELEFONE = "+5500000000501";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [TELEFONE],
  });
}

beforeEach(async () => {
  process.env.WHATSAPP_NUMERO = "5511900000000";
  process.env.WHATSAPP_APP_SECRET = "segredo";
  process.env.GOOGLE_CLIENT_ID = "cliente";
  process.env.GOOGLE_CLIENT_SECRET = "segredo";
  process.env.SHOYU_URL = "https://shoyu.exemplo.com.br";
  await limpar();
});

afterEach(() => {
  for (const variavel of [
    "WHATSAPP_NUMERO",
    "WHATSAPP_APP_SECRET",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "SHOYU_URL",
  ]) {
    delete process.env[variavel];
  }
});

afterAll(limpar);

function contexto(cookies = {}) {
  const cabecalhos = {};

  return {
    cabecalhos,
    req: { cookies },
    res: {
      setHeader(nome, valor) {
        cabecalhos[nome.toLowerCase()] = valor;
      },
    },
    query: {},
  };
}

function html(elemento) {
  return renderToStaticMarkup(elemento).replace(/<!-- -->/g, "");
}

describe("getServerSideProps", () => {
  test("já deixa o login do WhatsApp pronto: o botão abre a conversa num toque", async () => {
    const ctx = contexto();

    const { props } = await getServerSideProps(ctx);

    expect(props.google).toBe(
      "https://shoyu.exemplo.com.br/api/v1/login/google?destino=%2Fapp",
    );
    expect(props.whatsapp.codigo).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ2-9]{6}$/);
    expect(props.whatsapp.link).toMatch(/^https:\/\/wa\.me\//);
    expect(props.erro).toBeNull();
    expect(ctx.cabecalhos["set-cookie"]).toMatch(/^shoyu_login_whatsapp=/);
    // As props vão para o navegador como JSON.
    expect(JSON.parse(JSON.stringify(props))).toEqual(props);
  });

  test.each([
    ["/entrar", getServerSideProps],
    ["/cadastro", propsDoCadastro],
  ])("quem já entrou e abre %s vai direto para o painel", async (_, props) => {
    const conta = await usuario.entrarComTelefone(TELEFONE);
    const { token } = await sessao.criar(conta.id);

    const resultado = await props(contexto({ shoyu_sessao: token }));

    expect(resultado).toEqual({
      redirect: { destination: "/app", permanent: false },
    });
  });

  test("/cadastro começa o mesmo login de /entrar", async () => {
    const { props } = await propsDoCadastro(contexto());

    expect(props.google).toBe(
      "https://shoyu.exemplo.com.br/api/v1/login/google?destino=%2Fapp",
    );
    expect(props.whatsapp.link).toMatch(/^https:\/\/wa\.me\//);
  });

  test("nada configurado: sem botões", async () => {
    delete process.env.WHATSAPP_APP_SECRET;
    delete process.env.GOOGLE_CLIENT_SECRET;

    const { props } = await getServerSideProps(contexto());

    expect(props).toMatchObject({ google: null, whatsapp: null });
  });

  test("voltou do Google sem entrar: mostra o aviso", async () => {
    const ctx = { ...contexto(), query: { erro: "google" } };

    const { props } = await getServerSideProps(ctx);

    expect(props.erro).toMatch(/Google/);
  });
});

describe("página", () => {
  const WHATSAPP = {
    codigo: "BCD234",
    link: "https://wa.me/5511900000000?text=x",
    numero: "+55 11 90000-0000",
    expira_em: "2026-11-18T12:10:00.000Z",
  };

  test("os dois jeitos de entrar, e o código para quem manda de outro aparelho", () => {
    const loginGoogle = "https://shoyu.exemplo.com.br/api/v1/login/google";
    const pagina = html(
      <Entrar google={loginGoogle} whatsapp={WHATSAPP} erro={null} />,
    );

    expect(pagina).toContain(`href="${loginGoogle}"`);
    expect(pagina).toContain("Continuar com Google");
    expect(pagina).toContain(`href="${WHATSAPP.link}"`);
    expect(pagina).toContain("Continuar com WhatsApp");
    expect(pagina).toContain("BCD234");
    expect(pagina).toContain("+55 11 90000-0000");
    // Nada para digitar: nem senha, nem telefone.
    expect(pagina).not.toContain("<input");
  });

  test("só o que estiver configurado aparece", () => {
    const pagina = html(
      <Entrar google={null} whatsapp={WHATSAPP} erro={null} />,
    );

    expect(pagina).not.toContain("Continuar com Google");
    expect(pagina).toContain("Continuar com WhatsApp");
  });

  test.each([
    ["/entrar", Entrar, 'href="/cadastro"'],
    ["/cadastro", Cadastro, 'href="/entrar"'],
  ])(
    "%s: visual do Shoyu, sem aceite de LGPD que não fica guardado e sem links vazios",
    (_, Pagina, outraPagina) => {
      const pagina = html(
        <Pagina
          google="https://shoyu.exemplo.com.br/api/v1/login/google?destino=%2Fapp"
          whatsapp={WHATSAPP}
          erro={null}
        />,
      );

      expect(pagina).toContain('class="page"');
      expect(pagina).toContain("/assets/gato-papel.png");
      expect(pagina).toContain("Continuar com Google");
      expect(pagina).toContain("Continuar com WhatsApp");
      expect(pagina).toContain(outraPagina);
      expect(pagina).not.toContain('type="checkbox"');
      expect(pagina).not.toContain('href="#"');
      expect(pagina).not.toContain("aria-disabled");
      expect(pagina).not.toContain("/prototipo");
      expect(pagina).not.toMatch(/\ba Shoyu\b/i);
    },
  );

  test("o aviso de erro", () => {
    const pagina = html(
      <Entrar
        google="https://shoyu.exemplo.com.br/api/v1/login/google"
        whatsapp={null}
        erro="Não deu para entrar com o Google."
      />,
    );

    expect(pagina).toContain("Não deu para entrar com o Google.");
  });
});

describe("Conta, no topo das páginas", () => {
  test("ninguém entrou: link para entrar", () => {
    expect(html(<Conta usuario={null} />)).toContain('href="/entrar"');
  });

  test("entrou pelo Google: o nome e o botão de sair", () => {
    const topo = html(
      <Conta
        usuario={{ nome: "Maria Souza", email: "m@x.com", telefone: null }}
      />,
    );

    expect(topo).toContain("Maria Souza");
    expect(topo).toContain("Sair");
    expect(topo).not.toContain('href="/entrar"');
  });

  test("quem entrou tem o link para os documentos da empresa", () => {
    const topo = html(
      <Conta usuario={{ nome: "Maria Souza", email: null, telefone: null }} />,
    );

    expect(topo).toContain('href="/documentos"');
    expect(html(<Conta usuario={null} />)).not.toContain('href="/documentos"');
  });

  test("entrou pelo WhatsApp: o telefone formatado", () => {
    const topo = html(
      <Conta
        usuario={{ nome: null, email: null, telefone: "+5511988887777" }}
      />,
    );

    expect(topo).toContain("(11) 98888-7777");
  });

  test("ainda conferindo a sessão: nada, para não piscar o link", () => {
    expect(html(<Conta usuario={undefined} />)).toBe("");
  });
});
