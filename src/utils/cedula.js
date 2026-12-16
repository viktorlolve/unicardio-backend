/**
 * Cédula de identidad venezolana.
 * Se normaliza a `V12345678` / `E12345678` (mayúscula, sin puntos, guiones ni
 * espacios) para poder comparar contra `usuarios.cedula` sin ambigüedad.
 */
export function normalizarCedula(valor) {
  return String(valor ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s.\-]/g, '');
}

export function cedulaValida(valor) {
  return /^[VE]\d{6,9}$/.test(normalizarCedula(valor));
}
