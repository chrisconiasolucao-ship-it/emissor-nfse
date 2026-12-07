/**
 * Leitor de ZIP simples para o navegador (sem dependência): lê o diretório central e descompacta cada arquivo
 * com o DecompressionStream nativo ("deflate-raw"). Aceita "guardado" (método 0) e deflate (8); sem ZIP64 e
 * sem senha. Usado para mandar vários boletos de uma vez num ZIP.
 */
export type ArquivoDoZip = { nome: string; dados: Uint8Array };

async function inflar(dados: Uint8Array): Promise<Uint8Array> {
  const fluxo = new Blob([dados as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

export async function lerZip(zip: Uint8Array, filtro: (nome: string) => boolean = () => true): Promise<ArquivoDoZip[]> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // fim do diretório central: assinatura 0x06054b50, procurada de trás para frente (pode ter comentário)
  let fim = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65_535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { fim = i; break; }
  }
  if (fim < 0) throw new Error("o arquivo não é um ZIP válido");
  const total = v.getUint16(fim + 10, true);
  let p = v.getUint32(fim + 16, true);
  const saida: ArquivoDoZip[] = [];
  const utf8 = new TextDecoder("utf-8");
  const cp437 = new TextDecoder("latin1");
  for (let n = 0; n < total; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("ZIP corrompido");
    const flags = v.getUint16(p + 8, true);
    const metodo = v.getUint16(p + 10, true);
    const tamanho = v.getUint32(p + 20, true);
    const lenNome = v.getUint16(p + 28, true);
    const lenExtra = v.getUint16(p + 30, true);
    const lenCom = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const bytesNome = zip.subarray(p + 46, p + 46 + lenNome);
    const nome = (flags & 0x800 ? utf8 : cp437).decode(bytesNome);
    p += 46 + lenNome + lenExtra + lenCom;
    if (nome.endsWith("/") || nome.startsWith("__MACOSX/") || !filtro(nome)) continue;
    if (flags & 1) throw new Error(`${nome}: arquivo com senha`);
    const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const bruto = zip.subarray(inicio, inicio + tamanho);
    const base = nome.split("/").pop() ?? nome;
    if (metodo === 0) saida.push({ nome: base, dados: bruto.slice() });
    else if (metodo === 8) saida.push({ nome: base, dados: await inflar(bruto) });
    else throw new Error(`${nome}: compressão não suportada`);
  }
  return saida;
}
