/**
 * Que imagem é esta, e de que tamanho?
 *
 * Lê só o começo do arquivo. O tipo sai dos bytes, nunca do nome ou do
 * cabeçalho que a tela mandou: é o que impede guardar e servir outra coisa com
 * cara de imagem. Só JPEG e PNG, que são os que o Mercado Livre aceita.
 */
export type ImagemLida = { mime: "image/jpeg" | "image/png"; largura: number; altura: number };

export function lerImagem(b: Uint8Array): ImagemLida | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const valida = (mime: ImagemLida["mime"], largura: number, altura: number): ImagemLida | null => (largura > 0 && altura > 0 ? { mime, largura, altura } : null);

  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[12] === 0x49 && b[13] === 0x48 && b[14] === 0x44 && b[15] === 0x52) {
    return valida("image/png", (u16(16) * 65536) + u16(18), (u16(20) * 65536) + u16(22));
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marca = b[i + 1];
      if (marca === 0xff) { i++; continue; } // enchimento
      // SOF0–SOF15 trazem o tamanho; C4, C8 e CC são outras coisas.
      if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) return valida("image/jpeg", u16(i + 7), u16(i + 5));
      if (marca === 0xda || marca === 0xd9) return null; // começou a imagem sem dizer o tamanho
      i += 2 + u16(i + 2);
    }
  }
  return null;
}

/** Medidas do ML: abaixo de 500 px ele recusa; acima de 1200 liga o zoom. */
export const MINIMO_ML = 500;
export const BOM_ML = 1200;
/** O Firestore aceita até 1 MB por documento; imagem maior vai em pedaços. */
export const PEDACO_BYTES = 900_000;
export const MAX_BYTES = 4_000_000;

export function emPedacos(b: Uint8Array, tamanho = PEDACO_BYTES): Uint8Array[] {
  const saida: Uint8Array[] = [];
  for (let i = 0; i < b.length; i += tamanho) saida.push(b.subarray(i, i + tamanho));
  return saida;
}
