"use client";

import { useEffect, useRef, useState } from "react";
import { caber, comoMandar } from "@/lib/domain/anuncio/medida-foto";
import { api } from "./api";

/**
 * Fotos no navegador: abrir, reduzir, converter, miniatura e exibição.
 *
 * As imagens do rascunho só saem do servidor pra quem está logado, então um
 * `<img src>` direto não abre: baixa com a sessão e mostra o arquivo local.
 */

async function abrir(arquivo: Blob): Promise<ImageBitmap> {
  try { return await createImageBitmap(arquivo); } catch { throw new Error("Não consegui abrir esta foto. Mande em JPG ou PNG."); }
}

function desenhar(foto: ImageBitmap, largura: number, altura: number, qualidade: number): Promise<Blob> {
  const tela = document.createElement("canvas");
  tela.width = largura; tela.height = altura;
  const c = tela.getContext("2d")!;
  // JPEG não tem transparência: sem isto o fundo de um PNG recortado sai preto.
  c.fillStyle = "#fff"; c.fillRect(0, 0, largura, altura);
  c.imageSmoothingQuality = "high";
  c.drawImage(foto, 0, 0, largura, altura);
  return new Promise((ok, erro) => tela.toBlob((b) => (b ? ok(b) : erro(new Error("Não consegui preparar esta foto."))), "image/jpeg", qualidade));
}

export async function prepararFoto(arquivo: Blob, uso: "foto" | "arte"): Promise<Blob> {
  const foto = await abrir(arquivo);
  try {
    const como = comoMandar({ uso, mime: arquivo.type, bytes: arquivo.size, largura: foto.width, altura: foto.height });
    return como.redesenhar ? await desenhar(foto, como.largura, como.altura, 0.92) : arquivo;
  } finally { foto.close(); }
}

/** A foto pequenina da lista, guardada dentro do próprio anúncio: a lista não baixa imagem nenhuma. */
export async function miniaturaDe(arquivo: Blob): Promise<string> {
  const foto = await abrir(arquivo);
  try {
    for (const lado of [112, 88, 64]) {
      const m = caber(foto.width, foto.height, lado), b = await desenhar(foto, m.largura, m.altura, 0.72);
      const url = await new Promise<string>((ok) => { const l = new FileReader(); l.onload = () => ok(String(l.result)); l.readAsDataURL(b); });
      if (url.length <= 15_500) return url;
    }
    return "";
  } finally { foto.close(); }
}

/**
 * As imagens que chegaram juntas, em folhas de quatro, com um número grande no canto. O
 * programa aceita poucas fotos por pergunta, e assim a IA vê todas de uma vez.
 */
export async function folhasNumeradas(arquivos: readonly Blob[]): Promise<string[]> {
  const L = 600, A = 770, folhas: string[] = [];
  for (let i = 0; i < arquivos.length; i += 4) {
    const grupo = arquivos.slice(i, i + 4), tela = document.createElement("canvas"), c = tela.getContext("2d")!;
    tela.width = L * 2; tela.height = A * Math.ceil(grupo.length / 2);
    c.fillStyle = "#777"; c.fillRect(0, 0, tela.width, tela.height);
    for (const [k, arquivo] of grupo.entries()) {
      const foto = await abrir(arquivo), m = caber(foto.width, foto.height, A - 10), escala = Math.min(1, (L - 10) / m.largura), x = (k % 2) * L, y = Math.floor(k / 2) * A;
      c.drawImage(foto, x + (L - m.largura * escala) / 2, y + (A - m.altura * escala) / 2, m.largura * escala, m.altura * escala); foto.close();
      c.fillStyle = "#c00"; c.fillRect(x, y, 84, 84);
      c.fillStyle = "#fff"; c.font = "bold 64px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(String(i + k + 1), x + 42, y + 46);
    }
    folhas.push(tela.toDataURL("image/jpeg", 0.85));
  }
  return folhas;
}

const ehImagem = (f: File) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic)$/i.test(f.name);
const ehZip = (f: File) => /\.zip$/i.test(f.name) || /zip/.test(f.type);
/** O que dá pra trazer do ChatGPT: as imagens soltas, ou o .zip com todas. */
export const imagensOuZip = (arquivos: Iterable<File> | null | undefined): File[] => [...(arquivos ?? [])].filter((f) => ehZip(f) || ehImagem(f));
/** Troca cada .zip pelas imagens de dentro dele. Tudo no navegador. */
export async function abrirZips(arquivos: readonly File[]): Promise<File[]> {
  const saida: File[] = [];
  for (const f of arquivos) {
    if (!ehZip(f)) { saida.push(f); continue; }
    const { unzipSync } = await import("fflate"), TIPO: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
    let dentro: Record<string, Uint8Array>;
    try { dentro = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: (x) => /\.(?:png|jpe?g|webp)$/i.test(x.name) && !/(?:^|\/)(?:__MACOSX|\.)/.test(x.name) && x.originalSize <= 30 * 1024 * 1024 }); }
    catch { throw new Error("O .zip veio com defeito. Baixe de novo no ChatGPT."); }
    for (const [caminho, bytes] of Object.entries(dentro).slice(0, 24)) { const nome = caminho.split("/").at(-1)!; saida.push(new File([new Uint8Array(bytes)], nome, { type: TIPO[nome.split(".").at(-1)!.toLowerCase()], lastModified: f.lastModified })); }
  }
  return saida;
}

/** Só as imagens de um arrastar, colar ou escolher. */
export const imagensDe = (d: DataTransfer | null): File[] => [...(d?.files ?? [])].filter(ehImagem);

/**
 * Ctrl+V em qualquer lugar da tela, quando o copiado é uma imagem. Colando texto
 * num campo, vale o texto: o Excel e o Word mandam também uma foto do que foi
 * copiado, e ela entraria no lugar.
 */
export function useColarImagem(aoColar: (arquivos: File[]) => void) {
  const atual = useRef(aoColar);
  useEffect(() => { atual.current = aoColar; });
  useEffect(() => {
    const ouvir = (e: ClipboardEvent) => {
      const noCampo = e.target instanceof HTMLElement && e.target.closest("input, textarea") && e.clipboardData?.types.includes("text/plain");
      const fotos = noCampo ? [] : imagensDe(e.clipboardData);
      if (fotos.length) { e.preventDefault(); atual.current(fotos); }
    };
    document.addEventListener("paste", ouvir);
    return () => document.removeEventListener("paste", ouvir);
  }, []);
}

/** A imagem que está copiada, pelo botão. `null` = o que está copiado não é imagem. */
export async function lerImagemCopiada(): Promise<Blob | null> {
  for (const item of await navigator.clipboard.read()) { const tipo = item.types.find((t) => t.startsWith("image/")); if (tipo) return item.getType(tipo); }
  return null;
}

/** Copia como PNG: é o único formato de imagem que todo navegador deixa pôr na área de transferência. */
export async function copiarFoto(id: string): Promise<void> {
  const png = async () => {
    const foto = await abrir(await api.baixarImagem(id));
    const tela = document.createElement("canvas");
    tela.width = foto.width; tela.height = foto.height;
    tela.getContext("2d")!.drawImage(foto, 0, 0); foto.close();
    return new Promise<Blob>((ok, erro) => tela.toBlob((b) => (b ? ok(b) : erro(new Error("Não consegui copiar a foto."))), "image/png"));
  };
  // A promessa vai DENTRO do ClipboardItem: o Safari só aceita copiar no instante do clique.
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png() })]);
}

export async function baixarFoto(id: string, nome: string): Promise<void> {
  const url = URL.createObjectURL(await api.baixarImagem(id));
  const a = document.createElement("a");
  a.href = url; a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

// ── exibição ────────────────────────────────────────────────────────────

type FotoAberta = { url: string; arquivo: Blob };
const abertas = new Map<string, Promise<FotoAberta>>();
const MAX_ABERTAS = 60;

function guardar(id: string, foto: Promise<Blob>): Promise<FotoAberta> {
  const aberta = foto.then((arquivo) => ({ arquivo, url: URL.createObjectURL(arquivo) }));
  abertas.set(id, aberta);
  aberta.catch(() => abertas.delete(id));
  if (abertas.size > MAX_ABERTAS) { const [velha, p] = [...abertas][0]; abertas.delete(velha); void p.then((f) => URL.revokeObjectURL(f.url), () => {}); }
  return aberta;
}
const abrirFoto = (id: string) => abertas.get(id) ?? guardar(id, api.baixarImagem(id));

/** O arquivo que acabou de subir já está aqui: não precisa baixar de volta. */
export const lembrarFoto = (id: string, arquivo: Blob) => void guardar(id, Promise.resolve(arquivo));

/** A foto escrita como texto, do jeito que a OpenAI lê. A que está na tela não é baixada de novo. */
export async function fotoEmTexto(id: string): Promise<string> {
  const { arquivo } = await abrirFoto(id);
  return new Promise((ok, erro) => { const l = new FileReader(); l.onload = () => ok(String(l.result)); l.onerror = () => erro(new Error("Não consegui abrir uma foto do produto. Tente de novo.")); l.readAsDataURL(arquivo); });
}

export function useFoto(id: string): { url: string; falhou: boolean } {
  const [lida, setLida] = useState({ id: "", url: "", falhou: false });
  useEffect(() => {
    if (!id) return;
    let vale = true;
    abrirFoto(id).then(({ url }) => { if (vale) setLida({ id, url, falhou: false }); }, () => { if (vale) setLida({ id, url: "", falhou: true }); });
    return () => { vale = false; };
  }, [id]);
  return lida.id === id ? lida : { url: "", falhou: false };
}
