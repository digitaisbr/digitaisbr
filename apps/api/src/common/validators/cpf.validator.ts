import { registerDecorator, type ValidationOptions } from 'class-validator';
import { cnpjValido } from './cnpj.validator';

/**
 * Confere os dois dígitos verificadores do CPF.
 *
 * O CPF é o que identifica a pessoa na adesão (junto com a biometria), e o
 * banco recusa repetidos: um número digitado errado ocupa o CPF de outra
 * pessoa ou deixa passar um cadastro sem dono.
 */
export function cpfValido(valor: string): boolean {
  const n = valor.replace(/\D/g, '');
  if (n.length !== 11) return false;
  // sequências repetidas passam no cálculo, mas não são CPF de ninguém
  if (/^(\d)\1{10}$/.test(n)) return false;

  const digito = (ateh: number): number => {
    // os pesos descem de ateh+1 até 2, da esquerda para a direita
    let soma = 0;
    for (let i = 0; i < ateh; i++) soma += Number(n[i]) * (ateh + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };

  return digito(9) === Number(n[9]) && digito(10) === Number(n[10]);
}

/**
 * Grava sempre no mesmo formato (`000.000.000-00` / `00.000.000/0000-00`).
 * O banco recusa documento repetido comparando o texto: com e sem pontuação
 * seriam dois cadastros para a mesma pessoa.
 */
export function formatarCpfCnpj(valor: unknown): unknown {
  if (typeof valor !== 'string') return valor;
  const n = valor.replace(/\D/g, '');
  if (n.length === 11) return n.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (n.length === 14) return n.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return valor;
}

export function EhCpfOuCnpj(opcoes?: ValidationOptions) {
  return function (alvo: object, propriedade: string): void {
    registerDecorator({
      name: 'ehCpfOuCnpj',
      target: alvo.constructor,
      propertyName: propriedade,
      options: opcoes,
      validator: {
        validate: (valor: unknown) => typeof valor === 'string' && (cpfValido(valor) || cnpjValido(valor)),
        defaultMessage: (args) => (args?.value ? 'CPF/CNPJ inválido — confira os números.' : 'Informe o CPF/CNPJ.'),
      },
    });
  };
}
