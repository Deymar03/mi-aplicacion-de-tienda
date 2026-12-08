// Funciones de formato reutilizables (moneda, fechas, HTML seguro).

/** Formatea un monto en bolivianos: 12.5 -> "Bs. 12.50" */
export const formatBs = (valor: number | string | null | undefined): string =>
  `Bs. ${Number(valor || 0).toFixed(2)}`;

/**
 * Convierte una fecha de la base de datos en `Date`.
 * Las columnas `timestamp without time zone` llegan SIN zona horaria ("2026-11-27T14:30:00");
 * el servidor las guarda en UTC, así que se interpretan como UTC (si no, saldrían 4 horas
 * corridas en Bolivia).
 */
export const parseFechaDB = (fecha: string | Date | null | undefined): Date => {
  if (fecha instanceof Date) return fecha;
  if (!fecha) return new Date(NaN);
  const texto = String(fecha).trim().replace(' ', 'T');
  const tieneZona = /(Z|[+-]\d{2}(:?\d{2})?)$/.test(texto);
  return new Date(tieneZona || !/T\d/.test(texto) ? texto : `${texto}Z`);
};

/** Fecha y hora local (formato boliviano, hora de Bolivia). */
export const formatFecha = (fecha: string | Date): string =>
  parseFechaDB(fecha).toLocaleString('es-BO', { timeZone: 'America/La_Paz' });

/** Solo la fecha (dd/mm/aaaa) en hora de Bolivia. */
export const formatSoloFecha = (fecha: string | Date): string =>
  parseFechaDB(fecha).toLocaleDateString('es-BO', { timeZone: 'America/La_Paz' });

/** Escapa texto para insertarlo de forma segura dentro de HTML (recibos PDF). */
export const escapeHtml = (valor: unknown): string =>
  String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
