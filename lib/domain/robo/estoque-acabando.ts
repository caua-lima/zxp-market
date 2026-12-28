/**
 * O ESTOQUE ESTÁ ACABANDO: sai da promoção e fica no preço cheio (regra do dono, 28/12/2026).
 *
 * Vender barato o que acaba antes de chegar mais só antecipa a falta. No preço cheio, se
 * vender, a margem é alta; se não vender, o estoque dura até a reposição.
 *
 * "Acabando" é a mesma régua que manda pausar o Ads (acabandoSemReposicao), para o robô não
 * dizer uma coisa na campanha e outra na promoção. Puro.
 */
import { ROTULO_CANAL } from "../grupo-produto";
import { campanhasCitadas, type Entendimento } from "./entender";
import type { FichaDoRobo } from "./ficha";
import type { EstoqueNoCanal } from "./montar-ads";
import { acabandoSemReposicao, diaCurto, duracao, falaDaPromocao, falaDoCheio, REGRAS_ADS, type RegrasAds } from "./regras-ads";
import type { LeituraPronta, Resposta } from "./responder";

export const regraDoCheio = (r: RegrasAds = REGRAS_ADS) => `Estoque para menos de ${r.estoqueParaPausar} dias e nada chegando antes: sai da promoção e fica no preço cheio. Se você sabe de uma compra que chega a tempo, não mexa.`;
const nomeDe = (e: EstoqueNoCanal) => `${e.produto} - ${ROTULO_CANAL[e.canal]}`;

export const acabando = (e: EstoqueNoCanal, hoje: string, r: RegrasAds = REGRAS_ADS) => (e.estoque ? acabandoSemReposicao(e.estoque, e.canal, hoje, r) : null);
/** Para sair da promoção: acaba antes de chegar mais, está mais barato que o cheio, e não é queima do dono. */
const paraTirar = (e: EstoqueNoCanal) => Boolean(e.promocao) && !e.queima;

function fichaDe(e: EstoqueNoCanal, porque: string, l: LeituraPronta): FichaDoRobo {
  const campanhas = l.campanhas.filter((c) => c.canal === e.canal && c.status === "ativa" && c.produtos.includes(e.produto) && l.analise.decisoes.find((d) => d.id === c.id)?.acao === "pausar");
  const avisos = [
    campanhas.length ? `No Ads, pause ${campanhas.length === 1 ? `a campanha ${campanhas[0].nome}` : `as campanhas ${campanhas.map((c) => c.nome).join(" e ")}`}.` : "",
    e.canal === "full" && !e.estoque!.chegando && e.estoque!.emCasa ? `Tem ${e.estoque!.emCasa} un em casa para mandar ao Full. Avise o Cauã.` : "",
  ].filter(Boolean);
  const base = { id: `${e.produto}|${e.canal}`, nome: nomeDe(e), avisos, regra: regraDoCheio(l.regras) };
  if (e.queima) return { ...base, grupo: "deixar", titulo: "Deixe a promoção como está", porque, regra: `Este produto está em ${e.queima}, por decisão do Cauã.` };
  if (e.promocao) return { ...base, grupo: "mexer", titulo: "Tire da promoção e deixe no preço cheio", porque: `${porque} ${falaDaPromocao(e.promocao)} ${falaDoCheio(e.estoque!)}` };
  if (e.promocao === null) return { ...base, grupo: campanhas.length ? "mexer" : "deixar", titulo: "Deixe no preço cheio", porque: `${porque} Ele não está em promoção: não ponha em nenhuma até chegar mais.` };
  return { ...base, grupo: "conferir", titulo: "Veja se ele está em promoção", porque: `${porque} Não consegui ler o preço dele agora. Se estiver em promoção, tire e deixe no preço cheio.` };
}

/** Acabou de vez no canal: o anúncio saiu do ar, então não está nas promoções nem na campanha. */
export const jaAcabou = (e: EstoqueNoCanal) => e.estoque != null && e.estoque.unidades <= 0;
/**
 * Os anúncios que a pergunta cita pelo nome do produto. `produtos` são os nomes de todo o
 * Estoque: com eles, o que não tem anúncio no ar não vira outro que só tem uma palavra igual.
 */
function citadosEm(produto: string, estoques: readonly EstoqueNoCanal[], produtos: readonly string[]): EstoqueNoCanal[] {
  const dele = new Set(campanhasCitadas(produto, { produtos, campanhas: estoques.map((x) => ({ id: nomeDe(x), nome: nomeDe(x), produtos: [x.produto], canal: x.canal })) }));
  return estoques.filter((x) => dele.has(nomeDe(x)));
}
/** Os que já acabaram do produto que a pergunta cita. Sem `canal`, nos dois. */
export const acabaramDe = (produto: string, estoques: readonly EstoqueNoCanal[] | undefined, canal: EstoqueNoCanal["canal"] | null = null, produtos: readonly string[] = []): EstoqueNoCanal[] =>
  citadosEm(produto, estoques ?? [], produtos).filter((x) => jaAcabou(x) && (!canal || x.canal === canal));

/** "Dá para 30 dias (60 un)", para quem perguntou de um que não está acabando. `jaDisse`: o título já falou que não tem nada a caminho. */
export function comoEsta(e: EstoqueNoCanal, jaDisse = false): string {
  const x = e.estoque;
  if (!x) return `${nomeDe(e)}: não consegui ler o estoque agora.`;
  if (jaAcabou(e)) return `${nomeDe(e)}: já acabou${x.chegando ? `, e chegam ${x.chegando.unidades} un em ${diaCurto(x.chegando.dia)}` : `${jaDisse ? "" : ", e não vi nada a caminho"}${x.emCasa && e.canal === "full" ? `. Tem ${x.emCasa} un em casa para mandar ao Full` : ""}`}.`;
  return `${nomeDe(e)}: ${x.dias == null ? `tem ${x.unidades} un e não vendeu nos últimos 30 dias` : `dá para ${duracao(x.dias)} (${x.unidades} un)`}${x.chegando ? `, e chegam ${x.chegando.unidades} un em ${diaCurto(x.chegando.dia)}` : ""}.`;
}

/** "Já acabou no Full." Com mais de um produto na pergunta, cada um diz o seu. */
function tituloDoProduto(delas: readonly EstoqueNoCanal[]): string {
  const fora = delas.filter(jaAcabou);
  if (!fora.length) return "Não está acabando.";
  if (new Set(delas.map((x) => x.produto)).size > 1) return "Veja cada um:";
  return `Já acabou${fora.length === delas.length ? "" : fora[0].canal === "full" ? " no Full" : " nas agências"}.`;
}
/** "A, B e C", com no máximo seis nomes. */
function nomesDe(xs: readonly EstoqueNoCanal[]): string {
  const n = xs.slice(0, 6).map(nomeDe), resto = xs.length - n.length;
  return resto ? `${n.join(", ")} e mais ${resto}` : n.length < 2 ? n.join("") : `${n.slice(0, -1).join(", ")} e ${n.at(-1)}`;
}
/** Os que já acabaram, embaixo da lista: primeiro os que têm dia para voltar. Os que não têm nada a caminho ficam numa linha só. */
function falaDosQueAcabaram(fora: readonly EstoqueNoCanal[]): string {
  if (!fora.length) return "";
  const vem = fora.filter((x) => x.estoque!.chegando).sort((a, b) => a.estoque!.chegando!.dia.localeCompare(b.estoque!.chegando!.dia)), nada = fora.filter((x) => !x.estoque!.chegando), emCasa = nada.filter((x) => x.canal === "full" && x.estoque!.emCasa), sem = nada.filter((x) => !emCasa.includes(x));
  const linhas = [
    ...vem.map((x) => `${nomeDe(x)}: chegam ${x.estoque!.chegando!.unidades} un em ${diaCurto(x.estoque!.chegando!.dia)}.`),
    ...emCasa.map((x) => `${nomeDe(x)}: tem ${x.estoque!.emCasa} un em casa para mandar ao Full.`),
    ...(sem.length ? [`Sem nada a caminho: ${nomesDe(sem)}.`] : []),
  ];
  return `\n\n${fora.length === 1 ? "Já acabou" : "Já acabaram"}:\n\n${linhas.map((l) => `• ${l}`).join("\n")}`;
}

const contar = (q: number, um: string, varios: string) => `${q} ${q === 1 ? um : varios}`;

/** "Quais estão acabando?", "quais eu tiro da promoção?" e "o garfo está acabando, o que eu faço?". */
export function responderAcabando(e: Extract<Entendimento, { assunto: "acabando" }>, l: LeituraPronta, produtos: readonly string[] = []): Resposta & { fichas?: FichaDoRobo[] } {
  const todos = l.estoques ?? [], delas = e.produto ? citadosEm(e.produto, todos, produtos) : todos;
  if (!todos.length || delas.every((x) => !x.estoque)) return { texto: e.produto && todos.length && !delas.length ? "Não achei anúncio no ar desse produto." : "Não consegui ler o estoque agora. Tente de novo em um minuto." };

  const urgencia = (x: EstoqueNoCanal) => (paraTirar(x) ? 0 : 1000) + (x.estoque?.dias ?? 0);
  const acabam = delas.flatMap((x) => { const porque = acabando(x, l.hoje, l.regras); return porque ? [{ x, porque }] : []; }).sort((a, b) => urgencia(a.x) - urgencia(b.x));
  const tirar = acabam.filter((a) => paraTirar(a.x)), semLer = delas.filter((x) => !x.estoque);
  const nota = semLer.length ? ` Não consegui ler o estoque de ${semLer.length <= 3 ? semLer.map(nomeDe).join(", ") : `${semLer.length} produtos`} agora.` : "";
  const fichas = (e.tirar ? tirar : acabam).map((a) => fichaDe(a.x, a.porque, l));

  if (e.produto && e.chega) {
    const dias = [...new Set(delas.flatMap((x) => (x.estoque?.chegando ? [x.estoque.chegando.dia] : [])))].sort();
    const texto = `${dias.length ? `Chega em ${dias.map(diaCurto).join(" e em ")}.` : "Não vi envio a caminho."}\n\n${delas.map((x) => `• ${comoEsta(x, !dias.length)}`).join("\n")}\n\nEu só vejo os envios para o Full. Compra do fornecedor, pergunte para o Cauã.`;
    return { texto, ...(fichas.length ? { fichas } : {}), ...(dias.length ? {} : { perguntarAoDono: true }) };
  }
  if (e.produto) {
    if (!acabam.length) return { texto: `${tituloDoProduto(delas)}\n\n${delas.map((x) => `• ${comoEsta(x)}`).join("\n")}` };
    return { texto: `${tirar.length ? "Tire da promoção e deixe no preço cheio." : "Deixe no preço cheio."}${nota}${falaDosQueAcabaram(delas.filter(jaAcabou))}`, fichas };
  }
  if (e.tirar) return tirar.length
    ? { texto: `${contar(tirar.length, "produto", "produtos")} para tirar da promoção: o estoque acaba antes de chegar mais.${nota}`, fichas }
    : { texto: `Nenhum produto para tirar da promoção agora. Só se tira quando o estoque acaba antes de chegar mais.${nota}`, seguintes: ["Quais promoções valem a pena?"] };
  const acabaram = falaDosQueAcabaram(todos.filter(jaAcabou));
  if (!acabam.length) return { texto: `Nenhum produto acaba antes de a reposição chegar.${nota}${acabaram}` };
  return { texto: `${contar(acabam.length, "produto acaba", "produtos acabam")} antes de chegar mais. ${tirar.length ? `${tirar.length === acabam.length ? (tirar.length === 1 ? "Ele está" : "Todos estão") : `${tirar.length} ${tirar.length === 1 ? "está" : "estão"}`} em promoção: tire e deixe no preço cheio.` : acabam.length === 1 ? "Ele não está em promoção." : "Nenhum deles está em promoção."}${nota}${acabaram}`, fichas };
}
