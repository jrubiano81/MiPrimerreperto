// @vitest-environment jsdom
import { it } from 'vitest'
import { balanceLote } from '../domain/balance'
import { LocalRepo } from './localRepo'
const hoy = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10)
it('debug', async () => {
  localStorage.clear()
  const repo = new LocalRepo()
  console.log(await repo.cargarEjemplo())
  const todas = await repo.listarOrdenesCorte({ incluirAnuladas: true })
  const [rems, insps, ings] = await Promise.all([repo.listarRemisiones(), repo.listarInspecciones(), repo.listarIngresos()])
  for (const o of todas.reverse()) {
    const b = balanceLote(o, rems.filter(r=>r.ordenCorteId===o.id), insps.filter(r=>r.ordenCorteId===o.id), ings.filter(r=>r.ordenCorteId===o.id), hoy())
    console.log(o.codigoSatelite, o.fecha, o.estado, b.estado, b.etapaActual, rems.filter(r=>r.ordenCorteId===o.id).map(r=>`${r.tipo[0]}${r.proceso}@${r.fecha}`).join(' '), JSON.stringify(b.procesos.map(p=>[p.proceso,p.enviado,p.recibido,p.enPoder,p.atrasado])), b.primera, b.ingresado)
  }
})
