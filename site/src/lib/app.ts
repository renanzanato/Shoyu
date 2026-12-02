// Endereços do aplicativo do Shoyu (Next, na raiz do repositório), publicado
// em outro domínio (docs/adr/0004). Em desenvolvimento, o `npm run dev` da
// raiz, na 3000.
// Em produção, defina PUBLIC_SHOYU_APP_URL no build.
export const APP_URL = (import.meta.env.PUBLIC_SHOYU_APP_URL ?? 'http://localhost:3000').replace(
	/\/$/,
	'',
);

export const ENTRAR = `${APP_URL}/entrar`;
export const CADASTRO = `${APP_URL}/cadastro`;
// A Prévia da Home: POST com { cnpj }, até 5 por IP por dia.
export const API_DA_PREVIA = `${APP_URL}/api/v1/previa`;

// Quantas Oportunidades a Prévia mostra (TAMANHO_DA_PREVIA no Shoyu).
export const TAMANHO_DA_PREVIA = 3;
