import { describe, expect, it } from "vitest";
import { strToU8 } from "fflate";
import { lerBytes } from "./arquivos";
import { AVISO_NA_ABA_ENVIO, AVISO_NA_ABA_PRODUTO, lerParaAbaEnvio, lerParaAbaProduto, NOME_DO_CERTO, textosPraOutraAba, tipoDoZpl } from "./arquivo-errado";

// Mesma forma dos arquivos reais do ML (28/12/2026), com dados de exemplo.
const coluna = (dx: number) => `^LH0,0
^FO${30 + dx},15^BY2,,0^BCN,54,N,N^FDYPKI71718^FS
^FO${16 + dx},115^A0N,18,18^FB300,2,2,L^FH^FDMeia P_C3_A9s^FS
^FO${16 + dx},172^A0N,18,18^FH^FDSKU: MeiaSilicone
^FS`;
const PRODUTO = `^XA^CI28\n${coluna(0)}\n^CI28\n${coluna(320)}\n^XZ`;
const VOLUMES = `^XA
^MCY
^CI28
^LH5,15
^FO375,163^A0N,27,27^FB410,1,0,C^FR^FH^FDENTREGAR NA COLETA FULL^FS
^FO80,410^BY2,,0^BCN,100,N,N,N^FD>:90000000001^FS
^FO480,320^BY2,2,1^BQN,2,6^FDLA,{"id":"90000000001","reference_id":"90000002","t":"x","ops_data":{"source":"x","container_type":"x"}}^FS
^FO30,930^A0N,30,30^FB551,2,0,L^FH^FDVOLUMES^FS
^XZ`;
const VENDA = '^XA^FO80,410^BY3^BCN,150,N,N,N^FD>:90000000003^FS^FO510,880^BY2,2,0^BQN,2,10^FDLA,{"id":"90000000003","t":"lm"}^FS^XZ';
const VENDA_SEM_QR = "^XA^FO80,410^BY3^BCN,150,N,N,N^FD>:90000000004^FS^XZ";

const abrir = (...a: [string, string][]) => {
  const lidos = a.map(([nome, texto]) => lerBytes(nome, strToU8(texto)));
  return { textos: lidos.flatMap((l) => l.textos), ignorados: lidos.flatMap((l) => l.ignorados) };
};

describe("tipoDoZpl", () => {
  it("separa produto, volumes e venda pelo conteúdo", () => {
    expect([PRODUTO, VOLUMES, VENDA].map(tipoDoZpl)).toEqual(["produto", "volumes", "venda"]);
  });
  it("etiqueta de venda sem QR não vira produto (código do envio é só número)", () => {
    expect(tipoDoZpl(VENDA_SEM_QR)).toBe("outro");
  });
  it("basta uma das duas marcas pra reconhecer o volume", () => {
    expect(tipoDoZpl(VOLUMES.replace("VOLUMES", "OUTRO NOME"))).toBe("volumes");
    expect(tipoDoZpl(VOLUMES.replace("container_type", "outro_campo"))).toBe("volumes");
  });
});

describe("aba Produtos do Full", () => {
  it("arquivo certo entra sem aviso nenhum", () => {
    const r = lerParaAbaProduto(abrir(["Etiquetas-de-produto-X.txt", PRODUTO]));
    expect(r).toMatchObject({ arquivos: ["Etiquetas-de-produto-X.txt"], avisos: [], barrados: [] });
    expect(r.etiquetas).toHaveLength(2);
  });

  it("só o dos volumes: nada pra imprimir, e ele pode ir pra outra aba", () => {
    const r = lerParaAbaProduto(abrir(["Envio-1-Etiquetas-do-volumes.txt", VOLUMES]));
    expect(r.etiquetas).toEqual([]);
    expect(r.barrados.map((b) => b.tipo)).toEqual(["volumes"]);
    expect(textosPraOutraAba(r.barrados)).toEqual([{ nome: "Envio-1-Etiquetas-do-volumes.txt", texto: VOLUMES }]);
  });

  it("o conteúdo manda, mesmo com o nome do arquivo certo", () => {
    expect(lerParaAbaProduto(abrir(["Etiquetas-de-produto-X.txt", VOLUMES])).barrados[0].tipo).toBe("volumes");
  });

  it("o certo junto com o dos volumes: imprime o certo e diz o que ficou de fora", () => {
    const r = lerParaAbaProduto(abrir(["volumes.txt", VOLUMES], ["produto.txt", PRODUTO]));
    expect(r.etiquetas.map((e) => e.ordem)).toEqual([0, 1]);
    expect(r.arquivos).toEqual(["produto.txt"]);
    expect(r.barrados).toEqual([]);
    expect(r.avisos).toEqual(["volumes.txt: ficou de fora — é o dos volumes (a etiqueta grande, da caixa)."]);
  });

  it("PDF e arquivo qualquer têm aviso próprio e não vão pra outra aba", () => {
    const r = lerParaAbaProduto(abrir(["etiquetas.pdf", "%PDF-1.4 ..."], ["foto.txt", "oi"], ["solto.txt", "^XA^FO10,10^FDoi^FS^XZ"]));
    expect(Object.fromEntries(r.barrados.map((b) => [b.nome, b.tipo]))).toEqual({ "etiquetas.pdf": "pdf", "foto.txt": "outro", "solto.txt": "outro" });
    expect(textosPraOutraAba(r.barrados)).toEqual([]);
  });

  it("arquivo de produto cortado no meio não manda abrir na aba onde já está", () => {
    const r = lerParaAbaProduto({ textos: [{ nome: "p.txt", texto: PRODUTO.replace("^XZ", "") }], ignorados: [] });
    expect(r.barrados.map((b) => b.tipo)).toEqual(["outro"]);
  });
});

describe("aba Agências / envio", () => {
  it("venda e volumes entram como sempre, sem aviso", () => {
    const lidos = abrir(["v.txt", VENDA], ["sem-qr.txt", VENDA_SEM_QR], ["vol.txt", VOLUMES]);
    expect(lerParaAbaEnvio(lidos)).toEqual({ ...lidos, barrados: [] });
  });

  it("só a etiqueta de produto: nada pra imprimir, e ela pode ir pra outra aba", () => {
    const r = lerParaAbaEnvio(abrir(["p.txt", PRODUTO]));
    expect(r).toMatchObject({ textos: [], ignorados: [], barrados: [{ nome: "p.txt", tipo: "produto" }] });
    expect(textosPraOutraAba(r.barrados)).toEqual([{ nome: "p.txt", texto: PRODUTO }]);
  });

  it("produto junto com venda: a venda fica e o de produto aparece como fora do lote", () => {
    const r = lerParaAbaEnvio(abrir(["p.txt", PRODUTO], ["v.txt", VENDA]));
    expect(r.textos.map((t) => t.nome)).toEqual(["v.txt"]);
    expect(r.ignorados.map((i) => i.nome)).toEqual(["p.txt"]);
    expect(r.barrados).toEqual([]);
  });

  it("PDF e arquivo qualquer também têm o aviso grande", () => {
    const r = lerParaAbaEnvio(abrir(["etiquetas.pdf", "%PDF-1.4 ..."], ["foto.txt", "oi"]));
    expect(r.barrados.map((b) => b.tipo)).toEqual(["pdf", "outro"]);
    expect(textosPraOutraAba(r.barrados)).toEqual([]);
  });
});

it("quem abriu o dos volumes ou o das vendas lê o nome do arquivo certo", () => {
  for (const t of ["volumes", "venda", "outro"] as const) expect(AVISO_NA_ABA_PRODUTO[t].certo).toContain(NOME_DO_CERTO);
});

it("etiqueta de produto na aba Agências: a aba é que está errada, não o arquivo", () => {
  expect(AVISO_NA_ABA_ENVIO.produto.titulo).toMatch(/^Aba errada/);
});
