/**
 * Punto de venta (v4): SKU → prenda, precios (mayor / detal / segunda), regla del precio por mayor,
 * validación de la venta, consecutivos de caja, recibo por WhatsApp y reportes de ventas.
 * TODO (dominio): implementar. Las firmas son el contrato con la UI y los repos.
 */
import type {
  Caja, Cliente, ErrorValidacion, Fecha, LineaSku, LineaVenta, Maestros, NuevaVenta, Referencia, SaldoCliente, Sku,
  Venta,
} from './types'

const pendiente = (): never => { throw new Error('pendiente (dominio)') }

/**
 * Parte un SKU 'PT-SK-10-NG' / 'PT-SK-10-NG-2DA' / 'PT-SK-10' en sus datos. null si la referencia no existe en maestros
 * o el formato no cuadra. La talla debe ser una de la referencia.
 */
export function parseSku(sku: Sku, maestros: Maestros): Omit<LineaSku, 'cantidad'> | null { void sku; void maestros; return pendiente() }

/** Precio de lista por unidad: SEGUNDA → precioSegunda (sin definir → precioMayor); PRIMERA → precioMayor o precioDetal. */
export function precioLista(ref: Referencia, calidad: 'PRIMERA' | 'SEGUNDA', tipoPrecio: 'MAYOR' | 'DETAL'): number {
  void ref; void calidad; void tipoPrecio; return pendiente()
}

/**
 * Regla del precio por mayor sobre lo que LLEVA (solo cantidades > 0; primera y segunda cuentan):
 * MAYOR si suma ≥ MIN_PRENDAS_MAYOR prendas, o si trae al menos una curva completa de una referencia
 * (≥ 1 prenda de CADA talla de la referencia, cualquier tono). `motivo` en palabras para la pantalla:
 * '7 prendas', 'Curva completa de Chaqueta Flecos (S-M-L-XL)', 'Faltan 2 prendas para precio por mayor'.
 */
export function reglaPrecioMayor(lineas: Pick<LineaVenta, 'referenciaCod' | 'talla' | 'cantidad'>[], maestros: Maestros): {
  mayor: boolean; motivo: string; faltan: number
} { void lineas; void maestros; return pendiente() }

/** Σ cantidad × precio (con signo). */
export function totalVenta(lineas: Pick<LineaVenta, 'cantidad' | 'precio'>[]): number { void lineas; return pendiente() }

/**
 * Valida una venta:
 * - caja existente y activa, bodega = la de la caja, fecha, vendedor, al menos una línea, cantidades ≠ 0 enteras;
 * - SKU que exista (parseSku) y precios ≥ 0 enteros; precio ≤ precioLista no se exige (puede subir) pero sí ≥ 0;
 * - `total` = totalVenta; Σ pagos = total; pagos ≠ 0; medios válidos;
 * - CREDITO: cliente con `credito`, activo, y (debe actual + crédito de esta venta) ≤ cupo (con `saldo` del cliente);
 * - devolución (cantidad < 0): `reingresa` definido;
 * - `tipoPrecio` MAYOR sin cumplir la regla solo con `mayorManual`.
 * `saldo` = cartera actual del cliente (sin esta venta) si tiene crédito.
 */
export function validarVenta(v: NuevaVenta, maestros: Maestros, cliente?: Cliente, saldo?: SaldoCliente): ErrorValidacion[] {
  void v; void maestros; void cliente; void saldo; return pendiente()
}

/** Siguiente consecutivo de ventas de la caja = max(contador del celular, mayor guardado) + 1 y su código 'M1-0001'. */
export function siguienteCodigoVenta(caja: Pick<Caja, 'prefijo'>, contadorLocal: number, ultimoGuardado: number): {
  consecutivo: number; codigo: string
} { void caja; void contadorLocal; void ultimoGuardado; return pendiente() }

/** Igual para traslados: 'BD-T001'. */
export function siguienteCodigoTraslado(caja: Pick<Caja, 'prefijo'>, contadorLocal: number, ultimoGuardado: number): {
  consecutivo: number; codigo: string
} { void caja; void contadorLocal; void ultimoGuardado; return pendiente() }

/**
 * Texto del recibo para WhatsApp (natural, sin rebuscar): DF Jeans, código y fecha, cada línea
 * 'Skinny 10 Negro x2 · $84.000', devoluciones aparte, total, cómo pagó (y vueltas si hubo efectivo recibido),
 * si quedó a crédito: lo que debe ahora. Sin datos privados de otros clientes.
 */
export function reciboTexto(v: Venta, maestros: Maestros, cliente?: Cliente, saldoDespues?: SaldoCliente): string {
  void v; void maestros; void cliente; void saldoDespues; return pendiente()
}

/** Link wa.me con el recibo (si el cliente tiene teléfono; si no, link para escoger contacto). */
export function linkWhatsapp(texto: string, telefono?: string): string { void texto; void telefono; return pendiente() }

/** Ventas que cuentan (no anuladas). */
export function ventasVigentes(ventas: Venta[]): Venta[] { return ventas.filter((v) => !v.anulada) }

/** Ventas por día y sitio en un rango (vigentes): prendas netas, valor, por medio. Orden: fecha desc, sitio. */
export function ventasPorDia(ventas: Venta[], desde: Fecha, hasta: Fecha): {
  fecha: Fecha; bodega: string; ventas: number; prendas: number; valor: number; porMedio: Record<string, number>
}[] { void ventas; void desde; void hasta; return pendiente() }

/** Más vendidos en un rango (prendas netas > 0) agrupando por `por`. Orden: prendas desc. */
export function masVendidos(ventas: Venta[], desde: Fecha, hasta: Fecha, por: 'REFERENCIA' | 'SKU' | 'TALLA' | 'TONO'): {
  clave: string; referenciaCod?: string; prendas: number; valor: number
}[] { void ventas; void desde; void hasta; void por; return pendiente() }
