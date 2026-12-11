import type {
  ErrorValidacion, InspeccionCalidad, Maestros, NuevaInspeccion, NuevaOrdenCorte, NuevaRemision,
  NuevoIngreso, OrdenCorte, Remision, IngresoBodega, Proceso,
} from './types'
import { PROCESOS, TERCERO_DE_PROCESO } from './types'
import {
  NOMBRE_PROCESO, NOMBRE_TIPO_TERCERO, claveCalidad, claveLinea, conteoIngresos,
  conteoInspecciones, cuentasDeOrden, disponiblePara, enPoderCuenta, esEnteroNoNegativo, esFecha,
  etiquetaClave, exigeTono, granularidadCuenta, granularidadDisponible, llegadoACalidad, nombreTono, num,
  partesClaveCalidad, plural, sumar, type Conteo,
} from './motor'

function nuevaLista() {
  const errores: ErrorValidacion[] = []
  const err = (campo: string, mensaje: string) => {
    errores.push({ campo, mensaje })
  }
  return { errores, err }
}

function textoRuta(ruta: Proceso[]): string {
  return ruta.map((p) => NOMBRE_PROCESO[p] ?? p).join(' → ')
}

function etiquetaCalidad(k: string): string {
  const { talla, tono } = partesClaveCalidad(k)
  return tono ? `Talla ${talla} tono ${tono}` : `Talla ${talla}`
}

function avisoAnulada(orden: OrdenCorte, err: (c: string, m: string) => void) {
  if (orden.anulada) {
    err('ordenCorteId', `La orden ${orden.codigoSatelite} está anulada: no se le pueden registrar movimientos.`)
  }
}

/** Reglas de la orden de corte: satélite activo de tipo SATELITE, referencia y tallas válidas, cantidades > 0, etc. */
export function validarOrdenCorte(input: NuevaOrdenCorte, maestros: Maestros): ErrorValidacion[] {
  const { errores, err } = nuevaLista()

  // Satélite
  if (!input.sateliteId) err('sateliteId', 'Elige el satélite que va a confeccionar el corte.')
  else {
    const sat = maestros.terceros.find((t) => t.id === input.sateliteId)
    if (!sat) err('sateliteId', 'El satélite elegido no existe en los maestros.')
    else if (sat.tipo !== 'SATELITE') err('sateliteId', `${sat.nombre} no es un satélite: elige un taller de confección.`)
    else {
      if (!sat.activo) err('sateliteId', `El satélite ${sat.nombre} está inactivo: no se le pueden asignar cortes.`)
      if (!sat.prefijo) err('sateliteId', `El satélite ${sat.nombre} no tiene prefijo: asígnale uno en Maestros antes de cortar.`)
    }
  }

  // Fecha
  if (!esFecha(input.fecha)) err('fecha', 'Escribe una fecha válida para la orden (AAAA-MM-DD).')
  if (input.fechaCorte && !esFecha(input.fechaCorte)) err('fechaCorte', 'La fecha de corte no es válida (AAAA-MM-DD).')

  // Referencia
  const ref = maestros.referencias.find((r) => r.cod === input.referenciaCod)
  if (!input.referenciaCod) err('referenciaCod', 'Elige la referencia que se va a cortar.')
  else if (!ref) err('referenciaCod', `La referencia ${input.referenciaCod} no existe en el catálogo.`)
  else if (!ref.activo) err('referenciaCod', `La referencia ${ref.nombre} (${ref.cod}) está inactiva: no se puede cortar.`)

  // Curva (por talla)
  let total = 0
  const curva = input.curva && typeof input.curva === 'object' ? input.curva : {}
  for (const [talla, q] of Object.entries(curva)) {
    if (!esEnteroNoNegativo(q)) {
      err(`curva.${talla}`, `Talla ${talla}: la cantidad debe ser un número entero de 0 o más.`)
      continue
    }
    if (q > 0 && ref && !ref.tallas.includes(talla)) {
      err(`curva.${talla}`, `La talla ${talla} no existe en ${ref.nombre} (tallas: ${ref.tallas.join(', ')}).`)
    }
    total += q
  }
  if (total === 0) err('curva', 'La orden no tiene prendas: escribe al menos una cantidad mayor que 0 en la curva.')

  // Tela (opcional; si viene debe existir)
  if (input.unidadTela !== 'm' && input.unidadTela !== 'kg') err('unidadTela', 'La tela usada se anota en metros (m) o kilos (kg).')
  if (input.telaUsada !== undefined && input.telaUsada !== null) {
    const v = input.telaUsada
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) err('telaUsada', 'Tela usada: debe ser un número de 0 o más.')
  }
  if (input.telaId) {
    const tela = maestros.telas.find((t) => t.id === input.telaId)
    if (!tela) err('telaId', 'La tela elegida no existe en los maestros.')
    else if (!tela.activo) err('telaId', `La tela ${tela.nombre} está inactiva.`)
  }
  ;(input.consumoTela ?? []).forEach((c, i) => {
    if (!c || !c.rolloId) err(`consumoTela[${i}].rolloId`, 'Elige el rollo del que salió la tela.')
    if (!c || typeof c.metros !== 'number' || !Number.isFinite(c.metros) || c.metros <= 0) {
      err(`consumoTela[${i}].metros`, 'Los metros sacados de cada rollo deben ser un número mayor que 0.')
    }
  })
  if ((input.consumoTela ?? []).length > 0 && !input.telaId) {
    err('telaId', 'Si descuentas tela de rollos, elige también la tela de la orden.')
  }

  // Ruta
  const ruta = input.ruta ?? []
  if (ruta.length === 0) err('ruta', 'La orden necesita una ruta de procesos (ej. confección → tintorería → acabados).')
  const vistos = new Set<string>()
  for (const p of ruta) {
    if (!PROCESOS.includes(p)) err('ruta', `El proceso "${p}" no existe.`)
    else if (vistos.has(p)) err('ruta', `El proceso ${NOMBRE_PROCESO[p]} está repetido en la ruta.`)
    vistos.add(p)
  }

  // Terceros planeados
  for (const [p, id] of Object.entries(input.tercerosPlaneados ?? {}) as [Proceso, string | undefined][]) {
    if (!id) continue
    const t = maestros.terceros.find((x) => x.id === id)
    if (!PROCESOS.includes(p)) {
      err(`tercerosPlaneados.${p}`, `El proceso "${p}" no existe.`)
      continue
    }
    if (!t) err(`tercerosPlaneados.${p}`, `El tercero planeado para ${NOMBRE_PROCESO[p]} no existe.`)
    else if (t.tipo !== TERCERO_DE_PROCESO[p]) {
      err(`tercerosPlaneados.${p}`, `${t.nombre} no puede hacer ${NOMBRE_PROCESO[p]}: debe ser ${NOMBRE_TIPO_TERCERO[TERCERO_DE_PROCESO[p]]}.`)
    } else if (!t.activo) err(`tercerosPlaneados.${p}`, `${t.nombre} está inactivo.`)
    else if (p === 'CONFECCION' && id !== input.sateliteId) {
      err('tercerosPlaneados.CONFECCION', 'La confección la hace el mismo satélite de la orden.')
    }
  }

  return errores
}

/**
 * Reglas de una remisión contra el estado actual del lote:
 * - el proceso está en la ruta del lote y el tercero es del tipo correcto;
 * - ENVIO: no se manda más de lo disponible (por talla, y por talla + tono después de tintorería)
 *   que salió del paso anterior; para CONFECCION el disponible es lo cortado;
 * - desde el ENVIO a TINTORERIA cada línea trae tono; el tono debe existir y, al enviar a tintorería,
 *   estar activo (cualquier tono activo sale de cualquier tela);
 * - RECIBO: no se recibe más de lo que ese tercero tiene en su poder (por talla, o talla + tono);
 * - cantidades enteras ≥ 0 y al menos una línea > 0.
 */
export function validarRemision(
  input: NuevaRemision,
  orden: OrdenCorte,
  remisiones: Remision[],
  maestros: Maestros,
): ErrorValidacion[] {
  const { errores, err } = nuevaLista()
  const codigo = orden.codigoSatelite
  const esEnvio = input.tipo === 'ENVIO'
  const verbo = esEnvio ? 'enviar' : 'recibir'

  avisoAnulada(orden, err)
  if (input.ordenCorteId !== orden.id) err('ordenCorteId', `Esta remisión no corresponde a la orden ${codigo}.`)
  if (input.tipo !== 'ENVIO' && input.tipo !== 'RECIBO') err('tipo', 'Indica si es un ENVÍO o un RECIBO.')
  if (!esFecha(input.fecha)) err('fecha', 'Escribe una fecha válida para el movimiento (AAAA-MM-DD).')
  if (esEnvio && input.fechaEstimadaRegreso) {
    if (!esFecha(input.fechaEstimadaRegreso)) err('fechaEstimadaRegreso', 'La fecha de regreso no es válida (AAAA-MM-DD).')
    else if (esFecha(input.fecha) && input.fechaEstimadaRegreso < input.fecha) {
      err('fechaEstimadaRegreso', 'La fecha de regreso no puede ser antes de la fecha de envío.')
    }
  }

  // Proceso y tercero
  const enRuta = orden.ruta.includes(input.proceso)
  if (!PROCESOS.includes(input.proceso)) err('proceso', `El proceso "${input.proceso}" no existe.`)
  else if (!enRuta) {
    err('proceso', `La orden ${codigo} no pasa por ${NOMBRE_PROCESO[input.proceso]} (su ruta es: ${textoRuta(orden.ruta)}).`)
  }

  const tercero = maestros.terceros.find((t) => t.id === input.terceroId)
  let terceroOk = false
  if (!input.terceroId) err('terceroId', `Elige a quién le vas a ${verbo}.`)
  else if (!tercero) err('terceroId', 'El tercero elegido no existe en los maestros.')
  else if (PROCESOS.includes(input.proceso)) {
    terceroOk = true
    const tipo = TERCERO_DE_PROCESO[input.proceso]
    if (tercero.tipo !== tipo) {
      terceroOk = false
      err('terceroId', `${tercero.nombre} no hace ${NOMBRE_PROCESO[input.proceso]}: ese proceso lo hace ${NOMBRE_TIPO_TERCERO[tipo]}.`)
    } else if (input.proceso === 'CONFECCION' && tercero.id !== orden.sateliteId) {
      terceroOk = false
      const sat = maestros.terceros.find((t) => t.id === orden.sateliteId)
      err(
        'terceroId',
        `La confección de ${codigo} es del satélite ${sat?.nombre ?? orden.sateliteId}: no se puede ${verbo} con ${tercero.nombre}. Si cambió de satélite, reasigna la orden.`,
      )
    }
    if (esEnvio && !tercero.activo) err('terceroId', `${tercero.nombre} está inactivo: no se le puede enviar.`)
  }

  // Líneas
  const ref = maestros.referencias.find((r) => r.cod === orden.referenciaCod)
  const lineas = Array.isArray(input.lineas) ? input.lineas : []
  const pideTono = enRuta && exigeTono(orden.ruta, input.proceso)
  let hayCantidad = false
  const validas: typeof lineas = []
  lineas.forEach((l, i) => {
    const campo = `lineas[${i}]`
    let ok = true
    const etq = `Talla ${l.talla}${l.tono ? ` ${nombreTono(l.tono, maestros.tonos)}` : ''}`
    if (!esEnteroNoNegativo(l.cantidad)) {
      ok = false
      err(`${campo}.cantidad`, `${etq}: la cantidad debe ser un número entero de 0 o más.`)
    }
    if (l.defecto !== undefined && l.defecto !== null && !esEnteroNoNegativo(l.defecto)) {
      ok = false
      err(`${campo}.defecto`, `${etq}: el defecto debe ser un número entero de 0 o más.`)
    }
    if (esEnvio && num(l.defecto) > 0) {
      ok = false
      err(`${campo}.defecto`, `${etq}: el defecto solo se anota al recibir.`)
    }
    if (ref && !ref.tallas.includes(l.talla)) {
      ok = false
      err(`${campo}.talla`, `La talla ${l.talla} no existe en ${ref.nombre} (tallas: ${ref.tallas.join(', ')}).`)
    }
    const q = num(l.cantidad) + num(l.defecto)
    if (q > 0) hayCantidad = true
    if (q > 0 && pideTono && !l.tono) {
      ok = false
      err(`${campo}.tono`, `${etq}: falta el tono. Desde el envío a tintorería cada línea lleva su tono.`)
    }
    if (l.tono) {
      const tono = maestros.tonos.find((t) => t.cod === l.tono)
      if (!tono) {
        ok = false
        err(`${campo}.tono`, `Talla ${l.talla}: el tono "${l.tono}" no existe en los maestros.`)
      } else if (esEnvio && input.proceso === 'TINTORERIA' && tono.activo === false) {
        ok = false
        err(`${campo}.tono`, `Talla ${l.talla}: el tono ${nombreTono(tono.cod, maestros.tonos)} está inactivo: elige otro tono.`)
      }
    }
    if (ok) validas.push(l)
  })

  const cierreSinCantidades = !esEnvio && input.cierraEnvio === true
  if (!hayCantidad && !cierreSinCantidades) err('lineas', 'Escribe al menos una cantidad mayor que 0.')

  // Insumos
  ;(input.insumos ?? []).forEach((ins, i) => {
    const insumo = ins.insumoId ? maestros.insumos?.find((x) => x.id === ins.insumoId) : undefined
    const nombre = (ins.insumo && String(ins.insumo).trim()) || insumo?.nombre || 'Insumo'
    if (ins.insumoId && !insumo) err(`insumos[${i}].insumoId`, `${nombre}: el insumo no existe en el inventario.`)
    if (!insumo && (!ins.insumo || !String(ins.insumo).trim())) err(`insumos[${i}].insumo`, 'Escribe el nombre del insumo entregado.')
    const fraccionable = insumo !== undefined && insumo.unidad !== 'und'
    const q = ins.cantidad
    const cantidadOk = fraccionable ? typeof q === 'number' && Number.isFinite(q) && q >= 0 : esEnteroNoNegativo(q)
    if (!cantidadOk) {
      err(
        `insumos[${i}].cantidad`,
        fraccionable ? `${nombre}: la cantidad debe ser un número de 0 o más.` : `${nombre}: la cantidad debe ser un número entero de 0 o más.`,
      )
    }
  })

  // Cantidades contra el estado del lote
  if (!enRuta || !PROCESOS.includes(input.proceso)) return errores
  const { cuentas } = cuentasDeOrden(orden, remisiones)

  if (esEnvio) {
    const g = granularidadDisponible(orden.ruta, input.proceso)
    const pedido: Conteo = new Map()
    for (const l of validas) sumar(pedido, claveLinea(l, g), num(l.cantidad))
    const disp = disponiblePara(orden, cuentas, input.proceso)
    const iP = orden.ruta.indexOf(input.proceso)
    const origen = iP === 0 ? 'cortadas sin enviar' : `que volvieron de ${NOMBRE_PROCESO[orden.ruta[iP - 1]]} sin enviar`
    for (const [k, q] of pedido) {
      if (q <= 0) continue
      const d = Math.max(0, disp.get(k) ?? 0)
      if (q > d) {
        err(
          'lineas',
          d === 0
            ? `${etiquetaClave(k, maestros.tonos)}: quieres enviar ${q} pero no hay prendas disponibles (${origen}).`
            : `${etiquetaClave(k, maestros.tonos)}: quieres enviar ${q} pero solo ${plural(d, 'hay 1 disponible', `hay ${d} disponibles`)} (${origen}).`,
        )
      }
    }
  } else if (tercero && terceroOk) {
    const g = granularidadCuenta(orden.ruta, input.proceso)
    const cuenta = cuentas.find((c) => c.proceso === input.proceso && c.terceroId === tercero.id)
    const pedido: Conteo = new Map()
    for (const l of validas) sumar(pedido, claveLinea(l, g), num(l.cantidad) + num(l.defecto))
    for (const [k, q] of pedido) {
      if (q <= 0) continue
      const tiene = Math.max(0, cuenta?.saldo.get(k) ?? 0)
      if (q > tiene) {
        err(
          'lineas',
          tiene === 0
            ? `${etiquetaClave(k, maestros.tonos)}: quieres recibir ${q} pero ${tercero.nombre} no tiene prendas de esas en su poder.`
            : `${etiquetaClave(k, maestros.tonos)}: quieres recibir ${q} pero ${tercero.nombre} solo tiene ${tiene} en su poder.`,
        )
      }
    }
    if (cierreSinCantidades && !hayCantidad && (!cuenta || enPoderCuenta(cuenta) === 0)) {
      err('cierraEnvio', `${tercero.nombre} no tiene prendas de ${codigo} pendientes en ${NOMBRE_PROCESO[input.proceso]}: no hay nada que cerrar.`)
    }
  }

  return errores
}

/** revisado = primera + segunda; no se revisa más de lo que volvió del último proceso y no se ha revisado. */
export function validarInspeccion(
  input: NuevaInspeccion,
  orden: OrdenCorte,
  remisiones: Remision[],
  inspecciones: InspeccionCalidad[],
): ErrorValidacion[] {
  const { errores, err } = nuevaLista()
  avisoAnulada(orden, err)
  if (input.ordenCorteId !== orden.id) err('ordenCorteId', `Esta revisión no corresponde a la orden ${orden.codigoSatelite}.`)
  if (!esFecha(input.fecha)) err('fecha', 'Escribe una fecha válida para la revisión (AAAA-MM-DD).')

  const lineas = Array.isArray(input.lineas) ? input.lineas : []
  const pedido: Conteo = new Map()
  let totalSegunda = 0
  let hayRevisado = false
  lineas.forEach((l, i) => {
    const campo = `lineas[${i}]`
    const etq = etiquetaCalidad(claveCalidad(l.talla, l.tono ?? ''))
    let ok = true
    for (const c of ['revisado', 'primera', 'segunda'] as const) {
      if (!esEnteroNoNegativo(l[c])) {
        ok = false
        err(`${campo}.${c}`, `${etq}: "${c}" debe ser un número entero de 0 o más.`)
      }
    }
    if (!ok) return
    if (l.revisado !== l.primera + l.segunda) {
      err(`${campo}.revisado`, `${etq}: revisadas (${l.revisado}) debe ser igual a primera (${l.primera}) + segunda (${l.segunda}).`)
      return
    }
    if (l.revisado > 0) hayRevisado = true
    totalSegunda += l.segunda
    sumar(pedido, claveCalidad(l.talla, l.tono ?? ''), l.revisado)
  })
  if (!hayRevisado) err('lineas', 'Escribe al menos una talla con prendas revisadas.')

  let totalMotivos = 0
  for (const [motivo, q] of Object.entries(input.motivos ?? {})) {
    if (!esEnteroNoNegativo(q)) err(`motivos.${motivo}`, `Motivo ${motivo}: la cantidad debe ser un número entero de 0 o más.`)
    else totalMotivos += q
  }
  if (totalMotivos > totalSegunda) {
    err('motivos', `Los motivos de rechazo suman ${totalMotivos} pero solo hay ${totalSegunda} en segunda.`)
  }

  const { cuentas } = cuentasDeOrden(orden, remisiones)
  const llegado = llegadoACalidad(orden, cuentas)
  const ya = conteoInspecciones(orden.id, inspecciones).revisado
  const ultimo = orden.ruta[orden.ruta.length - 1]
  for (const [k, q] of pedido) {
    if (q <= 0) continue
    const pend = Math.max(0, (llegado.get(k) ?? 0) - (ya.get(k) ?? 0))
    if (q > pend) {
      const de = ultimo ? ` (lo que volvió de ${NOMBRE_PROCESO[ultimo]} y no se ha revisado)` : ''
      err(
        'lineas',
        pend === 0
          ? `${etiquetaCalidad(k)}: quieres revisar ${q} pero no hay prendas pendientes por revisar${de}.`
          : `${etiquetaCalidad(k)}: quieres revisar ${q} pero solo ${plural(pend, 'hay 1 pendiente', `hay ${pend} pendientes`)}${de}.`,
      )
    }
  }
  return errores
}

/** No se ingresa a bodega más de lo aprobado (primera) o rechazado (segunda) que aún no ha ingresado. */
export function validarIngreso(
  input: NuevoIngreso,
  orden: OrdenCorte,
  inspecciones: InspeccionCalidad[],
  ingresos: IngresoBodega[],
): ErrorValidacion[] {
  const { errores, err } = nuevaLista()
  avisoAnulada(orden, err)
  if (input.ordenCorteId !== orden.id) err('ordenCorteId', `Este ingreso no corresponde a la orden ${orden.codigoSatelite}.`)
  if (!esFecha(input.fecha)) err('fecha', 'Escribe una fecha válida para el ingreso (AAAA-MM-DD).')
  if (!input.bodega || !String(input.bodega).trim()) err('bodega', 'Elige la bodega a la que entra la mercancía.')

  const lineas = Array.isArray(input.lineas) ? input.lineas : []
  const pedido = { PRIMERA: new Map() as Conteo, SEGUNDA: new Map() as Conteo }
  let hay = false
  lineas.forEach((l, i) => {
    const campo = `lineas[${i}]`
    const etq = etiquetaCalidad(claveCalidad(l.talla, l.tono ?? ''))
    if (l.calidad !== 'PRIMERA' && l.calidad !== 'SEGUNDA') {
      err(`${campo}.calidad`, `${etq}: indica si entra como PRIMERA o SEGUNDA.`)
      return
    }
    if (!esEnteroNoNegativo(l.cantidad)) {
      err(`${campo}.cantidad`, `${etq}: la cantidad debe ser un número entero de 0 o más.`)
      return
    }
    if (l.cantidad > 0) hay = true
    sumar(pedido[l.calidad], claveCalidad(l.talla, l.tono ?? ''), l.cantidad)
  })
  if (!hay) err('lineas', 'Escribe al menos una cantidad mayor que 0 para ingresar.')

  const cal = conteoInspecciones(orden.id, inspecciones)
  const ing = conteoIngresos(orden.id, ingresos)
  for (const calidad of ['PRIMERA', 'SEGUNDA'] as const) {
    const aprobado = calidad === 'PRIMERA' ? cal.primera : cal.segunda
    const ingresado = calidad === 'PRIMERA' ? ing.primera : ing.segunda
    const nombre = calidad === 'PRIMERA' ? 'primera' : 'segunda'
    for (const [k, q] of pedido[calidad]) {
      if (q <= 0) continue
      const disp = Math.max(0, (aprobado.get(k) ?? 0) - (ingresado.get(k) ?? 0))
      if (q > disp) {
        err(
          'lineas',
          disp === 0
            ? `${etiquetaCalidad(k)}: quieres ingresar ${q} en ${nombre} pero no hay prendas en ${nombre} revisadas sin ingresar.`
            : `${etiquetaCalidad(k)}: quieres ingresar ${q} en ${nombre} pero solo ${plural(disp, 'hay 1 revisada', `hay ${disp} revisadas`)} en ${nombre} sin ingresar.`,
        )
      }
    }
  }
  return errores
}

/** Se puede cambiar de satélite solo si aún no hay ENVIO de CONFECCION. */
export function puedeReasignarSatelite(orden: OrdenCorte, remisiones: Remision[]): boolean {
  if (orden.anulada) return false
  return !remisiones.some((r) => r.ordenCorteId === orden.id && r.tipo === 'ENVIO' && r.proceso === 'CONFECCION')
}
