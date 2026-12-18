/**
 * Quando aplicar uma versão nova do app aberto — decisão pura.
 *
 * O app instalado fica dias aberto em segundo plano no celular: um deploy não
 * chega a quem não recarrega. O SW de push já assume na hora (skipWaiting), mas
 * a INTERFACE é JavaScript carregado na abertura. Recarregar resolve, mas
 * recarregar no meio de uma edição perde o que foi digitado.
 *
 * A regra:
 *  - mesma versão, ou versão desconhecida: nada;
 *  - versão nova e ninguém editando, com o app FORA da tela (trocou de app,
 *    bloqueou o celular, outra aba): recarrega sozinho — a pessoa volta e já
 *    está na versão nova, sem ter visto nada piscar;
 *  - versão nova com o app NA tela: oferece (aviso discreto, "Atualizar" /
 *    "Depois") — recarregar debaixo do dedo de alguém não é seguro;
 *  - editando: nunca recarrega sozinho; o aviso diz que dá pra atualizar
 *    depois de salvar;
 *  - aba escondida com a janela destacada do Ao vivo aberta: conta como na
 *    tela (oferece) — recarregar fecharia a janela. Fechou, volta ao normal.
 *
 * Sessão (Firebase Auth no IndexedDB), dados locais (localStorage) e inscrição
 * de push (Service Worker) sobrevivem a recarregar a página: nada disso é
 * apagado aqui.
 */
export type DecisaoDeAtualizacao = "nada" | "recarregar" | "oferecer" | "oferecer_depois_de_salvar";

export function decidirAtualizacao(p: {
  versaoCarregada: string;
  versaoPublicada: string | null;
  editando: boolean;
  visivel: boolean;
  /** A pessoa clicou "Depois" nesta versão: não insiste com aviso, mas ainda aplica fora da tela. */
  adiadaPelaPessoa: boolean;
  /**
   * A aba está escondida, mas em uso por fora: a janela destacada do Ao vivo
   * (outro monitor) depende dela. Recarregar fecharia a janela.
   */
  emUsoForaDaAba?: boolean;
}): DecisaoDeAtualizacao {
  const { versaoCarregada, versaoPublicada } = p;
  const visivel = p.visivel || p.emUsoForaDaAba === true;
  if (!versaoPublicada || versaoPublicada === "desconhecida" || versaoPublicada === versaoCarregada) return "nada";
  if (versaoCarregada.startsWith("local-")) return "nada"; // desenvolvimento: cada build local tem versão própria
  if (p.editando) return p.adiadaPelaPessoa ? "nada" : "oferecer_depois_de_salvar";
  if (!visivel) return "recarregar";
  return p.adiadaPelaPessoa ? "nada" : "oferecer";
}

/** Intervalo da checagem com o app aberto. Também checa ao voltar pra tela e ao reconectar. */
export const INTERVALO_DE_CHECAGEM_MS = 10 * 60_000;
