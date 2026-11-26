/**
 * Dígitos verificadores de CPF e CNPJ — o mesmo cálculo da API, para avisar
 * no campo em vez de esperar a recusa no envio.
 */

function cpfValido(n: string): boolean {
  if (n.length !== 11 || /^(\d)\1{10}$/.test(n)) return false;
  const digito = (ateh: number) => {
    let soma = 0;
    for (let i = 0; i < ateh; i++) soma += Number(n[i]) * (ateh + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  return digito(9) === Number(n[9]) && digito(10) === Number(n[10]);
}

function cnpjValido(n: string): boolean {
  if (n.length !== 14 || /^(\d)\1{13}$/.test(n)) return false;
  const digito = (ateh: number) => {
    let soma = 0;
    let peso = 2;
    for (let i = ateh - 1; i >= 0; i--) {
      soma += Number(n[i]) * peso;
      peso = peso === 9 ? 2 : peso + 1;
    }
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return digito(12) === Number(n[12]) && digito(13) === Number(n[13]);
}

export function cpfCnpjValido(valor: string | null | undefined): boolean {
  const n = (valor ?? '').replace(/\D/g, '');
  return cpfValido(n) || cnpjValido(n);
}

/** Regras do Form.Item de CPF/CNPJ: obrigatório e com os dígitos conferidos. */
export const REGRAS_CPF_CNPJ = [
  { required: true, message: 'Informe o CPF (ou o CNPJ, se for pessoa jurídica).' },
  {
    validator: (_: unknown, v?: string) =>
      !v || cpfCnpjValido(v) ? Promise.resolve() : Promise.reject(new Error('CPF/CNPJ inválido — confira os números.')),
  },
];
