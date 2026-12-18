import { z } from 'zod';
import { repo } from '../repositories/index.js';
import { ErrorApp } from '../utils/ErrorApp.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { medicoDe } from '../utils/acceso.js';
import { parametrosDeTipo } from '../utils/serializar.js';

const CATEGORIAS = ['laboratorio', 'imagen', 'consulta', 'biometria', 'otro'];
const TIPOS_DATO = ['numero', 'texto', 'texto_largo', 'fecha', 'seleccion'];

const numeroOpcional = z.preprocess(
  (valor) => (valor === '' || valor === null || valor === undefined ? null : valor),
  z.coerce.number().nullable().optional()
);

const precioOpcional = z.preprocess(
  (valor) =>
    valor === undefined
      ? undefined
      : valor === '' || valor === null
        ? null
        : valor,
  z.coerce
    .number()
    .min(0, 'El precio no puede ser negativo.')
    .max(99999999.99, 'El precio es demasiado alto.')
    .nullable()
    .optional()
);

const campoSchema = z.object({
  clave: z
    .string()
    .trim()
    .min(1, 'La clave es obligatoria.')
    .max(60)
    .regex(/^[a-zA-Z0-9_]+$/, 'La clave solo admite letras, números y guion bajo.'),
  etiqueta: z.string().trim().min(1, 'La etiqueta es obligatoria.').max(160),
  tipo_dato: z.enum(TIPOS_DATO).default('texto'),
  unidad: z.string().trim().max(40).optional().or(z.literal('')),
  rango_min: numeroOpcional,
  rango_max: numeroOpcional,
  opciones: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  seccion: z.string().trim().max(160).optional().or(z.literal('')),
  grupo: z.string().trim().max(160).optional().or(z.literal('')),
});

const crearTipoSchema = z.object({
  nombre: z.string().trim().min(3, 'El nombre es obligatorio.').max(120),
  categoria: z.enum(CATEGORIAS),
  definicion_campos: z.array(campoSchema).max(80).optional(),
  visible_para_paciente_default: z.boolean().optional(),
  precio: precioOpcional,
  mostrar_publico: z.boolean().optional(),
  activo: z.boolean().optional(),
});

const actualizarTipoSchema = z.object({
  nombre: z.string().trim().min(3, 'El nombre es obligatorio.').max(120).optional(),
  categoria: z.enum(CATEGORIAS).optional(),
  definicion_campos: z.array(campoSchema).max(80).optional(),
  visible_para_paciente_default: z.boolean().optional(),
  precio: precioOpcional,
  mostrar_publico: z.boolean().optional(),
  activo: z.boolean().optional(),
});

function normalizarCampos(campos = []) {
  const vistos = new Set();
  return campos.map((campo, indice) => {
    if (vistos.has(campo.clave)) {
      throw new ErrorApp(
        400,
        `La clave "${campo.clave}" está repetida en la definición de campos.`
      );
    }
    vistos.add(campo.clave);

    const normalizado = {
      clave: campo.clave,
      etiqueta: campo.etiqueta,
      tipo_dato: campo.tipo_dato ?? 'texto',
    };
    if (campo.unidad) normalizado.unidad = campo.unidad;
    if (campo.rango_min !== null && campo.rango_min !== undefined) {
      normalizado.rango_min = campo.rango_min;
    }
    if (campo.rango_max !== null && campo.rango_max !== undefined) {
      normalizado.rango_max = campo.rango_max;
    }
    if (campo.opciones?.length) normalizado.opciones = campo.opciones;
    if (campo.seccion) normalizado.seccion = campo.seccion;
    if (campo.grupo) normalizado.grupo = campo.grupo;
    return normalizado;
  });
}

const conParametros = (tipo) => ({
  ...tipo,
  parametros: parametrosDeTipo(tipo),
});

export const listar = asyncHandler(async (req, res) => {
  const categoria = req.query.categoria
    ? String(req.query.categoria)
    : undefined;
  if (categoria && !CATEGORIAS.includes(categoria)) {
    throw new ErrorApp(400, 'Categoría de estudio inválida.');
  }

  const incluirInactivos = String(req.query.incluir_inactivos) === 'true';
  const ordenarPorUso = String(req.query.ordenar_por_uso) === 'true';

  if (ordenarPorUso) {
    const medicoPropio = medicoDe(req.usuario);
    const medicoId = req.query.medico_id
      ? String(req.query.medico_id)
      : medicoPropio?.id ?? null;

    const tipos = await repo.laboratorio.listarTiposOrdenPorUso({
      medicoId,
      categoria,
      incluirInactivos,
    });
    return res.json({ datos: tipos.map(conParametros) });
  }

  const tipos = await repo.laboratorio.listarTipos({
    categoria,
    incluirInactivos,
  });
  res.json({ datos: tipos.map(conParametros) });
});

export const crear = asyncHandler(async (req, res) => {
  const body = crearTipoSchema.parse(req.body);
  const definicion = normalizarCampos(body.definicion_campos);

  const tipo = await repo.laboratorio.crearTipo({
    nombre: body.nombre,
    categoria: body.categoria,
    definicion_campos: definicion,
    visible_para_paciente_default:
      body.visible_para_paciente_default ?? body.categoria !== 'consulta',
    precio: body.precio ?? null,
    mostrar_publico: body.mostrar_publico ?? true,
    activo: body.activo ?? true,
  });

  res.status(201).json({ datos: conParametros(tipo) });
});

export const actualizar = asyncHandler(async (req, res) => {
  const existente = await repo.laboratorio.buscarTipo(req.params.id);
  if (!existente) throw new ErrorApp(404, 'Tipo de estudio no encontrado.');

  const body = actualizarTipoSchema.parse(req.body);
  const cambios = {};
  if (body.nombre !== undefined) cambios.nombre = body.nombre;
  if (body.categoria !== undefined) cambios.categoria = body.categoria;
  if (body.definicion_campos !== undefined) {
    cambios.definicion_campos = normalizarCampos(body.definicion_campos);
  }
  if (body.visible_para_paciente_default !== undefined) {
    cambios.visible_para_paciente_default =
      body.visible_para_paciente_default;
  }
  if (body.precio !== undefined) cambios.precio = body.precio;
  if (body.mostrar_publico !== undefined) {
    cambios.mostrar_publico = body.mostrar_publico;
  }
  if (body.activo !== undefined) cambios.activo = body.activo;

  const tipo = await repo.laboratorio.actualizarTipo(existente.id, cambios);
  res.json({ datos: conParametros(tipo) });
});
