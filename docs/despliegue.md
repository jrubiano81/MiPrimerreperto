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

En el repositorio hay 4 archivos que se pegan **en este orden**, uno por uno:

| Orden | Archivo | Qué hace |
|---|---|---|
| 1 | `supabase/migrations/0001_esquema.sql` | Crea las tablas (terceros, referencias, órdenes de corte…) |
| 2 | `supabase/migrations/0002_funciones.sql` | El consecutivo automático por satélite (WA001, WIG001…) |
| 3 | `supabase/migrations/0003_seguridad.sql` | Quién puede ver y hacer qué (roles) |
| 4 | `supabase/seed.sql` | Los datos reales: satélites, tintorería, referencias, tonos y telas |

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
`tonos` (12) y `telas` (8).

> Si un archivo sale con error "already exists", es porque ya se había corrido antes: no pasa nada, siga con el
> siguiente. Cada archivo se corre **una sola vez**.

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
| `produccion` | Crear y editar órdenes de corte, cambiarlas de satélite, anularlas y registrar envíos y recibos con los terceros. **No ve tarifas ni pagos.** |
| `bodega` | Registrar calidad (1ra / 2da) e ingresos a bodega. Ve las órdenes y los movimientos. |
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

Pruebas del SQL en un Postgres local (sin Supabase): `bash supabase/pruebas/correr.sh` (como el usuario
`postgres`). Crea la base `df_prueba`, corre las migraciones y la semilla y comprueba consecutivos, reasignación,
prefijos, roles y que dos personas creando a la vez no saquen el mismo código.

---

## Copias de seguridad

El plan gratis de Supabase **no** guarda copias descargables. Una vez por semana (o antes de cambios grandes):

- **Table Editor** → abra cada tabla (`ordenes_corte`, `remisiones`, `inspecciones_calidad`,
  `ingresos_bodega`, `terceros`) → botón **Export** → **Export as CSV**, y guarde los archivos en Google Drive.
- Si el negocio ya depende de la app, el plan **Pro** (unos 25 dólares al mes) hace copias diarias automáticas.

## Si algo sale mal

| Lo que ve | Qué hacer |
|---|---|
| "Inicie sesión para ver y guardar datos" | Entre con su correo y clave. |
| "Su rol (vendedor) no tiene permiso…" | Un admin debe correr `select asignar_rol('su@correo.com', 'produccion');` |
| La app abre pero no muestra nada | Revise en Vercel que las dos variables estén bien escritas y haga **Redeploy**. |
| "No se puede cambiar el prefijo de …" | Es a propósito: ese satélite ya tiene órdenes impresas con su código. |
| "Las órdenes de corte no se borran" | Es a propósito: se **anulan** y el código queda usado para siempre. |
| La app dice que el proyecto no responde | El proyecto gratis se durmió: entre a Supabase y haga clic en **Restore project**. |
