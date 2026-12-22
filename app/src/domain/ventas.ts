/**
 * Punto de venta (v4): SKU → prenda, precios (mayor / detal / segunda), regla del precio por mayor,
 * validación de la venta, consecutivos de caja, recibo por WhatsApp y reportes de ventas.
 * Las firmas son el contrato con la UI y los repos.
 */
import type {
  Caja, Cliente, ErrorValidacion, Fecha, LineaSku, LineaVenta, Maestros, MedioPago, NuevaVenta, Referencia,
  SaldoCliente, Sku, Venta,
} from './types'
import { BODEGAS, MEDIOS_PAGO, MIN_PRENDAS_MAYOR } from './types'
import { esFecha, num, plural } from './motor'
import { normalizarTelefono } from './cartera'

// ---------- Formato ----------

/** Plata en pesos como se escribe en Colombia: 84000 → '$84.000', -42000 → '-$42.000'. */
export function pesos(v: number): string {
  const n = Math.round(num(v))
  const abs = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${n < 0 ? '-' : ''}$${abs}`
}

/** 'YYYY-MM-DD' → 'DD/MM/YYYY'. */
function fechaCorta(f: Fecha): string {
  const [a, m, d] = (f ?? '').slice(0, 10).split('-')
  return a && m && d ? `${d}/${m}/${a}` : f
}

/** Nombre del medio de pago para mostrar. */
export const NOMBRE_MEDIO: Record<MedioPago, string> = {
  EFECTIVO: 'Efectivo',
  NEQUI: 'Nequi',
  DAVIPLATA: 'Daviplata',
  LLAVE: 'Llave',
  CREDITO: 'Crédito',
}

// ---------- SKU y precios ----------

/**
 * Parte un SKU 'PT-SK-10-NG' / 'PT-SK-10-NG-2DA' / 'PT-SK-10' en sus datos. null si la referencia no existe en maestros
 * o el formato no cuadra. La talla debe ser una de la referencia.
 */
export function parseSku(sku: Sku, maestros: Maestros): Omit<LineaSku, 'cantidad'> | null {
  if (typeof sku !== 'string') return null
  const partes = sku.trim().toUpperCase().split('-')
  if (partes.length < 3 || partes.some((p) => !p)) return null
  let calidad: 'PRIMERA' | 'SEGUNDA' = 'PRIMERA'
  if (partes[partes.length - 1] === '2DA') {
    calidad = 'SEGUNDA'
    partes.pop()
  }
  if (partes.length < 3) return null
  const [cat, refCod, talla, ...resto] = partes
  const ref = maestros.referencias.find((r) => r.cod.toUpperCase() === refCod && r.categoria.toUpperCase() === cat)
  if (!ref) return null
  const tallaRef = ref.tallas.find((t) => t.toUpperCase() === talla)
  if (!tallaRef) return null
  const tono = resto.join('-')
  const partesSku = [ref.categoria, ref.cod, tallaRef]
  if (tono) partesSku.push(tono)
  if (calidad === 'SEGUNDA') partesSku.push('2DA')
  return { sku: partesSku.join('-'), referenciaCod: ref.cod, talla: tallaRef, tono, calidad }
}

/** Precio de lista por unidad: SEGUNDA → precioSegunda (sin definir → precioMayor); PRIMERA → precioMayor o precioDetal. */
export function precioLista(ref: Referencia, calidad: 'PRIMERA' | 'SEGUNDA', tipoPrecio: 'MAYOR' | 'DETAL'): number {
  if (calidad === 'SEGUNDA') return num(ref.precioSegunda) > 0 ? num(ref.precioSegunda) : num(ref.precioMayor)
  return tipoPrecio === 'MAYOR' ? num(ref.precioMayor) : num(ref.precioDetal)
}

/** true si la referencia no tiene precio de segunda (la caja avisa que se está cobrando a precio por mayor). */
export function faltaPrecioSegunda(ref: Referencia): boolean {
  return !(num(ref.precioSegunda) > 0)
}

/**
 * Regla del precio por mayor sobre lo que LLEVA (solo cantidades > 0; primera y segunda cuentan):
 * MAYOR si suma ≥ MIN_PRENDAS_MAYOR prendas, o si trae al menos una curva completa de una referencia
 * (≥ 1 prenda de CADA talla de la referencia, cualquier tono). `motivo` en palabras para la pantalla:
 * '7 prendas', 'Curva completa de Chaqueta Flecos (S-M-L-XL)', 'Faltan 2 prendas para precio por mayor'.
 */
export function reglaPrecioMayor(lineas: Pick<LineaVenta, 'referenciaCod' | 'talla' | 'cantidad'>[], maestros: Maestros): {
  mayor: boolean; motivo: string; faltan: number
} {
  let prendas = 0
  const tallasPorRef = new Map<string, Set<string>>()
  for (const l of lineas ?? []) {
    const q = num(l.cantidad)
    if (q <= 0) continue
    prendas += q
    const set = tallasPorRef.get(l.referenciaCod) ?? new Set<string>()
    set.add(l.talla)
    tallasPorRef.set(l.referenciaCod, set)
  }
  if (prendas >= MIN_PRENDAS_MAYOR) return { mayor: true, motivo: `${prendas} prendas`, faltan: 0 }
  for (const [cod, tallas] of tallasPorRef) {
    const ref = maestros.referencias.find((r) => r.cod === cod)
    if (ref && ref.tallas.length > 0 && ref.tallas.every((t) => tallas.has(t))) {
      return { mayor: true, motivo: `Curva completa de ${ref.nombre} (${ref.tallas.join('-')})`, faltan: 0 }
    }
  }
  const faltan = MIN_PRENDAS_MAYOR - prendas
  return {
    mayor: false,
    motivo: `${plural(faltan, 'Falta', 'Faltan')} ${faltan} ${plural(faltan, 'prenda', 'prendas')} para precio por mayor`,
    faltan,
  }
}

/**
 * Cambio de una venta por mayor: si la venta original fue a precio por mayor y se lleva la misma cantidad o menos de lo
 * que devuelve, lo que se lleva también va por mayor (cambiar una talla no lo pasa a precio detal).
 */
export function cambioPorMayor(lineas: Pick<LineaVenta, 'cantidad'>[], origen?: Pick<Venta, 'tipoPrecio'>): boolean {
  if (origen?.tipoPrecio !== 'MAYOR') return false
  let lleva = 0
  let devuelve = 0
  for (const l of lineas ?? []) {
    if (num(l.cantidad) > 0) lleva += num(l.cantidad)
    else devuelve -= num(l.cantidad)
  }
  return lleva > 0 && lleva <= devuelve
}

/** Lo que todavía se puede devolver de una venta por SKU: lo que llevó − lo que ya devolvió en otras ventas vigentes. */
export function porDevolver(origen: Venta, ventas: Venta[], sinContar?: string): Map<Sku, { cantidad: number; precio: number }> {
  const m = new Map<Sku, { cantidad: number; precio: number }>()
  for (const l of origen.lineas) {
    if (l.cantidad <= 0) continue
    const f = m.get(l.sku)
    m.set(l.sku, { cantidad: (f?.cantidad ?? 0) + l.cantidad, precio: Math.max(f?.precio ?? 0, l.precio) })
  }
  for (const v of ventas) {
    if (v.ventaOrigenId !== origen.id || v.anulada || v.id === sinContar) continue
    for (const l of v.lineas) {
      const f = m.get(l.sku)
      if (f && l.cantidad < 0) f.cantidad += l.cantidad
    }
  }
  return m
}

/** Revisa lo devuelto contra la venta original: que la haya llevado, que no devuelva de más y a lo que pagó. */
export function revisarDevolucion(lineas: LineaVenta[], origen: Venta, ventas: Venta[], sinContar?: string): string[] {
  const dev = (lineas ?? []).filter((l) => l.cantidad < 0)
  if (!dev.length) return []
  if (origen.anulada) return [`La venta ${origen.codigo} está anulada: no se le puede devolver.`]
  const quedan = porDevolver(origen, ventas, sinContar)
  const pedidas = new Map<Sku, number>()
  const errores: string[] = []
  for (const l of dev) {
    pedidas.set(l.sku, (pedidas.get(l.sku) ?? 0) - l.cantidad)
    const q = quedan.get(l.sku)
    if (q && l.precio > q.precio) errores.push(`${l.sku} se devuelve máximo a lo que pagó: ${pesos(q.precio)}.`)
  }
  for (const [sku, n] of pedidas) {
    const q = quedan.get(sku)
    if (!q) errores.push(`${sku} no venía en la venta ${origen.codigo}.`)
    else if (n > q.cantidad) {
      errores.push(q.cantidad > 0
        ? `De ${sku} solo se pueden devolver ${q.cantidad} de la venta ${origen.codigo}.`
        : `${sku} de la venta ${origen.codigo} ya se devolvió.`)
    }
  }
  return errores
}

/** Σ cantidad × precio (con signo). */
export function totalVenta(lineas: Pick<LineaVenta, 'cantidad' | 'precio'>[]): number {
  return (lineas ?? []).reduce((t, l) => t + num(l.cantidad) * num(l.precio), 0)
}

/** Código de una venta: 'M1-0001' (después de 9999 sigue 'M1-10000'). */
export function codigoVenta(prefijo: string, consecutivo: number): string {
  return `${prefijo}-${String(consecutivo).padStart(4, '0')}`
}

/** Código de un traslado: 'BD-T001' (después de 999 sigue 'BD-T1000'). */
export function codigoTraslado(prefijo: string, consecutivo: number): string {
  return `${prefijo}-T${String(consecutivo).padStart(3, '0')}`
}

const esEntero = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n)

/**
 * Valida una venta:
 * - caja existente y activa, bodega = la de la caja, fecha, vendedor, al menos una línea, cantidades ≠ 0 enteras;
 * - SKU que exista (parseSku) y precios ≥ 0 enteros; precio ≤ precioLista no se exige (puede subir) pero sí ≥ 0;
 * - `total` = totalVenta; Σ pagos = total; pagos ≠ 0; medios válidos;
 * - CREDITO: cliente con `credito`, activo, y (debe actual + crédito de esta venta) ≤ cupo (con `saldo` del cliente);
 * - devolución (cantidad < 0): `reingresa` definido;
 * - `tipoPrecio` MAYOR sin cumplir la regla solo con `mayorManual`.
 * `saldo` = cartera actual del cliente (sin esta venta) si tiene crédito.
 * `opciones.sinCambiarPrecio` (vendedora, dic 2026: "sin rebaja, el precio solo lo cambia el admin"): lo que lleva va
 * exactamente al precio de lista y no puede marcar el precio por mayor a mano; una devolución no puede ir por encima
 * del precio de lista y, sin la venta original, tampoco por encima del precio por mayor.
 * `opciones.origen` (la venta original de un cambio o devolución) y `opciones.ventas` (las demás, para saber qué ya
 * devolvió): no se devuelve lo que no llevó, ni dos veces, ni por más de lo que pagó (`revisarDevolucion`).
 */
export function validarVenta(
  v: NuevaVenta, maestros: Maestros, cliente?: Cliente, saldo?: SaldoCliente,
  opciones?: { sinCambiarPrecio?: boolean; origen?: Venta; ventas?: Venta[] },
): ErrorValidacion[] {
  const errores: ErrorValidacion[] = []
  const err = (campo: string, mensaje: string) => { errores.push({ campo, mensaje }) }

  if (!v.id) err('id', 'La venta no tiene identificador: vuelve a intentarlo desde la caja.')

  // Caja y sitio
  const caja = (maestros.cajas ?? []).find((c) => c.prefijo === v.cajaPrefijo)
  if (!v.cajaPrefijo) err('cajaPrefijo', 'Este celular no está registrado como caja.')
  else if (!caja) err('cajaPrefijo', `La caja ${v.cajaPrefijo} no está registrada.`)
  else {
    if (!caja.activo) err('cajaPrefijo', `La caja ${caja.prefijo} está desactivada: no puede vender.`)
    if (v.bodega !== caja.bodega) {
      const nombre = BODEGAS.find((b) => b.id === caja.bodega)?.nombre ?? caja.bodega
      err('bodega', `La caja ${caja.prefijo} vende en ${nombre}: la venta debe salir de ahí.`)
    }
    if (!esEntero(v.consecutivo) || v.consecutivo < 1) err('consecutivo', 'El consecutivo de la venta no es válido.')
    else if (v.codigo !== codigoVenta(caja.prefijo, v.consecutivo)) {
      err('codigo', `El código de la venta debería ser ${codigoVenta(caja.prefijo, v.consecutivo)}.`)
    }
  }
  if (!esFecha(v.fecha)) err('fecha', 'La fecha de la venta no es válida (AAAA-MM-DD).')
  if (!v.vendedor?.trim()) err('vendedor', 'Falta quién hizo la venta.')

  // Líneas
  const lineas = v.lineas ?? []
  if (lineas.length === 0) err('lineas', 'La venta no tiene prendas.')
  lineas.forEach((l, i) => {
    const campo = `lineas.${i}`
    const p = parseSku(l.sku, maestros)
    if (!p) {
      err(campo, `El código ${l.sku || '(vacío)'} no es una prenda del catálogo.`)
    } else if (p.referenciaCod !== l.referenciaCod || p.talla !== l.talla || p.tono !== (l.tono ?? '') || p.calidad !== l.calidad) {
      err(campo, `Los datos de la línea no cuadran con el código ${l.sku}.`)
    }
    if (!esEntero(l.cantidad) || l.cantidad === 0) err(campo, `La cantidad de ${l.sku} debe ser un número entero distinto de 0.`)
    if (!esEntero(l.precio) || l.precio < 0) err(campo, `El precio de ${l.sku} debe ser un valor en pesos sin decimales, de 0 o más.`)
    if (!esEntero(l.precioLista) || l.precioLista < 0) err(campo, `El precio de lista de ${l.sku} no es válido.`)
    if (num(l.cantidad) < 0 && typeof l.reingresa !== 'boolean') {
      err(campo, `Indica si la prenda devuelta ${l.sku} vuelve buena al inventario o viene con defecto.`)
    }
    if (opciones?.sinCambiarPrecio && num(l.cantidad) > 0 && l.precio !== l.precioLista) {
      err(campo, `El precio de ${l.sku} debe ser el de lista (${pesos(l.precioLista)}): solo un administrador lo cambia.`)
    }
  })
  if (opciones?.sinCambiarPrecio) {
    lineas.forEach((l, i) => {
      if (num(l.cantidad) < 0 && l.precio > l.precioLista) {
        err(`lineas.${i}`, `La devolución de ${l.sku} no puede pasar de ${pesos(l.precioLista)}.`)
      }
      const ref = maestros.referencias.find((r) => r.cod === l.referenciaCod)
      if (num(l.cantidad) < 0 && !v.ventaOrigenId && ref && l.precio > precioLista(ref, l.calidad, 'MAYOR')) {
        err(`lineas.${i}`, `Sin la venta original, ${l.sku} se recibe a precio por mayor (${pesos(precioLista(ref, l.calidad, 'MAYOR'))}): solo un administrador lo cambia.`)
      }
    })
  }
  if (opciones?.origen) {
    for (const mensaje of revisarDevolucion(lineas, opciones.origen, opciones.ventas ?? [], v.id)) err('lineas', mensaje)
  }
  if (opciones?.sinCambiarPrecio && v.mayorManual) {
    err('tipoPrecio', 'Solo un administrador puede cobrar al por mayor una venta que no llega a 5 prendas o a una curva.')
  }

  // Precio por mayor
  if (v.tipoPrecio !== 'MAYOR' && v.tipoPrecio !== 'DETAL') err('tipoPrecio', 'Escoge si la venta va a precio por mayor o al detal.')
  if (v.tipoPrecio === 'MAYOR' && !v.mayorManual) {
    const regla = reglaPrecioMayor(lineas, maestros)
    if (!regla.mayor && !cambioPorMayor(lineas, opciones?.origen)) {
      err('tipoPrecio', `Esta venta no llega a precio por mayor (${regla.motivo.toLowerCase()}). Si el administrador lo autorizó, márcalo a mano.`)
    }
  }

  // Total
  const total = totalVenta(lineas)
  if (v.total !== total) err('total', `El total no cuadra: las prendas suman ${pesos(total)}.`)

  // Pagos
  const pagos = v.pagos ?? []
  pagos.forEach((p, i) => {
    if (!MEDIOS_PAGO.includes(p.medio)) err(`pagos.${i}`, `El medio de pago ${String(p.medio)} no existe.`)
    if (!esEntero(p.valor) || p.valor === 0) err(`pagos.${i}`, 'Cada pago debe ser un valor en pesos sin decimales y distinto de 0.')
  })
  const pagado = pagos.reduce((t, p) => t + num(p.valor), 0)
  if (pagado !== total) {
    if (total >= 0 && pagado < total) err('pagos', `Faltan ${pesos(total - pagado)} por pagar.`)
    else if (total >= 0) err('pagos', `Los pagos suman ${pesos(pagado - total)} de más: las vueltas no se anotan como pago.`)
    else if (pagado > total) err('pagos', `Faltan ${pesos(pagado - total)} por devolverle al cliente.`)
    else err('pagos', `Se le está devolviendo ${pesos(total - pagado)} de más al cliente.`)
  }
  const efectivo = pagos.filter((p) => p.medio === 'EFECTIVO').reduce((t, p) => t + num(p.valor), 0)
  if (v.efectivoRecibido !== undefined) {
    if (!esEntero(v.efectivoRecibido) || v.efectivoRecibido < 0) err('efectivoRecibido', 'El efectivo recibido debe ser un valor en pesos sin decimales.')
    else if (v.efectivoRecibido < efectivo) err('efectivoRecibido', `El efectivo recibido no alcanza: faltan ${pesos(efectivo - v.efectivoRecibido)}.`)
  }

  // Cliente y crédito
  if (cliente && v.clienteId && cliente.id !== v.clienteId) err('clienteId', 'El cliente no cuadra con el de la venta.')
  const fiado = pagos.filter((p) => p.medio === 'CREDITO').reduce((t, p) => t + num(p.valor), 0)
  const tieneCredito = pagos.some((p) => p.medio === 'CREDITO')
  if (tieneCredito) {
    if (!v.clienteId || !cliente) err('clienteId', 'Para fiar hay que escoger el cliente.')
    else if (!cliente.activo) err('clienteId', `${cliente.nombre} está inactivo: no se le puede fiar.`)
    else if (fiado > 0) {
      if (!cliente.credito) err('pagos', 'Este cliente no tiene crédito autorizado.')
      else {
        const debe = num(saldo?.debe)
        const cupo = num(cliente.credito.cupo)
        if (debe + fiado > cupo) {
          const puede = cupo - debe
          err('pagos', puede > 0
            ? `Se pasa del cupo: debe ${pesos(debe)} y el cupo es ${pesos(cupo)}. Se le pueden fiar hasta ${pesos(puede)}.`
            : `Se pasa del cupo: debe ${pesos(debe)} y el cupo es ${pesos(cupo)}. No le queda cupo para fiar.`)
        }
      }
    }
  }

  return errores
}

/** Siguiente consecutivo de ventas de la caja = max(contador del celular, mayor guardado) + 1 y su código 'M1-0001'. */
export function siguienteCodigoVenta(caja: Pick<Caja, 'prefijo'>, contadorLocal: number, ultimoGuardado: number): {
  consecutivo: number; codigo: string
} {
  const consecutivo = Math.max(0, Math.floor(num(contadorLocal)), Math.floor(num(ultimoGuardado))) + 1
  return { consecutivo, codigo: codigoVenta(caja.prefijo, consecutivo) }
}

/** Igual para traslados: 'BD-T001'. */
export function siguienteCodigoTraslado(caja: Pick<Caja, 'prefijo'>, contadorLocal: number, ultimoGuardado: number): {
  consecutivo: number; codigo: string
} {
  const consecutivo = Math.max(0, Math.floor(num(contadorLocal)), Math.floor(num(ultimoGuardado))) + 1
  return { consecutivo, codigo: codigoTraslado(caja.prefijo, consecutivo) }
}

// ---------- Recibo ----------

/** 'Skinny talla 10 Negro' (+ ' (segunda)'). */
export function nombreLinea(l: Pick<LineaVenta, 'referenciaCod' | 'talla' | 'tono' | 'calidad'>, maestros: Maestros): string {
  const ref = maestros.referencias.find((r) => r.cod === l.referenciaCod)?.nombre ?? l.referenciaCod
  const tono = l.tono ? maestros.tonos.find((t) => t.cod === l.tono)?.nombre ?? l.tono : ''
  return `${ref} talla ${l.talla}${tono ? ` ${tono}` : ''}${l.calidad === 'SEGUNDA' ? ' (segunda)' : ''}`
}

/**
 * Texto del recibo para WhatsApp (natural, sin rebuscar): DF Jeans, código y fecha, cada línea
 * 'Skinny talla 10 Negro x2 — $84.000', devoluciones aparte, total, cómo pagó (y vueltas si hubo efectivo recibido),
 * si quedó a crédito: lo que debe ahora. Sin datos privados de otros clientes.
 */
export function reciboTexto(v: Venta, maestros: Maestros, cliente?: Cliente, saldoDespues?: SaldoCliente): string {
  const r: string[] = []
  r.push('*DF Jeans*')
  r.push(`Recibo ${v.codigo} · ${fechaCorta(v.fecha)}`)
  if (cliente?.nombre) r.push(`Cliente: ${cliente.nombre}`)
  if (v.anulada) r.push('*Esta venta fue anulada.*')

  const lleva = v.lineas.filter((l) => l.cantidad > 0)
  const devuelve = v.lineas.filter((l) => l.cantidad < 0)
  const linea = (l: LineaVenta) => `${nombreLinea(l, maestros)} x${Math.abs(l.cantidad)} — ${pesos(Math.abs(l.cantidad) * l.precio)}`
  if (lleva.length) {
    r.push('')
    if (devuelve.length) r.push('Lleva:')
    for (const l of lleva) r.push(linea(l))
  }
  if (devuelve.length) {
    r.push('')
    r.push('Devuelve:')
    for (const l of devuelve) r.push(linea(l))
  }

  r.push('')
  const prendas = lleva.reduce((t, l) => t + l.cantidad, 0)
  if (prendas > 0) r.push(`${prendas} ${plural(prendas, 'prenda', 'prendas')}${v.tipoPrecio === 'MAYOR' ? ' a precio por mayor' : ''}`)
  if (v.total >= 0) r.push(`*Total: ${pesos(v.total)}*`)
  else r.push(`*Le devolvimos: ${pesos(-v.total)}*`)

  const recibidos = v.pagos.filter((p) => p.valor > 0)
  const devueltos = v.pagos.filter((p) => p.valor < 0)
  const nombrePago = (m: MedioPago) => (m === 'CREDITO' ? 'Fiado' : NOMBRE_MEDIO[m] ?? m)
  if (recibidos.length === 1 && recibidos[0].medio !== 'CREDITO') r.push(`Pagó con ${NOMBRE_MEDIO[recibidos[0].medio] ?? recibidos[0].medio}`)
  else if (recibidos.length) r.push(`Pagó: ${recibidos.map((p) => `${nombrePago(p.medio)} ${pesos(p.valor)}`).join(', ')}`)
  for (const p of devueltos) {
    r.push(p.medio === 'CREDITO'
      ? `Se le descontó ${pesos(-p.valor)} de su cuenta`
      : `Se le devolvió ${pesos(-p.valor)} por ${NOMBRE_MEDIO[p.medio] ?? p.medio}`)
  }
  const efectivo = v.pagos.filter((p) => p.medio === 'EFECTIVO').reduce((t, p) => t + p.valor, 0)
  if (v.efectivoRecibido !== undefined && efectivo > 0 && v.efectivoRecibido > efectivo) {
    r.push(`Recibimos ${pesos(v.efectivoRecibido)} en efectivo, sus vueltas: ${pesos(v.efectivoRecibido - efectivo)}`)
  }
  const fiado = v.pagos.filter((p) => p.medio === 'CREDITO').reduce((t, p) => t + p.valor, 0)
  if (fiado > 0) r.push(`Quedó fiado: ${pesos(fiado)}`)
  if (saldoDespues && (fiado !== 0 || saldoDespues.debe !== 0)) {
    if (saldoDespues.debe > 0) {
      const vence = saldoDespues.pendientes[0]?.vence
      r.push(`Su saldo pendiente con nosotros: ${pesos(saldoDespues.debe)}${vence ? ` (lo más viejo vence el ${fechaCorta(vence)})` : ''}`)
    } else if (saldoDespues.debe < 0) r.push(`Tiene a favor: ${pesos(-saldoDespues.debe)}`)
    else r.push('Está a paz y salvo.')
  }

  r.push('')
  r.push('¡Gracias por su compra!')
  return r.join('\n')
}

/** Link wa.me con el recibo (si el cliente tiene teléfono; si no, link para escoger contacto). */
export function linkWhatsapp(texto: string, telefono?: string): string {
  const tel = telefono ? normalizarTelefono(telefono) : null
  return `https://wa.me/${tel ?? ''}?text=${encodeURIComponent(texto ?? '')}`
}

// ---------- Reportes ----------

/** Ventas que cuentan (no anuladas). */
export function ventasVigentes(ventas: Venta[]): Venta[] { return ventas.filter((v) => !v.anulada) }

function enRangoFecha(f: Fecha, desde: Fecha, hasta: Fecha): boolean {
  const d = (f ?? '').slice(0, 10)
  return (!desde || d >= desde) && (!hasta || d <= hasta)
}

const idxBodega = (b: string) => {
  const i = BODEGAS.findIndex((x) => x.id === b)
  return i < 0 ? Number.MAX_SAFE_INTEGER : i
}

/** Ventas por día y sitio en un rango (vigentes): prendas netas, valor, por medio. Orden: fecha desc, sitio. */
export function ventasPorDia(ventas: Venta[], desde: Fecha, hasta: Fecha): {
  fecha: Fecha; bodega: string; ventas: number; prendas: number; valor: number; porMedio: Record<string, number>
}[] {
  type Fila = { fecha: Fecha; bodega: string; ventas: number; prendas: number; valor: number; porMedio: Record<string, number> }
  const filas = new Map<string, Fila>()
  for (const v of ventasVigentes(ventas)) {
    if (!enRangoFecha(v.fecha, desde, hasta)) continue
    const k = `${v.fecha}#${v.bodega}`
    let f = filas.get(k)
    if (!f) {
      f = { fecha: v.fecha, bodega: v.bodega, ventas: 0, prendas: 0, valor: 0, porMedio: {} }
      filas.set(k, f)
    }
    f.ventas++
    f.prendas += v.lineas.reduce((t, l) => t + num(l.cantidad), 0)
    f.valor += num(v.total)
    for (const p of v.pagos) f.porMedio[p.medio] = (f.porMedio[p.medio] ?? 0) + num(p.valor)
  }
  return [...filas.values()].sort(
    (a, b) => b.fecha.localeCompare(a.fecha) || idxBodega(a.bodega) - idxBodega(b.bodega) || a.bodega.localeCompare(b.bodega),
  )
}

/** Más vendidos en un rango (prendas netas > 0) agrupando por `por`. Orden: prendas desc. */
export function masVendidos(ventas: Venta[], desde: Fecha, hasta: Fecha, por: 'REFERENCIA' | 'SKU' | 'TALLA' | 'TONO'): {
  clave: string; referenciaCod?: string; prendas: number; valor: number
}[] {
  type Fila = { clave: string; referenciaCod?: string; prendas: number; valor: number }
  const filas = new Map<string, Fila>()
  for (const v of ventasVigentes(ventas)) {
    if (!enRangoFecha(v.fecha, desde, hasta)) continue
    for (const l of v.lineas) {
      const clave = por === 'REFERENCIA' ? l.referenciaCod : por === 'SKU' ? l.sku : por === 'TALLA' ? l.talla : l.tono ?? ''
      let f = filas.get(clave)
      if (!f) {
        f = { clave, prendas: 0, valor: 0 }
        if (por === 'REFERENCIA' || por === 'SKU') f.referenciaCod = l.referenciaCod
        filas.set(clave, f)
      }
      f.prendas += num(l.cantidad)
      f.valor += num(l.cantidad) * num(l.precio)
    }
  }
  return [...filas.values()]
    .filter((f) => f.prendas > 0)
    .sort((a, b) => b.prendas - a.prendas || b.valor - a.valor || a.clave.localeCompare(b.clave))
}
