# Cómo poner el ERP DF Jeans en internet (guía paso a paso)

Esta guía es para hacerla **sin saber programar**. Son 6 pasos y toman más o menos una hora la primera vez.
Al final la app queda en una dirección web (por ejemplo `https://df-jeans.vercel.app`) que se abre desde el
celular o el computador, con usuario y clave para cada persona.

Se usan dos servicios gratuitos:

- **Supabase**: guarda los datos (la "base de datos" en la nube) y los usuarios.
- **Vercel**: publica la app (las pantallas) en internet.

> Tenga a mano: un correo de Google o GitHub para crear las cuentas, y acceso al repositorio de GitHub donde está
> el código del ERP.

---

## Paso 1. Crear el proyecto en Supabase

1. Entre a **https://supabase.com** y haga clic en **Start your project**. Ingrese con su cuenta de GitHub o
   con su correo.
2. Haga clic en **New project**.
3. Llene así:
   - **Name**: `df-jeans`
   - **Database Password**: invente una clave larga y **guárdela en un lugar seguro** (no se usa en la app, pero
     la puede necesitar más adelante).
   - **Region**: `South America (São Paulo)` (es la más cercana a Bogotá, la app responde más rápido).
   - **Plan**: Free (gratis).
4. Clic en **Create new project** y espere 1 a 2 minutos mientras se prepara.

> Ojo: en el plan gratis, si nadie usa la app durante **7 días seguidos**, Supabase la "pone a dormir". Para
> despertarla entre a supabase.com, abra el proyecto y haga clic en **Restore project**. Los datos no se pierden.

---

## Paso 2. Crear las tablas y cargar los datos (SQL Editor)

En el repositorio hay 6 archivos que se pegan **en este orden**, uno por uno:

| Orden | Archivo | Qué hace |
|---|---|---|
| 1 | `supabase/migrations/0001_esquema.sql` | Crea las tablas (terceros, referencias, órdenes de corte…) |
| 2 | `supabase/migrations/0002_funciones.sql` | El consecutivo automático por satélite (WA001, WIG001…) |
| 3 | `supabase/migrations/0003_seguridad.sql` | Quién puede ver y hacer qué (roles) |
| 4 | `supabase/migrations/0004_inventario.sql` | Quita las bases (Índigo/Negro/APT) y agrega insumos, ficha técnica, rollos de tela, kardex y códigos de barras |
| 5 | `supabase/migrations/0005_arreglos.sql` | Calidad con **arreglo** y **baja**: guarda la revisión y crea sola la remisión de arreglo al tercero que dañó las prendas |
| 6 | `supabase/seed.sql` | Los datos reales: satélites, tintorería, referencias con ficha técnica, tonos, telas, insumos y los 1056 códigos de barras del catálogo |

> **¿Ya tenía la base funcionando con los archivos 1 a 3?** No borre nada: corra el **4**, el **5** y el **6**.
> Vea más abajo "Actualizar a la versión 2 (sin bases, con inventario)".
>
> **¿Ya tenía la base con los archivos 1 a 4?** Corra solo el **5** (`0005_arreglos.sql`). Vea más abajo
> "Actualizar a la versión 3 (arreglos y bajas en calidad)".

Para cada archivo:

1. En GitHub abra el archivo y haga clic en el botón **Copy raw file** (el ícono de dos hojitas, arriba a la
   derecha del contenido). Así copia todo el texto.
2. En Supabase, en el menú de la izquierda, entre a **SQL Editor** y haga clic en **New query** (o el **+**).
3. Pegue el texto (Ctrl+V) y haga clic en **Run** (abajo a la derecha). Debe salir
   **"Success. No rows returned"**.
   - Si Supabase muestra un aviso sobre "operaciones destructivas", haga clic en **Run this query** para confirmar.
4. Repita con el siguiente archivo, **siempre en el orden de la tabla**.

**Revise que quedó bien:** en el menú de la izquierda entre a **Table Editor**. Deben aparecer las tablas
`terceros` (6 filas: WA, WIG, WIM, JSQ, Tintorería California y Acabados por definir), `referencias` (15),
`tonos` (12), `telas` (8), `insumos` (11) y `codigos_barras` (1056). Las tablas `rollos_tela` y
`movimientos_material` empiezan vacías (se llenan cuando bodega registre la tela que llega).

> Si un archivo sale con error "already exists", es porque ya se había corrido antes: no pasa nada, siga con el
> siguiente. Los archivos 1 a 3 se corren **una sola vez**; el 4, el 5 y el 6 se pueden repetir sin daño.
>
> El archivo `seed.sql` es largo (unas 1.150 líneas, por los códigos de barras). Cópielo completo con
> **Copy raw file**; el SQL Editor lo corre sin problema.

---

## Actualizar a la versión 2 (sin bases, con inventario)

Si la base ya estaba creada con los archivos 1 a 3 (y quizá con datos reales), haga esto **una vez**:

1. **Antes**, saque una copia (ver "Copias de seguridad" al final): exporte `ordenes_corte` y `remisiones`.
2. Corra `supabase/migrations/0004_inventario.sql` en el SQL Editor (**Run**). Si Supabase avisa de
   "operaciones destructivas", confirme con **Run this query** (borra las columnas de bases, ya convertidas).
3. Corra `supabase/seed.sql` (**Run**): agrega los insumos, completa la ficha técnica de las referencias que no
   la tengan y carga los 1056 códigos de barras del catálogo. Lo que ya existía no se toca.
4. En Vercel haga **Redeploy** de la app (la versión nueva de las pantallas debe salir junto con la base nueva).

**Qué cambia con 0004:**

| Antes | Ahora |
|---|---|
| La curva de la orden iba por base y talla (`Índigo: 06 → 10`) | Solo por talla (`06 → 10`). Las órdenes viejas se **suman** por talla. |
| Tela usada por base (`Índigo 30,5 m`) | Un solo número (30,5). Las viejas quedan con la suma. |
| Las líneas de envíos y recibos llevaban base | Sin base. Si una orden vieja tenía la misma talla en dos bases, quedan en una sola línea sumada. |
| Los tonos decían de qué base salen | Cualquier tono **activo** sale de cualquier tela. |
| Las telas tenían base | Tienen **color** (sale de la base vieja: Índigo → Azul, Negro → Negra, APT → Cruda), composición y stock mínimo. |
| — | **Insumos** (cremalleras, botones, etiquetas, garras, cartón…) y **ficha técnica** de cada referencia (qué insumos lleva, en qué tallas y con qué telas). Cada orden guarda los insumos que necesita. |
| — | **Rollos de tela** con código propio **R0001, R0002…** (nunca se repite) y ancho medido. Al registrarlos entran al inventario. |
| — | **Kardex** de telas e insumos con número consecutivo: entradas, tela gastada en cada corte (por rollo), insumos entregados al satélite con la remisión, devoluciones y ajustes. Un rollo puede quedar en negativo (avisa, no bloquea). |
| — | **Códigos de barras** por SKU (`PT-SK-10-NG`; la segunda `PT-SK-10-NG-2DA`). Los 1056 del catálogo de Kondory se respetan; al ingresar a bodega un SKU nuevo recibe el siguiente (77000001057…) en la misma operación. Un código **nunca cambia ni se borra**. |

**Quién puede qué en el inventario:**

| Rol | Inventario |
|---|---|
| `admin` | Todo, y es el **único que ve costos**: precio de las telas, costo de insumos, rollos, movimientos y tonos. Crea y edita insumos, telas, tonos y fichas. |
| `produccion` | Registra rollos, la tela gastada en cada orden, entradas/devoluciones/ajustes, y entrega insumos con la remisión. No ve costos. |
| `bodega` | Registra rollos, entradas/devoluciones/ajustes de insumos e ingresos a bodega (que asignan los códigos de barras); puede pedir códigos para etiquetas. No ve costos. |
| `vendedor` | Ve los insumos (sin costo) y los códigos de barras. No ve rollos ni el kardex. |

> Bodega y producción **sí pueden escribir** el costo por metro al registrar un rollo (lo dice la factura), pero
> después solo el admin lo ve.

> Para quien programa: la semilla `seed.sql` se **genera** desde la semilla local de la app y el catálogo de
> códigos: `node --experimental-strip-types --no-warnings supabase/generar_seed.mjs` (Node 22 o más). No la edite
> a mano.

---

## Actualizar a la versión 3 (arreglos y bajas en calidad)

Si la base ya tiene los archivos 1 a 4, haga esto **una vez**:

1. **Antes**, saque una copia (ver "Copias de seguridad" al final): exporte `remisiones` e `inspecciones_calidad`.
2. Corra `supabase/migrations/0005_arreglos.sql` en el SQL Editor (**Run**). Debe salir
   **"Success. No rows returned"**. No borra ni cambia datos: solo agrega columnas y funciones. Se puede repetir
   sin daño.
3. En Vercel haga **Redeploy** de la app. **Importante:** después de 0005 la versión vieja de la app ya no puede
   guardar revisiones de calidad (ahora se guardan con una función nueva); por eso la app nueva y 0005 van juntas.

**Revise que quedó bien:** en **Table Editor** → `remisiones` deben aparecer las columnas `arreglo` (todas en
`false`) e `inspeccion_id` (vacía); en `inspecciones_calidad`, la columna `destinos` (con `[]`).

**Qué cambia con 0005:**

| Antes | Ahora |
|---|---|
| En calidad cada prenda salía como 1ra o 2da | Sale como **primera**, **segunda**, **arreglo** o **baja** (dañada). Revisadas = 1ra + 2da + arreglo + baja. |
| — | Por cada arreglo se elige el **responsable** (tercero y proceso donde se dañó). Al guardar la revisión se crea **sola**, en la misma operación, la **remisión de arreglo** (ENVIO) a ese tercero, con su número de remisión consecutivo y regreso estimado a **5 días**. Si algo falla no queda nada guardado (ni la revisión ni las remisiones). |
| — | El regreso del arreglo se registra como un **RECIBO de arreglo**. Lo que vuelve pasa otra vez por calidad. Los arreglos **no se pagan**. |
| — | Las **bajas** y lo que no devuelven se le **cobran al responsable a precio por mayor** (lo calcula la app en Pagos). |

**Quién puede qué en calidad (desde 0005):**

| Rol | Calidad |
|---|---|
| `admin` | Registra calidad, envíos y recibos de arreglo; es el único que corrige o borra una revisión. Una revisión que ya creó remisiones de arreglo no se borra mientras existan esas remisiones. |
| `produccion` | Registra calidad (con sus arreglos) y los recibos de arreglo. |
| `bodega` | Registra calidad (con sus arreglos). Los recibos de arreglo los registra producción o el admin. |
| `vendedor` | No ve calidad ni remisiones. |

> Para quien programa: la revisión ya **no** se puede insertar directo en `inspecciones_calidad` (se quitó el
> permiso): se guarda con `registrar_inspeccion(p jsonb, p_dias_arreglo int)`, para que un arreglo nunca quede sin
> su remisión. `registrar_remision` acepta `arreglo` e `inspeccionId`; a las de arreglo no se les exige que el
> proceso esté en la ruta ni que el tercero esté activo (lo fino lo valida el dominio en la app).

---

## Paso 3. Crear los usuarios y darles su rol

### 3.1 Cerrar el registro libre (para que nadie de afuera se cree una cuenta)

1. Menú izquierdo: **Authentication** → **Sign In / Providers** (en algunas versiones: **Providers** o
   **Settings**).
2. Desactive **Allow new users to sign up** y guarde (**Save**).
3. En **Email**, deje activo el ingreso con correo y clave.

### 3.2 Crear cada usuario

1. **Authentication** → **Users** → botón **Add user** → **Create new user**.
2. Escriba el **correo** y una **clave** para esa persona y marque **Auto Confirm User** (así no tiene que
   confirmar por correo).
3. Clic en **Create user**. Repita para cada persona (por ejemplo: 2 administradores, 2 vendedores, y quien
   maneje producción y bodega).

Todo usuario nuevo empieza como **vendedor** (solo puede mirar). Ahora hay que darle su rol.

### 3.3 Asignar el rol

Vaya a **SQL Editor** → **New query**, escriba una línea por persona y dele **Run**:

```sql
select asignar_rol('julian@correo.com', 'admin');
select asignar_rol('cortes@correo.com', 'produccion');
select asignar_rol('bodega@correo.com', 'bodega');
select asignar_rol('vendedor1@correo.com', 'vendedor');
```

(Cambie los correos por los reales. Deben ser exactamente los mismos con que creó los usuarios.)

| Rol | Qué puede hacer |
|---|---|
| `admin` | Todo: maestros (satélites, tarifas, referencias…), órdenes, envíos y recibos, calidad, ingresos, pagos y usuarios. Es el único que ve **tarifas y pagos**. |
| `produccion` | Crear y editar órdenes de corte, cambiarlas de satélite, anularlas, registrar envíos y recibos con los terceros (también los de arreglo) y, desde 0005, registrar calidad. **No ve tarifas ni pagos.** |
| `bodega` | Registrar calidad (1ra / 2da / arreglo / baja) e ingresos a bodega. Ve las órdenes y los movimientos. |
| `vendedor` | Solo mirar órdenes de corte e ingresos a bodega. |

**Para quitarle el acceso a alguien:** en **Authentication** → **Users**, clic en los tres puntos de esa persona →
**Delete user** (o **Ban user** para bloquearla temporalmente). Para cambiarle el rol, corra otra vez
`asignar_rol` con el rol nuevo.

---

## Paso 4. Copiar las dos "llaves" de Supabase

1. En Supabase: **Project Settings** (la tuerca, abajo a la izquierda) → **API** (en versiones nuevas:
   **Data API** para la URL y **API Keys** para la llave).
2. Copie y guarde en un bloc de notas:
   - **Project URL** → algo como `https://abcdxyz.supabase.co`
   - **anon public** (o **publishable**) key → un texto largo que empieza por `eyJ…` o por `sb_publishable_…`

> **Nunca** copie ni comparta la llave **service_role** (o **secret**): esa abre todo sin pedir clave. La que va
> en la app es solo la **anon / publishable**, que no deja ver nada sin usuario y clave.

---

## Paso 5. Publicar la app en Vercel

1. Entre a **https://vercel.com** y regístrese con su cuenta de **GitHub**.
2. Clic en **Add New…** → **Project** → busque el repositorio del ERP y clic en **Import**.
3. En la pantalla de configuración:
   - **Root Directory**: haga clic en **Edit** y elija la carpeta **`app`**.
   - **Framework Preset**: **Vite** (normalmente lo detecta solo).
   - Abra **Environment Variables** y agregue estas dos (nombre exacto a la izquierda, valor a la derecha):

     | Name | Value |
     |---|---|
     | `VITE_SUPABASE_URL` | la **Project URL** del paso 4 |
     | `VITE_SUPABASE_ANON_KEY` | la llave **anon / publishable** del paso 4 |

4. Clic en **Deploy** y espere 1 a 2 minutos. Al terminar, Vercel le muestra la dirección de la app
   (por ejemplo `https://df-jeans.vercel.app`). Ábrala y entre con uno de los usuarios del paso 3.

> Si cambia las variables después, la app **no** se entera sola: vaya a **Deployments**, clic en los tres puntos
> del último → **Redeploy**.

Cada vez que se guarden cambios en GitHub (rama principal), Vercel vuelve a publicar solo.

---

## Paso 6. Últimos ajustes en Supabase

1. **Authentication** → **URL Configuration** → **Site URL**: pegue la dirección de Vercel
   (`https://df-jeans.vercel.app`) y guarde. Sirve para los correos de "olvidé mi clave".
2. **Prueba rápida**: entre con el usuario de producción, cree una orden de corte en Wilkin Abuanza: debe salir
   **WA001**. Una segunda en WA sale **WA002**; la primera en Wilintong sale **WIG001**.

---

## Para probar la app en un computador (opcional, para quien programa)

Cree el archivo `app/.env.local` (no se sube a GitHub) con este contenido:

```
VITE_SUPABASE_URL=https://abcdxyz.supabase.co
VITE_SUPABASE_ANON_KEY=pegue-aqui-la-llave-anon-o-publishable
```

Y luego, desde la carpeta `app`: `npm install` y `npm run dev`. Si no existe `VITE_SUPABASE_URL`, la app trabaja
sin nube (guarda los datos solo en ese navegador).

Pruebas del SQL en un Postgres local (sin Supabase): `bash supabase/pruebas/correr.sh` (como un usuario que
pueda crear bases, p. ej. `postgres`). Hace dos cosas:

1. Base `df_migracion`: crea el esquema viejo (0001–0003), le mete datos **con bases**, corre 0004 y 0005 (dos veces
   cada una) y la semilla, y revisa que todo quedó convertido (curva por talla, tela usada sumada, líneas sin base,
   colores).
2. Base `df_prueba`: esquema 0001–0004 + semilla, y comprueba consecutivos, reasignación, prefijos, roles, rollos,
   kardex, consumo de tela, entrega de insumos, códigos de barras y que los costos solo los vea el admin. Después
   corre 0005 **sobre esos datos** y prueba los arreglos (`pruebas_arreglos.sql`): una revisión con 2 arreglos crea 2
   remisiones con números seguidos, si algo falla no queda nada, recibo de arreglo y permisos por rol.
3. Concurrencia: que dos personas a la vez no saquen el mismo código de orden, de rollo, de barras ni número de
   remisión (una revisión con arreglos mientras otro registra una remisión).

---

## Copias de seguridad

El plan gratis de Supabase **no** guarda copias descargables. Una vez por semana (o antes de cambios grandes):

- **Table Editor** → abra cada tabla (`ordenes_corte`, `remisiones`, `inspecciones_calidad`,
  `ingresos_bodega`, `terceros`, `rollos_tela`, `movimientos_material`, `codigos_barras`, `insumos`,
  `referencias`) → botón **Export** → **Export as CSV**, y guarde los archivos en Google Drive.
- Si el negocio ya depende de la app, el plan **Pro** (unos 25 dólares al mes) hace copias diarias automáticas.

## Si algo sale mal

| Lo que ve | Qué hacer |
|---|---|
| "Inicie sesión para ver y guardar datos" | Entre con su correo y clave. |
| "Su rol (vendedor) no tiene permiso…" | Un admin debe correr `select asignar_rol('su@correo.com', 'produccion');` |
| La app abre pero no muestra nada | Revise en Vercel que las dos variables estén bien escritas y haga **Redeploy**. |
| "No se puede cambiar el prefijo de …" | Es a propósito: ese satélite ya tiene órdenes impresas con su código. |
| "Las órdenes de corte no se borran" | Es a propósito: se **anulan** y el código queda usado para siempre. |
| "El código de barras de … no se puede cambiar ni borrar" | Es a propósito: la etiqueta ya puede estar impresa y pegada en la prenda. |
| "La tela entra por rollos" | Las telas se registran en **Inventario → Registrar rollos**, no como entrada suelta. |
| "El rollo R0003 es de otra tela" | Elija rollos de la misma tela de la orden. |
| Producción o bodega ven los costos vacíos | Es a propósito: los costos solo los ve el admin. |
| Un SKU nuevo sacó un código menor a 77000001057 | Se cargaron ingresos antes que la semilla: corra `seed.sql` **antes** del primer ingreso a bodega. |
| La app dice que el proyecto no responde | El proyecto gratis se durmió: entre a Supabase y haga clic en **Restore project**. |
