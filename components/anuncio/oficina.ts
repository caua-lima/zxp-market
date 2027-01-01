"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { marcarEdicao } from "@/lib/edicao-em-andamento";
import { criarFila, type Fila } from "@/lib/domain/anuncio/fila";
import type { NumeroDaImagem } from "@/lib/domain/anuncio/imagens";
import { estaVazio, resumir, trabalhando, type Rascunho, type ResumoDoRascunho } from "@/lib/domain/anuncio/rascunho";
import { criarSalvador, NaoAdianta, type Salvador } from "@/lib/domain/anuncio/salvador";
import { temBloqueio } from "@/lib/domain/anuncio/achado";
import { assinaturaDosDados, confirmarTudo } from "@/lib/domain/anuncio/de-uma-vez";
import { buscaDeParecidos, juntarParecidos } from "@/lib/domain/anuncio/juntar-parecidos";
import { conferirRoteiro, IMAGENS, QUANTAS_IMAGENS, type RoteiroDaImagem } from "@/lib/domain/anuncio/imagens";
import { itensDeMedida, type PedidoDeMudanca } from "@/lib/domain/anuncio/juntar";
import { distribuir, MAX_POR_VEZ, naOrdemDeChegada, ordemPeloNome } from "@/lib/domain/anuncio/ordem-das-imagens";
import { jaPesquisou } from "@/lib/domain/anuncio/pesquisa-da-ficha";
import { emTurnos } from "@/lib/em-turnos";
import { api, FalhaDaApi, type PodeNaTela, type Refazer } from "./api";
import { abrirZips, folhasNumeradas, fotoEmTexto, lembrarFoto, prepararFoto } from "./fotos";
import { peloPlano } from "./plano";
import { programa } from "./programa";

/**
 * A oficina de um anúncio aberto: o que está na tela, o que falta salvar e o que
 * a IA está fazendo.
 *
 * Fica fora dos componentes: voltar pra lista ou trocar de passo não derruba
 * uma imagem que está saindo, e reabrir o anúncio acha tudo no lugar.
 */

export type Falha = {
  texto: string; codigo: string;
  /** A versão mais nova da imagem quando falhou. Chegou outra depois, a falha é velha. */
  ultima?: string;
};
/** "ler_fotos", "pesquisar", "escrever", "titulos", "imagens:3" (o roteiro da imagem 3). */
export type TarefaDeTexto = string;
export const chaveDaTarefa = (r?: Refazer): TarefaDeTexto => (r ? `${r.parte}${r.imagem ? `:${r.imagem}` : ""}` : "escrever");

/** Em que ponto está o "Fazer o anúncio". */
export const ETAPAS = ["fotos", "parecidos", "pesquisa", "textos"] as const;
export type Etapa = (typeof ETAPAS)[number];

export type Andamento = {
  desde: Record<string, number>; falhas: Record<string, Falha>; etapa?: Etapa;
  /** O que se notou em cada imagem que chegou, pelo id dela. */
  notas: Record<string, string>;
  /** Versões repetidas que ficaram de fora na última vez. */
  repetidas?: number;
};
export type Oficina = {
  id: string;
  salvador: Salvador;
  textos: Fila<TarefaDeTexto>;
  imagens: Fila<NumeroDaImagem>;
  andamento: { ler: () => Andamento; assinar: (f: () => void) => () => void };
  lerFotos: () => void;
  /** Da foto ao anúncio escrito, sem ninguém clicar no meio. Continua de onde parou; `deNovo` olha as fotos outra vez. */
  fazerTudo: (deNovo?: boolean) => void;
  /** Só a busca no Mercado Livre: é o que dá pra fazer sozinho sem IA ligada. */
  procurarParecidos: () => void;
  /** "Está tudo certo". Se a pessoa mudou um dado, o texto é refeito com ele, se há IA pra isso. */
  confirmar: (automatico: boolean) => void;
  /** As imagens do ChatGPT, todas de uma vez e em qualquer ordem. Com `lugar`, é uma só e entra ali. */
  trazerImagens: (arquivos: readonly File[], lugar?: NumeroDaImagem) => void;
  trocarLugar: (de: NumeroDaImagem, para: NumeroDaImagem) => void;
  /** Diz quais fotos do anúncio no ar ficam e quais refazer. */
  avaliarFotos: () => void;
  /** Procura na internet o que ficou em branco na ficha. */
  pesquisar: () => void;
  escrever: (refazer?: Refazer) => void;
  gerar: (n: NumeroDaImagem, ajuste?: string) => void;
  /** Busca de novo no servidor. */
  atualizar: () => Promise<void>;
};

const abertas = new Map<string, Oficina>();

/** Sem crédito, sem chave ou no limite: as próximas falhariam do mesmo jeito. */
const PARA_TUDO = new Set(["sem_chave", "chave", "credito", "limite", "verificacao", "limite_do_mes"]);
const falhaDe = (e: unknown): Falha => (e instanceof FalhaDaApi ? { texto: e.message, codigo: e.codigo } : { texto: e instanceof Error && e.message ? e.message : "Algo deu errado. Tente de novo.", codigo: "erro" });

function criarOficina(inicial: Rascunho, pode: PodeNaTela): Oficina {
  const id = inicial.id;
  const salvador = criarSalvador({
    inicial, pode,
    enviar: (m) => api.salvar(id, m).catch((e: unknown) => { throw e instanceof FalhaDaApi && [400, 403, 404, 409].includes(e.status) ? new NaoAdianta(e.message) : e; }),
  });
  const textos = criarFila<TarefaDeTexto>(2), imagens = criarFila<NumeroDaImagem>(4);
  let estado: Andamento = { desde: {}, falhas: {}, notas: {} };
  const avisos = new Set<() => void>();
  const mudarEstado = (n: Partial<Andamento>) => { estado = { ...estado, ...n }; for (const a of [...avisos]) a(); };
  const comecou = (chave: string) => { const falhas = { ...estado.falhas }; delete falhas[chave]; mudarEstado({ desde: { ...estado.desde, [chave]: Date.now() }, falhas }); };
  const naoDeu = (chave: string, e: unknown, n?: NumeroDaImagem) => {
    if (e instanceof FalhaDaApi && e.corpo.anuncio) salvador.receber(e.corpo.anuncio as Rascunho);
    const falha: Falha = { ...falhaDe(e), ...(n ? { ultima: salvador.ler().anuncio.imagens[n].versoes[0]?.id ?? "" } : {}) };
    if (PARA_TUDO.has(falha.codigo)) imagens.limpar();
    mudarEstado({ falhas: { ...estado.falhas, [chave]: falha } });
  };
  const guardar = async (): Promise<void> => { if (!(await salvador.salvar())) throw new Error(salvador.ler().erro || "Não consegui salvar antes de chamar a IA. Confira a internet."); };

  /**
   * Quem escreve: o plano do ChatGPT, se o programa está ligado neste computador, ou a
   * chave. Decide na hora de começar. Se o plano falhar, não passa pra chave sozinho:
   * a pessoa escolheu não pagar.
   */
  const texto = (chave: TarefaDeTexto, plano: (ler: () => Rascunho) => Promise<PedidoDeMudanca>, daChave: () => Promise<Rascunho>) => textos.pedir(chave, async () => {
    comecou(chave);
    try { await rodar(plano, daChave); } catch (e) { naoDeu(chave, e); }
  });
  const ler = () => salvador.ler().anuncio;
  async function rodar(plano: (ler: () => Rascunho) => Promise<PedidoDeMudanca>, daChave: () => Promise<Rascunho>): Promise<void> {
    await guardar();
    if (!programa.ligado()) return salvador.receber(await daChave());
    salvador.mudar(await plano(ler));
    void salvador.salvar();
  }
  async function parecidos(): Promise<void> {
    const r = ler(), { nome, gtin, chave } = buscaDeParecidos(r);
    if (!r.categoria || nome.length < 3 || r.categoria.procurada === chave) return;
    const lida = await api.categoria(r.categoria.id), fontes = await api.parecidos({ nome, dominio: lida.dominio ?? "", gtin }), agora = ler();
    if (agora.categoria?.id === lida.id) salvador.mudar(juntarParecidos(agora, lida.ficha, fontes));
  }

  async function tudo(deNovo: boolean): Promise<void> {
    comecou("tudo");
    try {
      if (deNovo || !ler().produto.descricaoVisual) { mudarEstado({ etapa: "fotos" }); await rodar(peloPlano.lerFotos, () => api.ia(id, "ler_fotos")); }
      // Parecidos e pesquisa ajudam, e não impedem: sem eles sobra mais campo pra pessoa preencher.
      mudarEstado({ etapa: "parecidos" });
      await parecidos().catch(() => {});
      if (ler().categoria && !jaPesquisou(ler())) { mudarEstado({ etapa: "pesquisa" }); await rodar(peloPlano.pesquisarFicha, () => api.ia(id, "pesquisar")).catch((e) => { if (e instanceof FalhaDaApi && PARA_TUDO.has(e.codigo)) throw e; }); }
      mudarEstado({ etapa: "textos" });
      await rodar((l) => peloPlano.escrever(l, undefined, true), () => api.ia(id, "escrever", undefined, true));
    } catch (e) { naoDeu("tudo", e); }
    mudarEstado({ etapa: undefined });
  }

  async function trazer(arquivos: readonly File[], lugar?: NumeroDaImagem): Promise<void> {
    comecou("trazer");
    try {
      const soltas = await abrirZips(arquivos);
      if (!soltas.length) throw new Error("Não achei imagem nesse arquivo. Baixe de novo no ChatGPT.");
      const emOrdem = naOrdemDeChegada(soltas).slice(0, MAX_POR_VEZ), prontas = await emTurnos(emOrdem, 2, (a) => prepararFoto(a, "arte"));
      const r = ler(), roteiros = Object.fromEntries(IMAGENS.map((i) => [i.n, r.imagens[i.n].roteiro])) as Record<NumeroDaImagem, RoteiroDaImagem>;
      // A que ficou fora do pedido (sem medida confirmada, a 5) não conta: senão a 6 cairia no lugar dela.
      const livres = IMAGENS.map((i) => i.n).filter((n) => !r.imagens[n].escolhida && !temBloqueio(conferirRoteiro(n, roteiros[n])));
      let resposta: unknown;
      // Sem o programa, ou se ele falhar, vale a ordem em que elas chegaram.
      if (!lugar && programa.ligado() && r.fotoPrincipal) resposta = await (async () => peloPlano.ordenar([await fotoEmTexto(r.fotoPrincipal), ...(await folhasNumeradas(prontas))], { nome: r.produto.nome, quantas: prontas.length, roteiros }))().catch(() => undefined);
      resposta ??= ordemPeloNome(emOrdem);
      const { lugares, repetidas, sobraram } = lugar ? { lugares: [{ i: 0, n: lugar, problema: "" }], repetidas: 0, sobraram: 0 } : distribuir(prontas.length, { resposta, roteiros, livres }), notas: Record<string, string> = {};
      let caiu: unknown = null;
      await emTurnos(lugares.map((l) => ({ ...l, arquivo: prontas[l.i] })), 2, async (l) => {
        try { const salva = await api.mandarImagem(id, l.n, l.arquivo); lembrarFoto(salva.id, l.arquivo); if (l.problema) notas[salva.id] = l.problema; } catch (e) { caiu = e; }
      });
      mudarEstado({ notas: { ...estado.notas, ...notas }, repetidas });
      salvador.receber(await api.abrir(id));
      if (caiu) throw caiu;
      const fora = sobraram + Math.max(0, soltas.length - MAX_POR_VEZ);
      if (fora) throw new Error(`O anúncio leva ${QUANTAS_IMAGENS} imagens: ${fora === 1 ? "1 ficou" : `${fora} ficaram`} de fora. Veja se entrou a versão certa de cada uma.`);
    } catch (e) { naoDeu("trazer", e); }
  }

  /** A imagem muda de lugar subindo de novo: cada posição guarda as suas. */
  async function trocar(de: NumeroDaImagem, para: NumeroDaImagem): Promise<void> {
    comecou("trazer");
    try {
      const { imagens: slots } = ler(), a = slots[de].escolhida, b = slots[para].escolhida;
      const mudarDe = async (imagem: string, n: NumeroDaImagem) => {
        const arquivo = await api.baixarImagem(imagem), nova = await api.mandarImagem(id, n, arquivo);
        lembrarFoto(nova.id, arquivo);
      };
      if (a) await mudarDe(a, para);
      if (b) await mudarDe(b, de);
      for (const velha of [a, b]) if (velha) await api.tirarImagem(id, velha);
      salvador.receber(await api.abrir(id));
    } catch (e) { naoDeu("trazer", e); }
  }
  return {
    id, salvador, textos, imagens,
    andamento: { ler: () => estado, assinar: (f) => { avisos.add(f); return () => void avisos.delete(f); } },
    lerFotos: () => texto("ler_fotos", peloPlano.lerFotos, () => api.ia(id, "ler_fotos")),
    fazerTudo: (deNovo = false) => textos.pedir("tudo", () => tudo(deNovo)),
    procurarParecidos: () => textos.pedir("parecidos", () => parecidos().catch(() => {})),
    confirmar: (automatico) => {
      const antes = ler(), m = confirmarTudo(antes), depois = { ...antes, ...m };
      salvador.mudar({ ...m, roteiros: { 5: { ...antes.imagens[5].roteiro, itens: itensDeMedida(depois.dados) } } });
      // Sem IA ligada não há quem refaça: o número que não bate aparece na revisão, com o trecho.
      // Sem a marca, o texto é de antes deste jeito ou foi mexido à mão: não se passa por cima.
      if (automatico && antes.escritoCom && assinaturaDosDados(depois) !== antes.escritoCom) texto("escrever", (l) => peloPlano.escrever(l), () => api.ia(id, "escrever"));
    },
    trazerImagens: (arquivos, lugar) => { if (arquivos.length) textos.pedir("trazer", () => trazer(lugar ? arquivos.slice(0, 1) : arquivos, lugar)); },
    trocarLugar: (de, para) => { if (de !== para) textos.pedir("trazer", () => trocar(de, para)); },
    avaliarFotos: () => texto("avaliar_fotos", peloPlano.avaliarFotos, () => api.ia(id, "avaliar_fotos")),
    pesquisar: () => texto("pesquisar", peloPlano.pesquisarFicha, () => api.ia(id, "pesquisar")),
    escrever: (refazer) => texto(chaveDaTarefa(refazer), (ler) => peloPlano.escrever(ler, refazer), () => api.ia(id, "escrever", refazer)),
    gerar: (n, ajuste) => imagens.pedir(n, async () => {
      comecou(`imagem:${n}`);
      try { await guardar(); salvador.receber(await api.gerarImagem(id, n, ajuste)); } catch (e) { naoDeu(`imagem:${n}`, e, n); }
    }),
    atualizar: async () => { salvador.receber(await api.abrir(id)); },
  };
}

// ── a lista anda junto com o que está aberto ────────────────────────────

/** O resumo pra lista, com o que a IA está fazendo agora. */
export type ResumoVivo = ResumoDoRascunho & { fazendo?: string };

let vivos: ReadonlyMap<string, ResumoVivo> = new Map();
const deOlho = new Set<() => void>();

function fazendo(o: Oficina): string {
  const imagens = o.imagens.ler().rodando.length + o.imagens.ler().esperando.length, textos = o.textos.ler().rodando;
  if (imagens) return imagens === 1 ? "gerando 1 imagem" : `gerando ${imagens} imagens`;
  if (textos.includes("tudo")) return "fazendo o anúncio";
  if (textos.includes("trazer")) return "arrumando as imagens";
  return textos.includes("ler_fotos") || textos.includes("avaliar_fotos") ? "lendo as fotos" : textos.some((t) => t !== "pesquisar") ? "escrevendo" : textos.length ? "pesquisando os dados" : "";
}
function publicarResumo(id: string, novo: ResumoVivo | null) {
  if (JSON.stringify(vivos.get(id) ?? null) === JSON.stringify(novo)) return;
  const m = new Map(vivos);
  if (novo) m.set(id, novo); else m.delete(id);
  vivos = m;
  // Fora do desenho da tela: a oficina também muda enquanto outro componente está sendo montado.
  queueMicrotask(() => { for (const f of [...deOlho]) f(); });
}
const assinarVivos = (f: () => void) => { deOlho.add(f); return () => void deOlho.delete(f); };
const lerVivos = () => vivos;

/** Os anúncios que passaram pela tela, como estão agora: a lista não precisa ler o banco pra ficar em dia. */
export const useResumosVivos = () => useSyncExternalStore(assinarVivos, lerVivos, lerVivos);

/** Quem abriu um anúncio novo, não escreveu nada e saiu não deixa um vazio pra trás. */
export function descartarVazios(menos: string | null): void {
  for (const [id, o] of [...abertas]) {
    if (id === menos || !parado(o) || !estaVazio(o.salvador.ler().anuncio)) continue;
    fecharOficina(id);
    void api.apagar(id).catch(() => {});
  }
}

/** Reaproveita a oficina que já estava aberta: ela pode ter trabalho em andamento. */
export function abrirOficina(anuncio: Rascunho, pode: PodeNaTela): Oficina {
  const existente = abertas.get(anuncio.id);
  if (existente && existente.salvador.ler().situacao !== "parado") { existente.salvador.receber(anuncio); return existente; }
  const nova = criarOficina(anuncio, pode);
  abertas.set(anuncio.id, nova);
  const contar = () => { if (abertas.get(anuncio.id) === nova) publicarResumo(anuncio.id, { ...resumir(nova.salvador.ler().anuncio), fazendo: fazendo(nova) }); };
  nova.salvador.assinar(contar); nova.textos.assinar(contar); nova.imagens.assinar(contar);
  contar();
  return nova;
}

export function fecharOficina(id: string): void { abertas.delete(id); publicarResumo(id, null); }

const parado = (o: Oficina) => !o.salvador.temPendencia() && !o.textos.ler().rodando.length && !o.imagens.ler().rodando.length;

/** Liga a oficina na tela: redesenha quando muda e cuida de não perder nada ao sair. */
export function useOficina(o: Oficina) {
  const salvo = useSyncExternalStore(o.salvador.assinar, o.salvador.ler, o.salvador.ler);
  const textos = useSyncExternalStore(o.textos.assinar, o.textos.ler, o.textos.ler);
  const imagens = useSyncExternalStore(o.imagens.assinar, o.imagens.ler, o.imagens.ler);
  const andamento = useSyncExternalStore(o.andamento.assinar, o.andamento.ler, o.andamento.ler);

  // A atualização automática do app não recarrega a página no meio de um trabalho.
  const ocupada = !parado(o);
  useEffect(() => { const chave = `anuncio:${o.id}`; marcarEdicao(chave, ocupada); return () => marcarEdicao(chave, false); }, [o.id, ocupada]);

  useEffect(() => {
    const guardar = () => { if (o.salvador.temPendencia()) void o.salvador.salvar(); };
    const aoEsconder = () => { if (document.visibilityState === "hidden") guardar(); };
    const aoFechar = (e: BeforeUnloadEvent) => { if (o.salvador.temPendencia()) { guardar(); e.preventDefault(); } };
    document.addEventListener("visibilitychange", aoEsconder);
    window.addEventListener("beforeunload", aoFechar);
    return () => { document.removeEventListener("visibilitychange", aoEsconder); window.removeEventListener("beforeunload", aoFechar); guardar(); };
  }, [o]);

  // Imagem saindo em outra tela (outra pessoa, ou esta página recarregada): pergunta de tempos em tempos.
  const deFora = useCallback(() => IMAGENS.some((i) => trabalhando(o.salvador.ler().anuncio.imagens[i.n].trabalho, Date.now()) && !o.imagens.ler().rodando.includes(i.n)), [o]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible" && deFora()) void o.atualizar().catch(() => {}); }, 12_000);
    return () => clearInterval(t);
  }, [o, deFora]);

  return { anuncio: salvo.anuncio, salvo, textos, imagens, andamento };
}
