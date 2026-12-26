// @ts-check
/** O que o programa é e com quem ele fala. O Dash confere a porta e a versão num teste. */

export const ID = "programa-do-dash";
/** É o nome que aparece na tela da OpenAI quando a pessoa autoriza. */
export const NOME = "Programa do Dash";
/** Suba quando mudar o que o Dash manda ou recebe: ele avisa quem está com o programa velho. */
export const VERSAO = 1;
export const PORTA = 47823;
export const DASH = "https://briefing-master.vercel.app";

export const USO_DO_PLANO = "https://chatgpt.com/settings/usage";

export const OPENAI = {
  emissor: "https://auth.openai.com",
  autorizar: "https://auth.openai.com/api/accounts/authorize",
  tokens: "https://auth.openai.com/api/accounts/oauth/token",
  api: "https://api.openai.com/v1",
};
