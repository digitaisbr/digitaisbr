import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Cifra de segredos guardados no banco (chaves de API das contas de
 * pagamento). AES-256-GCM: quem lê o banco sem a CHAVE_CIFRA não usa a
 * chave, e quem altera o texto cifrado é descoberto na hora de decifrar.
 *
 * Formato: `v1.<iv>.<tag>.<cifrado>`, em base64url. O prefixo de versão deixa
 * trocar o algoritmo depois sem perder o que já foi gravado.
 */
export function cifrar(texto: string, chave: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chaveDe(chave), iv);
  const cifrado = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), cifrado].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
}

export function decifrar(guardado: string, chave: string): string {
  const [versao, iv, tag, cifrado] = guardado.split('.');
  if (versao !== 'v1' || !iv || !tag || !cifrado) throw new Error('Segredo em formato desconhecido.');
  const d = createDecipheriv('aes-256-gcm', chaveDe(chave), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(cifrado, 'base64url')), d.final()]).toString('utf8');
}

/** A CHAVE_CIFRA são 32 bytes em base64 (`openssl rand -base64 32`). */
function chaveDe(chave: string): Buffer {
  const bytes = Buffer.from(chave, 'base64');
  if (bytes.length !== 32) throw new Error('CHAVE_CIFRA precisa ter 32 bytes em base64 (openssl rand -base64 32).');
  return bytes;
}
