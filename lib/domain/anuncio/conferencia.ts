import { avisa, bloqueia, temBloqueio, type Achado } from "./achado";
import { BOM_ML, MINIMO_ML } from "./arquivo-imagem";
import { igualAoOriginal, sobrasDaCopia } from "./copia";
import { aConfirmar, confirmados, numerosSemOrigem, valorNoTexto } from "./dados";
import { conferirDescricao, montarDescricao } from "./descricao";
import { montarFicha, type AtributoML, type FichaDaCategoria } from "./ficha";
import { compararTextos, IMAGENS, saudeNaImagem, textosDaImagem } from "./imagens";
import { conferirModelo, montarModelo } from "./modelo";
import { mesmasPalavras } from "./palavras";
import { partesCompletas, prazoDaGarantia, ROTULO_CANAL, type CanalDoAnuncio, type Rascunho } from "./rascunho";
import { valorNoAr, type Refaz } from "./refazer";
import { conferirTitulo } from "./titulo";

/**
 * O anúncio está pronto? A mesma resposta na tela e no servidor.
 *
 * A tela mostra os achados em cada passo enquanto a pessoa monta. O servidor
 * roda isto de novo antes de marcar como pronto e antes de publicar, então
 * ninguém publica por uma tela desatualizada.
 */

export type Passo = "produto" | "ficha" | "textos" | "imagens" | "preco" | "publicar";
export const PASSOS: readonly { id: Passo; nome: string }[] = [
  { id: "produto", nome: "Produto" }, { id: "ficha", nome: "Ficha" }, { id: "textos", nome: "Textos" }, { id: "imagens", nome: "Imagens" }, { id: "preco", nome: "Preço" }, { id: "publicar", nome: "Publicar" },
];
/** Refazendo um que já está no ar não há preço nem canal: ele já tem os dois, e nada disso muda. */
export const passosDe = (r: Pick<Rascunho, "refaz">): typeof PASSOS => (r.refaz ? PASSOS.filter((p) => p.id !== "preco").map((p) => (p.id === "publicar" ? { ...p, nome: "Comparar" } : p)) : PASSOS);
/** O que a equipe precisa deixar sem bloqueio pra marcar como pronto. */
const DA_EQUIPE: readonly Passo[] = ["produto", "ficha", "textos", "imagens"];

export type TextosFinais = { titulo: string; modelo: string; descricao: string };

/** As linhas de ESPECIFICAÇÕES TÉCNICAS: marca e tudo que foi confirmado. */
export function especificacoes(r: Rascunho): { nome: string; valor: string }[] {
  const dados = confirmados(r.dados).filter((d) => d.atributo !== "BRAND" && !/^marca$/i.test(d.nome));
  return [...(r.produto.marca ? [{ nome: "Marca", valor: r.produto.marca }] : []), ...dados.map((d) => ({ nome: d.nome, valor: valorNoTexto(d) }))];
}

/** O texto que vai pro ML. O segundo canal usa o segundo título, e o Modelo é refeito pra não repetir as palavras dele. */
export function textosFinais(r: Rascunho, ficha: FichaDaCategoria | null, canal?: CanalDoAnuncio): TextosFinais {
  const segundo = canal && r.canais.length > 1 && canal === r.canais[1];
  const titulo = segundo ? r.titulo2 : r.titulo;
  const partes = partesCompletas(r, especificacoes(r));
  return {
    titulo,
    modelo: ficha && !ficha.modelo.existe ? "" : r.modeloLivre || montarModelo({ palavras: r.palavras, titulo, limite: ficha?.modelo.limite, modeloReal: r.produto.modeloReal }).texto,
    descricao: r.descricaoLivre || (partes ? montarDescricao(partes, { selo: r.garantia.tipo !== "sem" }) : ""),
  };
}

/** De onde um número pode vir sem ser inventado. */
export function fontesDeNumero(r: Rascunho): string[] {
  return [r.produto.nome, r.produto.marca, r.produto.modeloReal, prazoDaGarantia(r.garantia), ...confirmados(r.dados).map((d) => d.valor), ...r.acompanha, ...r.numerosOk];
}

export function fichaDoCanal(r: Rascunho, ficha: FichaDaCategoria, canal?: CanalDoAnuncio): { atributos: AtributoML[]; achados: Achado[] } {
  return montarFicha({
    ficha, dados: r.dados, marca: r.produto.marca, modelo: textosFinais(r, ficha, canal).modelo, sku: canal ? r.skus[canal] : "",
    gtin: r.codigo.gtin, motivoSemGtin: r.codigo.motivoSemGtin, pacote: r.pacote,
  });
}

function conferirImagens(r: Rascunho, fontes: readonly string[]): Achado[] {
  const achados: Achado[] = [];
  if (!r.imagens[1].escolhida) achados.push(bloqueia("imagem_capa", "Falta a capa: é a foto que aparece na busca."));
  const faltam = IMAGENS.filter((i) => i.n > 1 && !r.imagens[i.n].escolhida);
  if (faltam.length) achados.push(avisa("imagem_faltam", `${faltam.length === 1 ? "Falta 1 imagem" : `Faltam ${faltam.length} imagens`}: ${faltam.map((i) => i.nome.toLowerCase()).join(", ")}.`));

  for (const { n, nome } of IMAGENS) {
    const slot = r.imagens[n], versao = slot.versoes.find((v) => v.id === slot.escolhida);
    if (!versao) continue;
    const menor = Math.min(versao.largura, versao.altura), maior = Math.max(versao.largura, versao.altura);
    if (menor < MINIMO_ML) achados.push(bloqueia(`imagem_pequena_${n}`, `A imagem ${n} (${nome}) tem ${versao.largura}×${versao.altura}. O Mercado Livre recusa menor que ${MINIMO_ML} px.`));
    else if (versao.largura > versao.altura * 1.05) achados.push(avisa(`imagem_deitada_${n}`, `A imagem ${n} (${nome}) está na horizontal e fica pequena no celular. Peça de novo na vertical.`));
    else if (maior < BOM_ML) achados.push(avisa(`imagem_pequena_${n}`, `A imagem ${n} (${nome}) tem ${versao.largura}×${versao.altura}. Com ${BOM_ML} px ou mais o comprador consegue dar zoom.`));

    // A foto que já estava no ar não saiu deste roteiro: vale o que está escrito nela.
    if (versao.origem === "no_ar") {
      const [numero] = numerosSemOrigem((r.avaliacao.find((a) => a.foto === versao.id)?.texto ?? []).join("\n"), fontes);
      if (numero) achados.push(avisa(`imagem_numero_${n}`, `A foto ${n} (${nome}), que já está no ar, diz "${numero}" e esse número não está confirmado na ficha. Confira.`, numero));
      continue;
    }

    const textos = textosDaImagem(n, slot.roteiro);
    // "Pronto em 3 passos", com três passos na lista, é contagem e não dado do produto.
    const contagem = new RegExp(`\\b${slot.roteiro.itens.length} passos\\b`, "gi");
    const numeros = numerosSemOrigem(textos.join("\n").replace(n === 6 ? contagem : /$^/, ""), fontes);
    const saude = saudeNaImagem(n, slot.roteiro);
    if (saude) achados.push(avisa(`imagem_saude_${n}`, `Imagem ${n} (${nome}): ${saude.recado}`, saude.trecho));
    if (numeros.length) achados.push(bloqueia(`imagem_numero_${n}`, `A imagem ${n} (${nome}) diz "${numeros[0]}" e ninguém confirmou esse número.`, numeros[0]));
    const c = versao.conferencia;
    if (!c) continue;
    if (!c.produtoIgual) achados.push(avisa(`imagem_produto_${n}`, `Imagem ${n} (${nome}): o produto parece diferente da foto real${c.diferencas.length ? `. ${c.diferencas.slice(0, 2).join("; ")}` : ""}.`));
    if (c.defeitos.length) achados.push(avisa(`imagem_defeito_${n}`, `Imagem ${n} (${nome}): ${c.defeitos.slice(0, 2).join("; ")}.`));
    const { faltando, semAcento } = versao.origem === "gerada" ? compararTextos(textos, c.textoLido) : { faltando: [], semAcento: [] };
    if (faltando.length) achados.push(avisa(`imagem_texto_${n}`, `Imagem ${n} (${nome}): não achei escrito certo "${faltando[0]}".`, faltando[0]));
    else if (semAcento.length) achados.push(avisa(`imagem_acento_${n}`, `Imagem ${n} (${nome}): faltou acento em "${semAcento[0]}".`, semAcento[0]));
  }
  return achados;
}

function conferirCanais(r: Rascunho): Achado[] {
  if (!r.canais.length) return [bloqueia("canal_vazio", "Escolha onde vender: Full, Agências ou os dois.")];
  const achados: Achado[] = [];
  if (r.canais.length > 1) {
    if (!r.titulo2) achados.push(bloqueia("titulo2_vazio", `Escolha um título diferente pro anúncio de ${ROTULO_CANAL[r.canais[1]]}.`));
    // Com título e ficha iguais o ML junta os dois anúncios num produto só, e o estoque passa a ser um.
    else if (mesmasPalavras(r.titulo, r.titulo2)) achados.push(bloqueia("titulo2_igual", "Os dois anúncios estão com o mesmo título. O Mercado Livre juntaria os dois e o estoque do Full e das Agências viraria um só."));
  }
  for (const c of r.canais) if (!r.skus[c]) achados.push(avisa(`sku_${c}`, `Sem SKU no anúncio de ${ROTULO_CANAL[c]}. É por ele que o Dash liga cada venda ao custo do produto.`));
  if (r.canais.length > 1 && r.skus.full && r.skus.full === r.skus.agencias) achados.push(avisa("sku_igual", "Full e Agências estão com o mesmo SKU. No Dash cada um tem o seu estoque, então use um SKU pra cada."));
  return achados;
}

const juntarLugares = (l: readonly string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`);

export type Conferencia = {
  passos: Record<Passo, Achado[]>;
  textos: TextosFinais;
  /** Sem bloqueio no que é da equipe. */
  podeMarcarPronto: boolean;
  podePublicar: boolean;
};

/**
 * O que já está no ar não precisa ser respondido de novo: campo sem resposta fica
 * como está lá, e o pacote e o código de barras não são mexidos.
 */
function daFichaNoAr(achados: readonly Achado[], refaz: Refaz): Achado[] {
  return achados.flatMap((a) => {
    if (a.codigo === "ficha_pacote" || /^ficha_(?:falta|invalido)_GTIN$/.test(a.codigo) || a.codigo === "ficha_gtin_invalido") return [];
    const falta = a.codigo.match(/^ficha_falta_(.+)$/)?.[1];
    return !falta ? [a] : valorNoAr(refaz.noAr, falta) ? [] : [{ ...a, nivel: "avisa" as const }];
  });
}

export function conferirAnuncio(r: Rascunho, ficha: FichaDaCategoria | null): Conferencia {
  const refaz = r.refaz;
  const textos = textosFinais(r, ficha), fontes = fontesDeNumero(r);
  const passos: Record<Passo, Achado[]> = { produto: [], ficha: [], textos: [], imagens: [], preco: [], publicar: [] };

  if (!r.produto.nome) passos.produto.push(bloqueia("produto_nome", "Escreva o nome do produto."));
  if (!r.fotos.length) passos.produto.push(bloqueia("produto_foto", "Ponha pelo menos uma foto real do produto."));
  // Sem a leitura a ficha começa vazia e as imagens saem sem a descrição do produto.
  else if (!r.produto.descricaoVisual) passos.produto.push(avisa("produto_sem_leitura", "A IA ainda não olhou as fotos. É ela que preenche a ficha e descreve o produto pras imagens."));
  const principal = r.fotos.find((f) => f.id === r.fotoPrincipal);
  if (principal && Math.max(principal.largura, principal.altura) < 800) passos.produto.push(avisa("produto_foto_pequena", `A foto principal tem ${principal.largura}×${principal.altura}. Com uma foto maior a IA copia melhor os detalhes do produto.`));

  if (!r.categoria) passos.ficha.push(bloqueia("ficha_categoria", "Escolha a categoria do Mercado Livre."));
  else if (!ficha) passos.ficha.push(bloqueia("ficha_carregando", "Ainda não consegui ler a ficha desta categoria no Mercado Livre. Tente de novo."));
  else {
    const todos = fichaDoCanal(r, ficha).achados, achados = refaz ? daFichaNoAr(todos, refaz) : todos;
    passos.ficha.push(...achados.filter((a) => a.codigo !== "ficha_falta_MODEL"));
    passos.textos.push(...achados.filter((a) => a.codigo === "ficha_falta_MODEL"));
  }
  if (r.categoria?.sugerida) passos.ficha.push(avisa("ficha_conferir_categoria", `A IA escolheu a categoria "${r.categoria.nome}". Confira se é a deste produto.`));
  // O que já virou bloqueio pelo atributo não aparece de novo como pergunta aberta.
  const cobrados = new Set(passos.ficha.map((a) => a.codigo.replace(/^ficha_falta_/, "")));
  const abertos = aConfirmar(r.dados).filter((d) => !d.atributo || !cobrados.has(d.atributo));
  if (abertos.length) passos.ficha.push(avisa("ficha_a_confirmar", `${abertos.length === 1 ? "Falta 1 resposta" : `Faltam ${abertos.length} respostas`}: ${abertos.slice(0, 4).map((d) => d.nome).join(", ")}${abertos.length > 4 ? "…" : ""}. Sem resposta, o dado não entra no anúncio.`));
  if (!r.acompanha.length) passos.ficha.push(avisa("ficha_acompanha", "Diga o que vem na caixa. É das primeiras coisas que o comprador procura."));

  for (const s of sobrasDaCopia(r)) {
    const texto = `Sobrou do anúncio copiado: "${s.trecho}" ${juntarLugares(s.onde)}.${s.para ? ` Este aqui é ${s.para}.` : " Confira se vale pra este também."}`;
    passos.textos.push(s.leve ? avisa("texto_copia", texto, s.de) : bloqueia("texto_copia", texto, s.de));
  }
  // Título, Modelo e descrição que ninguém reescreveu continuam os do ar: não há o que cobrar.
  if (!refaz || textos.titulo !== refaz.noAr.titulo) passos.textos.push(...conferirTitulo(textos.titulo, { limite: r.categoria?.limiteTitulo }));
  if ((!ficha || ficha.modelo.existe) && (!refaz || textos.modelo)) passos.textos.push(...conferirModelo(textos.modelo, textos.titulo, ficha?.modelo.limite));
  if (!refaz || textos.descricao) passos.textos.push(...conferirDescricao(textos.descricao));
  for (const numero of numerosSemOrigem([refaz && textos.titulo === refaz.noAr.titulo ? "" : textos.titulo, textos.modelo, textos.descricao].join("\n"), fontes).slice(0, 8)) {
    passos.textos.push(bloqueia("texto_numero", `O texto diz "${numero}" e esse número não está na ficha. Confirme ou tire.`, numero));
  }

  passos.imagens.push(...conferirImagens(r, fontes));
  if (!refaz && !r.precoDefinido) passos.preco.push(bloqueia("preco_vazio", "Defina o preço."));
  if (!refaz) passos.publicar.push(...conferirCanais(r));
  if (igualAoOriginal(r)) passos.publicar.push(avisa("copia_igual", "Título e ficha estão iguais aos do anúncio copiado. O Mercado Livre juntaria os dois num produto só, com um estoque só. Mude a cor, o sabor ou o título."));

  const livre = (ids: readonly Passo[]) => !ids.some((p) => temBloqueio(passos[p]));
  return { passos, textos, podeMarcarPronto: livre(DA_EQUIPE), podePublicar: livre(PASSOS.map((p) => p.id)) };
}
