/**
 * Tira os dados pessoais do texto que vai para o registro de avaliação
 * (CPF, CNPJ, e-mail, telefone e CEP). O registro serve para medir as
 * respostas; ninguém precisa saber de quem era a pergunta.
 */
export function mascarar(texto: string): string {
  return texto
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]')
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[CNPJ]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[CPF]')
    .replace(/(\+?55\s?)?\(?\b\d{2}\)?\s?9?\d{4}[-\s]?\d{4}\b/g, '[telefone]')
    .replace(/\b\d{5}-\d{3}\b/g, '[CEP]');
}
