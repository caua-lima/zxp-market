import { aplicarMudancas, type Rascunho } from "./rascunho";
import type { PedidoDeMudanca } from "./juntar";

/**
 * Salvar sozinho enquanto a pessoa digita, sem perder nada.
 *
 * O que ela mudou aparece na hora e vai pro servidor um instante depois, só os
 * pedaços que mudaram. O anúncio também muda por fora (a IA terminou, outra
 * pessoa mexeu): o que chega do servidor entra por baixo do que ainda não foi
 * salvo, e resposta atrasada não volta a tela no tempo.
 *
 * Sem internet, segura tudo e tenta de novo. Fora do React de propósito: assim
 * dá pra testar cada caso.
 */

/** Soma dois pedidos de mudança: o mais novo vale, e os que são por imagem ou por campo se juntam. */
export function somarMudancas(antes: PedidoDeMudanca, novas: PedidoDeMudanca): PedidoDeMudanca {
  const saida: PedidoDeMudanca = { ...antes, ...novas };
  for (const k of ["campos", "roteiros", "escolhidas"]) if (antes[k] && novas[k]) saida[k] = { ...(antes[k] as object), ...(novas[k] as object) };
  return saida;
}

const vazia = (m: PedidoDeMudanca) => Object.keys(m).length === 0;

/** Erro que tentar de novo não resolve (anúncio apagado, já publicado). */
export class NaoAdianta extends Error {}

export type SituacaoDoSalvador = "salvo" | "salvando" | "falhou" | "parado";
export type EstadoDoSalvador = { anuncio: Rascunho; situacao: SituacaoDoSalvador; erro: string };

export type Salvador = {
  ler: () => EstadoDoSalvador;
  assinar: (aviso: () => void) => () => void;
  mudar: (m: PedidoDeMudanca) => void;
  /** Manda já o que falta. `true` = está tudo no servidor. */
  salvar: () => Promise<boolean>;
  /** O anúncio que veio do servidor por outro caminho (IA, imagem, atualização). */
  receber: (servidor: Rascunho) => void;
  temPendencia: () => boolean;
};

export function criarSalvador(e: {
  inicial: Rascunho;
  pode: { preco: boolean };
  enviar: (m: PedidoDeMudanca) => Promise<Rascunho>;
  esperaMs?: number;
}): Salvador {
  const espera = e.esperaMs ?? 700;
  let servidor = e.inicial, pendente: PedidoDeMudanca = {}, enviando: PedidoDeMudanca = {};
  let falhas = 0, relogio: ReturnType<typeof setTimeout> | null = null, emCurso: Promise<boolean> | null = null;
  let estado: EstadoDoSalvador = { anuncio: servidor, situacao: "salvo", erro: "" };
  const avisos = new Set<() => void>();

  const publicar = (situacao: SituacaoDoSalvador, erro = "") => {
    const falta = somarMudancas(enviando, pendente);
    estado = { anuncio: vazia(falta) ? servidor : aplicarMudancas(servidor, falta, e.pode), situacao, erro };
    for (const a of [...avisos]) a();
  };
  const marcar = (ms: number) => { if (relogio) clearTimeout(relogio); relogio = setTimeout(() => { relogio = null; void mandar(); }, ms); };
  const maisNovo = (r: Rascunho) => { if (r.rev >= servidor.rev) servidor = r; };

  async function mandar(): Promise<boolean> {
    if (relogio) { clearTimeout(relogio); relogio = null; }
    if (emCurso) { await emCurso; return vazia(pendente) ? true : mandar(); }
    if (vazia(pendente)) return estado.situacao !== "parado";
    enviando = pendente; pendente = {};
    publicar("salvando");
    emCurso = (async () => {
      try {
        maisNovo(await e.enviar(enviando));
        enviando = {}; falhas = 0;
        publicar(vazia(pendente) ? "salvo" : "salvando");
        return true;
      } catch (erro) {
        pendente = somarMudancas(enviando, pendente); enviando = {};
        const texto = erro instanceof Error && erro.message ? erro.message : "Sem conexão.";
        if (erro instanceof NaoAdianta) { publicar("parado", texto); return false; }
        falhas++;
        publicar("falhou", texto);
        marcar(Math.min(30_000, 2_000 * 2 ** falhas));
        return false;
      }
    })();
    const deu = await emCurso;
    emCurso = null;
    // Digitou enquanto salvava: manda de novo daqui a pouco.
    if (deu && !vazia(pendente) && !relogio) marcar(espera);
    return deu;
  }

  return {
    ler: () => estado,
    assinar: (aviso) => { avisos.add(aviso); return () => void avisos.delete(aviso); },
    mudar: (m) => {
      pendente = somarMudancas(pendente, m);
      if (estado.situacao === "parado") { publicar("parado", estado.erro); return; }
      publicar("salvando");
      if (!emCurso) marcar(espera);
    },
    salvar: async () => { for (let i = 0; i < 5; i++) { if (!(await mandar())) return false; if (vazia(pendente)) return true; } return vazia(pendente); },
    receber: (r) => { maisNovo(r); publicar(estado.situacao, estado.erro); },
    temPendencia: () => !vazia(pendente) || !vazia(enviando),
  };
}
