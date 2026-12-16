/**
 * Error controlado de la aplicación.
 * Se lanza desde controllers/servicios y lo traduce el middleware central.
 */
export class ErrorApp extends Error {
  constructor(estado, mensaje, detalles = undefined) {
    super(mensaje);
    this.name = 'ErrorApp';
    this.status = estado;
    this.detalles = detalles;
  }
}
