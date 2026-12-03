import { registerDecorator, ValidationOptions } from 'class-validator';

/**
 * T-B6 / PCI DSS 3.3-3.4: detecta un PAN completo (13-19 dígitos que pasan
 * Luhn) dentro de un texto, aunque venga con espacios o guiones. Se usa en
 * campos libres de evidencia de pago para que un error del integrador no
 * termine persistiendo un número de tarjeta.
 *
 * Aplicar a campos de texto libre (marca, nombres, referencias). NO aplicar
 * a identificadores puramente numéricos de 13-19 dígitos (≈10 % pasarían
 * Luhn por azar); esos se acotan con @Matches de longitud.
 */
export function contienePan(value: unknown): boolean {
  if (typeof value !== 'string' || value.length < 13) return false;
  const candidatos = value.match(/(?:\d[ -]?){13,19}/g) ?? [];
  // Se evalúa cada secuencia completa (no subcadenas) para no marcar
  // identificadores numéricos largos por coincidencia.
  return candidatos.some((c) => {
    const digitos = c.replace(/[ -]/g, '');
    return digitos.length >= 13 && digitos.length <= 19 && luhn(digitos);
  });
}

function luhn(num: string): boolean {
  let sum = 0;
  let doble = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = num.charCodeAt(i) - 48;
    if (doble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    doble = !doble;
  }
  return sum % 10 === 0;
}

/** Rechaza el campo si contiene algo con forma de PAN válido (Luhn). */
export function NoPan(options?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'noPan',
      target: object.constructor,
      propertyName: propertyName as string,
      options: {
        message: `${String(propertyName)} no puede contener un número de tarjeta`,
        ...options,
      },
      validator: {
        validate: (value: unknown) => !contienePan(value),
      },
    });
  };
}
