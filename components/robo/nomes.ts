/**
 * Os nomes dos produtos, que é como o robô sabe de qual ela está falando.
 *
 * Logo que a página abre eles ainda não chegaram do Estoque, e com o Dash aberto em mais de
 * uma aba isso pode levar um minuto: a nova espera a outra, que o navegador pôs para dormir.
 * Sem os nomes, "tiro a caneca da promoção?" virava "não sei". Então espera um pouco e, se não
 * vierem, usa os da leitura do Ads, que traz a loja inteira.
 */
import { lerAds } from "./leitura";

/** Quanto esperar pelo Estoque antes de buscar por outro caminho. */
const PACIENCIA = 2500, PASSO = 100;

/** `agora`: os nomes, ou `null` enquanto o Estoque carrega. Não veio de nenhum lado, volta vazio. */
export async function nomesDosProdutos(agora: () => readonly string[] | null, dizer: (o: string) => void = () => {}): Promise<readonly string[]> {
  if (agora() === null) dizer("Carregando os produtos…");
  for (let t = 0; agora() === null && t < PACIENCIA; t += PASSO) await new Promise((r) => setTimeout(r, PASSO));
  const doEstoque = agora();
  if (doEstoque?.length) return doEstoque;
  const loja = await lerAds(), chegou = agora();
  return chegou?.length ? chegou : [...new Set((loja?.estoques ?? []).map((x) => x.produto))];
}
