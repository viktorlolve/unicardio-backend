import { crearDatosDemo } from './seed.js';

/**
 * Store en memoria para desarrollo/demostración (modo demo, sin DATABASE_URL).
 * Reproduce la forma de las tablas de `cardiologia-schema.sql`.
 * Lo consume únicamente `repositories/demo.js`.
 */
export const db = crearDatosDemo();
