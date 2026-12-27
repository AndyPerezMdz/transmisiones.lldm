# Cabina en Vivo

Proyección para el templo que **escucha al expositor** y te sugiere en el momento la cita bíblica, el himno, el coro o el tema que mencionó. Presionas **Enter** y sale en las TVs y como banner en la transmisión de OBS.

Nada sale al aire sin que el operador lo confirme.

- **Cabina** (`/control`): voz, sugerencias, buscador rápido y control de lo que está al aire.
- **Pantalla** (`/pantalla`): letra completa de cantos y versículos, opcional, como otra fuente de Navegador en OBS. Los cantos salen sin número.
- **Overlay** (`/overlay`): el banner con fondo transparente para OBS.
- **Cantos** (`/cantos`): captura, edición e importación del himnario y los coros.

Es un sitio estático (sin build) en Vercel, con Supabase para la base de datos, el inicio de sesión y el tiempo real.

## Cómo se sincroniza

| De → a | Medio | ¿Necesita internet? |
| --- | --- | --- |
| Cabina → TVs en la **misma computadora** | `BroadcastChannel` del navegador | No |
| Cabina → OBS u otra computadora | Supabase Realtime (y una consulta cada 15 s como respaldo) | Sí |

Si se cae el internet a media reunión, las TVs conectadas a la laptop siguen funcionando.

- **Dos cabinas a la vez** (dos computadoras, o dos pestañas): cada una escucha los cambios de la sala y adopta lo que pone la otra (`escucharOtrasCabinas` en `control.js`; cada estado lleva `de` = id de la cabina y `quien`). Así ninguna regresa al aire lo que la otra quitó. `rev` siempre crece desde lo último que se vio, aunque el reloj de una computadora vaya atrasado.

## Puesta en marcha

### 1. Supabase

1. Crea un proyecto en https://supabase.com.
2. En **SQL Editor**, pega todo `supabase/todo.sql` y presiona **Run**. Se puede correr las veces que quieras; cuando haya cambios nuevos, vuelve a correrlo. Si usas el CLI, `supabase db push` aplica lo mismo desde `supabase/migrations/`.
3. En **Authentication → Sign In / Providers → Email**, deja activados *Allow new users to sign up* y *Confirm email*. Cualquiera se puede registrar, pero quien no esté invitado a un equipo no ve nada.
4. En **Authentication → URL Configuration**, pon en *Site URL* la dirección de tu sitio en Vercel y agrega `https://tu-sitio/**` en *Redirect URLs* (para que los correos de confirmación y de "Olvidé mi contraseña" regresen ahí).
5. Regístrate en el sitio, confirma tu correo, entra y crea tu equipo (la congregación). Desde **Equipo** invitas a los demás por correo.
6. En **Project Settings → API**, copia la *Project URL* y la *publishable key* (o la *anon key* antigua) a `public/config.js`.
   La publishable key está hecha para ir en el navegador. **Nunca** pongas la *secret* / `service_role` key en el repo.

### Correos (obligatorio para que otros se registren)

Sin esto, Supabase **solo manda correos a las personas de tu organización en Supabase y como máximo 2 por hora**: nadie más recibiría la confirmación de registro ni el enlace de "Olvidé mi contraseña".

1. Crea una cuenta gratis en un servicio de correo, por ejemplo [Brevo](https://www.brevo.com) o [Resend](https://resend.com), y verifica el correo o dominio desde el que vas a mandar.
2. Copia los datos SMTP que te dan: servidor, puerto, usuario y contraseña (o llave).
3. En Supabase: **Authentication → Emails → SMTP Settings** → *Enable custom SMTP*, pega los datos y pon como remitente algo como `Cabina en Vivo <no-responder@tu-dominio>`.
4. En **Authentication → Rate Limits**, sube el límite de correos por hora (por ejemplo, a 30).
5. Opcional: en **Authentication → Emails → Templates** traduce los mensajes de *Confirm signup* y *Reset password* al español.

### Que Supabase no se duerma

El plan gratis pausa el proyecto tras una semana sin actividad. El archivo `.github/workflows/despertar-supabase.yml` hace una consulta pequeña cada día desde GitHub Actions; no hay que configurar nada, solo tener el repo en GitHub. Puedes probarlo en la pestaña **Actions → Despertar Supabase → Run workflow**. (GitHub apaga las tareas programadas de repos que pasan 60 días sin cambios; si pasa, se vuelve a activar desde esa misma pestaña.)

### 2. Vercel

1. Sube el repo a GitHub.
2. En Vercel: **Add New → Project**, importa el repo y despliega. No necesita nada más, porque `vercel.json` ya indica que no hay build y que la carpeta es `public/`.

### 3. En el templo

1. Entra a tu sitio, inicia sesión y crea una **sala** (por ejemplo "Templo principal").
2. **Abrir cabina** en Chrome o Edge, en la pantalla de la laptop.
3. **Pantalla (TVs)**: ábrela en otra ventana, arrástrala a la salida HDMI (`Windows + P` → *Extender*) y presiona `F11`.
4. **OBS**: agrega una fuente *Navegador* con la dirección de OBS que aparece en la sala, a 1920 × 1080, encima de las cámaras.
5. **Micrófono**: conecta el receptor (por ejemplo DJI) por USB y elígelo como entrada en *Configuración → Sonido* de Windows. La primera vez, el navegador te pedirá permiso para usarlo.
6. **Cámaras desde celulares**: abre https://vdo.ninja en cada celular, elige *Add your camera to OBS* y pega el enlace *view* en una fuente *Navegador* de OBS.

### Letreros por separado en OBS

Cada tipo de letrero (cita, himno, coro, tema, ubicación y letrero libre) es independiente: pueden estar varios al aire a la vez y poner uno no quita los demás (solo himno y coro se reemplazan entre sí). Si quieren manejarlos como fuentes distintas en OBS, en vez del enlace general usen uno por pieza: `/overlay?sala=…&solo=lectura` (también `himno`, `coro`, `tema`, `ubicacion`, `aviso`, `expositor` (el letrero de Nombre), `logos`, `mensaje`, o varios separados por comas). Los enlaces vienen en la sala, en *¿Quieres cada letrero por separado?*.

**Acomodo de la cabina** (como OBS): a la izquierda, solo *Sugerencias* (lo que escucha la voz; su menú ⋯ tiene Probar el micrófono, Oído en otra laptop y Registro del culto); al centro, la vista de la transmisión (lo más grande), el título con sus botones, las partes, la fila *Tema* y los letreros *Al aire*; a la derecha, *Poner* en pestañas (Buscar · Tema · Expositor · Libre · Mensaje), con *Para después* y *Lo último que pusiste* plegados al fondo. Arriba, una barra delgada con el semáforo (OBS, Mic, Red) y un menú ⋯ con Ajustes, Cómo conectar OBS, el manual y la guía. En tableta y celular va todo en una columna.

**Mi perfil** (la inicial o foto arriba a la derecha): nombre y foto (solo los ve tu equipo; también salen en Equipo), cambiar contraseña, cerrar sesión en las demás computadoras y tus preferencias. El tema claro u oscuro, el modo (Sencillo o Completo), los paneles plegados y la vista previa de cada sala te siguen a cualquier computadora donde entres (se puede apagar para dejarlas solo en una). Necesita la tabla `perfiles` y el bucket privado `avatares` (al final de `supabase/todo.sql`); sin eso todo funciona como antes y las preferencias se quedan en la computadora.

**Orden del culto y lo que sigue:** arriba de la cabina, una tira con el orden (se arma en *Armar el orden*, un paso por renglón: lo que tiene número —Himno 25, Coro 7, Juan 3:16— se pone con un clic; lo demás solo se marca). Lo que ya pasó lleva ✓, lo que está al aire ● y el siguiente dice *Sigue*; se palomea solo aunque lo pongas desde el buscador. Debajo de las partes, **Poner lo que sigue** (o Ctrl + Enter) y **Saltar**. Sin orden, "lo que sigue" es lo primero de Para después.

**Previo** (como el modo estudio de OBS): junto a la transmisión, un cuadro chico enseña cómo saldría lo que escogiste en el buscador, en el orden o lo que sigue, sin sacarlo al aire; **Poner** lo manda. Se apaga en el menú ⋯ (*Vista previa antes del aire*). Arriba, el **reloj** y el tiempo del culto (desde lo primero que se puso hoy).

**Papeles** (en Equipo; los cambia un administrador): *Administrador* puede todo (personas, papeles, crear, renombrar y borrar salas, colores). Un *Miembro* tiene los papeles que le marquen: **Cabina** (poner y quitar cosas del aire, Oído y registro del culto), **Diseño** (letreros, logos y letra completa) y **Cantos** (agregar, corregir y borrar). Sin papeles queda en **Solo ver**: ve la cabina en vivo y el diseño, pero no cambia nada. Se respeta también en Supabase (reglas y un candado en `rooms` que revisa qué columna cambió cada quien), así que no se puede saltar desde el navegador. Los miembros que ya existían conservan los tres papeles. Para probarlo en el modo de prueba: `?demo&papeles=` (Solo ver) o `?demo&papeles=cabina,cantos`.

**Bitácora** (en Equipo, solo administradores): quién guardó el diseño, creó, renombró o borró salas, cambió papeles, invitó, agregó o corrigió cantos y cambió los colores. La escriben candados de la base (nadie la puede editar) y se guarda un año. El registro del culto también dice quién puso cada cosa en pantalla.

**Nombre** (pestaña de la derecha): el letrero de nombre y cargo sirve para quien expone o para cualquier otra persona (ej. *Hna. María López* · *Bautizada*). Los cargos que usas (o guardas con *+ Guardar cargo*) quedan como fichas debajo del campo para ponerlos con un clic; se quitan con su ✕.

**Letreros:** siempre entra primero el letrero (la barra de color se estira y la caja se abre) y después el texto, cada uno con su animación; al salir se va primero el texto, luego la caja y al final la barra. Animaciones (en Diseño, una por letrero): *Barra y máscara, Deslizar en capas, Cortina, Enfoque, Rebote, Onda, Máquina de escribir y Destello*. Cada letrero elige también **cómo sale** (*A juego con la entrada* o cualquiera de las ocho), y con *Aplicar a todos* o *Elegir a cuáles…* esa animación se copia a otros letreros sin tocar su diseño. El punto del tema sale en un bloque a la izquierda con "PUNTO" en letras paradas y el número grande. El tema y el subtema van de inicio **abajo al centro** y crecen del centro hacia los lados; en Diseño hay *Tamaño de la letra* (manual) y *Achicar la letra sola si el texto es largo* (automático).

**Tema del culto** (pestaña *Tema*, a la derecha):

- **Tema y subtema:** son campos. Corregirlos no borra nada; para empezar otro tema está el botón *Tema nuevo*.
- **Puntos:** son una lista que se edita ahí mismo (agregar, escribir, borrar). El círculo con el número marca el punto en el que van ("van aquí"), pero no saca nada a la pantalla. Si el micrófono escucha "el subtema es…" o "hablaremos de N puntos: primero…", la cabina los propone en *Sugerencias* y tú presionas *Usar*. Los huecos se llenan solos.
- **En pantalla:** una sola fila abajo del video con *Nada · Tema · Tema y subtema · Solo subtema · Subtema y punto · Solo punto* (si la opción lleva el punto y no hay ninguno marcado, te deja escoger cuál). Es lo único que saca el tema a la transmisión, y **siempre pregunta antes**. Sin su letrero, el tema ya no tapa las TVs por su cuenta. El subtema y el punto salen en su propio letrero (*Subtema y punto*, con su diseño en Diseño) debajo del tema. Abajo se indica qué está al aire. Pieza de OBS: `?solo=subtema`.
- **Al poner una cita**, si hay puntos, la cabina pregunta discretamente de qué punto es. La respuesta solo marca el punto, y el registro del culto agrupa las citas por punto.
- La detección está en `public/js/puntos.js`, que tiene pruebas.

**Mensaje en pantalla completa** (pestaña *Mensaje* de la cabina): para un saludo o mensaje que llegó por WhatsApp.

- Se pega el texto con un título opcional y sale en el overlay tapando la cámara, con el fondo y los colores de *Diseño → Letra completa*. También sale en `/pantalla`.
- Se respetan `*negritas*` y `_cursivas_` de WhatsApp. `~tachado~` y los bloques de código se limpian.
- Si es largo, se parte solo en varias partes (unas 360 letras cada una, sin cortar oraciones) y se avanza con *Siguiente*.
- *Ocultar texto* deja ver la cámara otra vez, y poner otra cosa quita el mensaje.
- No lleva letrero. Queda en *Lo último que pusiste* y se puede apartar *Para después*.
- La lógica está en `public/js/mensaje.js`, que tiene pruebas.

### Versión y novedades

- **Número de versión** (`VERSION` en `public/js/version.js`, por ejemplo 1.9.0): sale arriba a la derecha en Salas (clic: las novedades), en el pie y la portada del manual.
- **Novedades** (`public/js/novedades-lista.js`): al entrar después de una actualización, quien ya usaba la app ve una vez qué es lo nuevo, dónde está y un botón *Llévame*. Quien entra por primera vez no la ve. Todas las versiones, en el menú ⋯ → *Novedades* y en el capítulo 17 del manual.
- **Para publicar una versión**: 1) sube `VERSION`; 2) agrega su entrada ARRIBA en `novedades-lista.js`; 3) si cambió lo que corre en OBS, sube también `VERSION_APP`; 4) `node docs/manual/armar-pdf.mjs` (arma el PDF con la versión y las novedades, lo copia a `public/manual/` y saca `paginas.json`; necesita python3 con pypdf).

### Estilo del sistema

Cada persona elige en **Mi perfil → Estilo del sistema** cómo se ve la app (te sigue a tus computadoras con las preferencias): **Actual** (como OBS), **Noche y oro**, **Atril** (claro y cálido) y **Consola oscura**. Solo cambia el aspecto (colores, letras, esquinas, sombras); el acomodo es el mismo y los gráficos de la transmisión no cambian. Al elegir uno se pone su tema natural (claro u oscuro), que luego se cambia con el sol/luna.

- Las reglas viven en `public/css/estilos.css` (bloques `:root[data-estilo="…"]` y `….dark`); la lista para elegir, con su muestra de colores, en `public/js/estilos.js`. El `<head>` de cada página pone `data-estilo` antes de pintar (sin parpadeo).
- **Para agregar uno nuevo**: su bloque en `estilos.css` (claro y oscuro) y su entrada en `ESTILOS`. El centro de la cabina (`.col-aire`) siempre es oscuro: no toques sus botones.

### Modo Sencillo y modo Completo

Toda la app tiene dos modos, iguales en todas las páginas. La primera vez (en cada cuenta) se pregunta cuál quieren, y se cambia cuando sea en el menú ⋯ (*Cambiar a modo…*), en Ajustes de la cabina o en Mi perfil. Sigue a la persona a otras computadoras.

- **Sencillo**: lo necesario, con todo explicado (cada página trae arriba un recuadro *Cómo se usa*). En la cabina quedan Escuchar, Buscar, Tema, Nombre, Siguiente, Cámaras y Lo último que pusiste; se esconden el orden del culto, el Previo, Libre, Mensaje y Para después. En Diseño, estilo, colores, lugar, tamaño y animación de entrada (sin letras, márgenes, franja, salida ni velocidad). En Cantos, sin importar archivos. En Equipo, solo Personas. En Salas, sin Registros. Cámaras es un paso a paso.
- **Completo**: todo, con menos explicaciones (lo que antes era "modo experto").
- Se guarda en `cabina-experto` (`{ on: true }` = Completo). En el HTML, lo que lleva `data-completo` solo se ve en Completo y lo que lleva `data-sencillo` solo en Sencillo (`js/modo.js`).

### Animación al tocar

Los botones se ven como siempre; lo que cambió es cómo responden. Todo lo que se toca (botones, pestañas, fichas, opciones, partes del canto, pasos del orden) se hunde un poquito al apretarlo, suelta una onda suave desde el dedo y regresa con un rebote de resorte, así siempre se nota que se tocó. Está en `public/js/toque.js` (lo carga `ui.js`) y al final de `base.css`; si la computadora tiene apagadas las animaciones, no se mueve nada. Para que algo no se anime: `data-sin-gota`.

### Cámaras: acomodos, marco, fondo y guía

En **Diseño → Cámaras** (`/camaras?sala=…`) en modo **Sencillo** es un paso a paso (conectar OBS, elegir las cámaras, elegir cómo se ven, ajustar y guardar, todo explicado) y en **Completo** es la página completa. Ahí se arman los **acomodos**: dónde va cada cámara en la transmisión (una sola, lado a lado, con recuadro, una grande y dos chicas, cuatro cuadros…), con su **marco** y su **fondo**. Se empieza con una plantilla base y se ajusta arrastrando cada cámara en la vista previa (con imán al centro, al margen seguro y a las demás), con números exactos, **acercar** y **enfoque** (qué parte de la cámara queda al centro). Se ven los letreros de Diseño encima, tenues, para no encuadrar a nadie donde salen.

- **Marco:** sin marco, *Línea* (color, grosor, esquinas redondas y sombra) o *su propio marco* (un PNG de 1920 × 1080 con huecos). Sale en la fuente de Gráficos de siempre, encima de las cámaras (pieza `?solo=marco`). Las esquinas redondas tapan las esquinas de la cámara con el fondo.
- **Fondo:** ninguno, un color o una imagen propia; va en la fuente **Cámaras**, debajo de las cámaras.
- **Cámaras de OBS:** el nombre de cada fuente en OBS (con *Traer los nombres de OBS*), si se deslizan o cambian de golpe, y la escena (vacío = la que esté al aire).
- **En la cabina**, la fila **Cámaras** (debajo de Tema) tiene un botón por acomodo. Elegir uno lo guarda en el estado de la sala (papel Cabina) y la fuente Cámaras mueve, recorta, prende y apaga las cámaras en OBS. **Probar en OBS** (papel Diseño) manda el acomodo que estás editando, sin guardarlo. **Copiar de como está en OBS** toma lo que ya acomodaron a mano.
- **Conexión:** en OBS, *Herramientas → Configuración del servidor WebSocket* (OBS 28 o más nuevo). La página arma el enlace `/overlay?sala=…&capa=camaras&clave=…` con la contraseña; la contraseña no se sube a Supabase, solo va en la URL de esa fuente dentro de OBS. Esa fuente habla con OBS por `ws://127.0.0.1:4455` (`&puerto=` si es otro); como corre dentro de OBS, es la misma computadora. Mover cámaras siempre pasa por la base (estado o diseño de la sala, con sus papeles). Por el canal en vivo solo viajan preguntas de lectura (estado, nombres, posiciones y una foto chica de cada cámara para verla en la página), **cifradas con la contraseña de OBS** (AES-GCM): sin ella no se puede preguntar ni leer nada; solo un "hola" sin datos va abierto para poder dar avisos claros. Al abrir OBS no se mueve nada: solo lo que se elija después.
- **Guía de encuadre** (`/overlay?sala=…&guia=1`): otra fuente, hasta arriba, para acomodar a mano: una caja por cámara con su nombre y tercios, el margen seguro, la cruz del centro, los letreros de muestra y, si quieren, su propia imagen de guía. Se apaga (el ojito) al terminar.
- La lógica (recortes, zoom, animación) está en `public/js/camaras.js` (con pruebas); el cliente de obs-websocket en `obs-ws.js`; lo que hace la fuente en `camaras-obs.js`. Las pruebas de punta a punta usan un OBS de mentira (`tests/e2e/obs-falso.mjs`).

### Ver la imagen real de OBS en la cabina

Arriba de la vista previa de la cabina se elige **Simulada** (el overlay sobre una foto de ejemplo) u **OBS en vivo**. Para OBS en vivo: en OBS, *Iniciar cámara virtual*; en esa laptop abre el enlace de *Cómo conectar OBS* (también está en el Oído) y déjalo abierto. En Diseño también se puede poner de fondo con *OBS en vivo de fondo*. La imagen viaja por [VDO.Ninja](https://vdo.ninja) de laptop a laptop, sin audio y en calidad baja; no pasa por Supabase.

### Si el micrófono está en otra laptop

Si el receptor (DJI) va a la laptop de la transmisión y la cabina se maneja en otra, abre en la del micrófono **`/oido?sala=…`** (el enlace viene en la sala y en la cabina, en *¿El micrófono está conectado en otra laptop?*). Presiona **Empezar a escuchar**: lo que reconozca le llega a la cabina como sugerencias por Supabase Realtime. No viaja audio, solo texto, y la cabina muestra el nivel del micrófono remoto y si se perdió la conexión.

### Sin internet: conexión directa con OBS

- **La app abre sin internet**: `public/sw.js` (service worker, solo en https) guarda las páginas, el código, la Biblia y lo último que se leyó de Supabase (solo lecturas `GET` de `/rest/v1/`). Siempre intenta la red primero, así que con internet se usa lo más nuevo. Al cerrar sesión se borra la copia de los datos.
- **La cabina le habla directo a OBS** (`js/obs-directo.js`): en *Ajustes → Sin internet*, cada computadora de cabina guarda (solo en su `localStorage`, nunca en la base ni en el estado) dónde está OBS y la contraseña del WebSocket. Cada cambio se manda con `BroadcastCustomEvent`; OBS lo reparte a sus fuentes de Navegador, que escuchan con `escucharObsLocal` (solo dentro de OBS: `window.obsstudio`). El estado lleva `rev`, así que no importa si llega por la nube y por OBS a la vez.
- **La contraseña en las fuentes**: la fuente *Cámaras* ya la trae en su enlace y la deja en el navegador de OBS (misma computadora) para que Gráficos y Letra también escuchen. Sin fuente Cámaras, el enlace de Gráficos con `&clave=` sale en los mismos Ajustes.
- **OBS en otra computadora**: desde una página https, Chrome puede pedir permiso de red local o bloquear `ws://` a otra IP; se permite en *Configuración del sitio → Contenido no seguro*. En la misma computadora (`127.0.0.1`) no hace falta.
- El punto de la sala se pone azul si no hay internet pero la conexión directa sí está.

### Transmisión de YouTube

- Página `/transmision?sala=…` (menú ⋯ de la cabina). Usa la **YouTube Data API v3** con el ID de cliente de `config.js` (`YT_CLIENT_ID`, proyecto de Google Cloud con la API habilitada, cliente web con el origen del sitio y las cuentas del canal como *usuarios de prueba*).
- **Quién la ve**: administradores y el papel **Transmitir** (`transmision` en `permisos`; SQL `20261227010000_transmision.sql`). No se da solo al invitar (`PAPELES_APARTE`). *Salir de YouTube* olvida el token y lo revoca en Google.
- El permiso (token de Google Identity Services, alcance `youtube`) vive solo en la pestaña (`sessionStorage`, 1 h); no se guarda en la base. Si vence a media transmisión, no se esconde nada: pide volver a entrar.
- Una transmisión (liveStream) **fija y reutilizable** llamada "Cabina en Vivo" por canal: su clave se pone en OBS una vez (`SetStreamServiceSettings`, RTMPS). Cada culto es un liveBroadcast programado y enganchado a ella, con inicio manual (`enableAutoStart: false`, sin monitor): *Mandar señal* (`StartStream`), revisar la salud del stream y *Empezar en vivo* (`transition live`); *Terminar* (`transition complete` + `StopStream`).
- OBS se controla con `js/obs-control.js`: primero por la conexión directa; si no, por la fuente *Cámaras* (por internet, cifrado con la contraseña de OBS; solo `GetStreamStatus`, `StartStream`, `StopStream`, `Get/SetStreamServiceSettings`).
- En modo demo hay un YouTube de mentira (`window.ytFalso`); la prueba e2e lo usa con el OBS falso.

### Subtítulos, coros completos y resumen

- **Subtítulos en la transmisión** (⋯ de Sugerencias): lo que se escucha aquí o en el Oído va en `state.subtitulos` (como mucho ~3 veces por segundo, se borra tras 4.5 s de silencio) y lo dibuja el overlay como un letrero más (`letreros.subtitulos` en el diseño: estilo, lugar, tamaño, arrastrable en Diseño, y entra en la escalera de `apilar`). El texto cambia con `actualizar()`, sin volver a animar; solo anima al aparecer y al irse. Pieza suelta para OBS: `?solo=subtitulos`.
- **Coros completos**: en el libro de coros el coro viene una vez; `coroCompleto()` (`js/catalog.js`) lo repite después de cada estrofa (no después de Final, Coda, Introducción, Respuestas, ni entre dos mitades de la misma estrofa). Los himnos ya vienen completos.
- **Resumen del culto**: `resumenRegistro()` (`js/registro.js`) arma el texto para WhatsApp (participantes, tema, himnos, coros, citas por punto, avisos); se copia, se abre en WhatsApp o se guarda en PDF con la ventana de impresión. En la cabina y en Salas → Registros.

### Sistema: revisión, salud, bitácora, historial, respaldos, turno y arranque

- **Revisar el sistema** (menú ⋯ de la cabina): internet y nube, cantos y Biblia, fuentes de OBS (y su versión), una **prueba silenciosa** (la cabina manda un *ping* por el canal de presencia `vivo-<sala>` y por la conexión directa; cada fuente contesta *eco* con su tipo, versión y el último `rev`, sin poner nada en pantalla), la conexión directa, el micrófono (3 s de nivel) y el último respaldo. **Simulacro**: ~30 s de himno, cita, tema y subtítulos que sí salen, confirmando con el eco que cada paso llegó; al final regresa el estado de antes.
- **Estado de salud** (barrita arriba de la cabina, solo si algo falla): sin internet (o "OBS sigue por la conexión directa"), sin fuentes de Gráficos, versión vieja en OBS (o cabina más vieja), conexión directa caída, micrófono 2 min sin oír, y "no se ha revisado esta semana". Cada problema que empieza o se resuelve se anota en `registro.eventos` (bitácora del día, sale en el registro descargado y en la revisión).
- **Versión**: `public/js/version.js` (`VERSION_APP`, AAAA.MM.DD). **Súbela en cada publicación** que cambie lo que corre en OBS: así la cabina detecta las fuentes con caché viejo.
- **Historial del diseño** (Diseño → *Historial*): tabla `disenos_historial`, la llena un trigger al guardar (últimas 40 por sala, con quién). *Ver* carga esa versión en el editor sin guardarla.
- **Respaldos**: además del semanal con pg_cron, *Restaurar* con un clic en cada copia automática, *Hacer una copia ahora* (`respaldar_mi_equipo`), y si la última tiene más de 7 días se hace sola cuando un administrador abre Equipo.
- **Cambio de turno**: *Nota para el siguiente turno* (`state.notaTurno`); al abrir la cabina se enseña una vez la nota (si es de otra computadora) y lo que ya está listo: orden, tema, letreros guardados y Para después.
- **Arranque de un clic** (`/arranque?sala=…`, en Salas y en el menú ⋯; también como atajo de la app instalada): abre la letra en la TV (a la segunda pantalla si el navegador lo permite), el Oído y la imagen de OBS, y al final la cabina. Se recuerda por computadora.
- SQL nuevo: `supabase/migrations/20261227000000_sistema.sql` (también al final de `todo.sql`).

### En vivo: semáforo, para después, registro y práctica

- **Semáforo** (arriba del escenario): *OBS* se pone verde cuando hay al menos una fuente de Navegador de OBS abierta en esa sala; *Micrófono* cuando se está escuchando aquí o en el Oído; *Internet* cuando hay conexión.
- **Para después** (botón **+** en sugerencias y resultados): aparta lo que el expositor anuncia para más adelante; aparece en *Buscar → Para después* y se pone con un clic.
- **Registro del culto**: todo lo que escuchó el micrófono (con hora), lo que se detectó y lo que se puso en pantalla se guarda en esa computadora y en la nube (tabla `registros`, uno por sala y día, 120 días) por sala y por día. **Descargar** baja un `.txt` con expositor, tema, himnos, coros, citas, letreros y la transcripción. Los de días anteriores se descargan desde la tarjeta de la sala en Salas. El modo práctica no sube nada.
- **Eliminar sala** (solo administradores): en la tarjeta de la sala; pide escribir el nombre para confirmar. Borra también su diseño y sus registros.
- **Cantos sin número en la transmisión**: el letrero dice “Himno” o “Coro” y el título, sin número, porque el del himnario de la app no siempre es el del libro físico (ediciones, cantos importados). El número solo se usa en la cabina para buscar.
- **Celular**: la cabina queda como control remoto (vista chica junto al título, barra de abajo, Escuchar plegado con el número de sugerencias). En teléfonos se ofrece el Oído en una laptop en vez de la voz del celular, con opción de forzarla.
- **Modo Completo**: después de 3 días de uso real en modo Sencillo, se ofrece una vez pasarse a Completo; si dicen que no, queda en el menú ⋯.
- **Modo práctica** (`/control?sala=…&practica=1`, o desde Salas y Ajustes): la cabina funciona igual pero nada sale a OBS ni a las TVs.
- **Manual**: viene dentro de la app (`public/manual/manual-cabina-en-vivo.pdf`), así siempre es el de la versión publicada; ya no se sube a Supabase. Cada ventana (`dialog`) trae abajo **Ver en el manual**, que abre el PDF en la página de su sección (`#page=N`, con el mapa `public/manual/paginas.json`). Qué sección le toca a cada ventana: `MANUAL_DE` en `js/ui.js` (por id o `data-manual`) y, si no, la de la página.
- **Teclado**: no hay atajos de letras (escribir fuera de un campo ponía cosas al aire); lo que se teclee fuera de un campo va al buscador. Quedan las flechas y `AvPág`/`RePág` (control de presentaciones) y `F13`–`F16` para Stream Deck (siguiente, anterior, quitar, ocultar).
- **Letreros en escalera**: si dos letreros al aire se enciman, el que salió después se recorre hacia abajo (o hacia arriba si ya no cabe).

### Cómo está organizado el código de la cabina

- `js/control.js`: lo de siempre (estado, acciones, pintar, voz, buscador, letreros, ajustes y el arranque).
- `js/cabina/nucleo.js`: lo que comparten las partes: `state` (se importa en vivo; se cambia con `setState`), `cab` (lo que cambia mientras la cabina está abierta: catálogo, Solo ver, registro, micrófono, cámaras…), `room`, `practica`, `el()` y `g` (funciones de `control.js` que las partes usan, conectadas con getters para no importarse en círculo).
- `js/cabina/salud.js` (semáforo, avisos, Revisar el sistema y simulacro), `tema.js` (subtema y puntos), `orden.js` (orden del culto, Lo que sigue y el Previo), `registro.js` (registro del culto y resumen), `subtitulos.js`, `turno.js` (nota para el siguiente turno) y `camaras.js` (fila Cámaras).
- Si una parte necesita algo de `control.js`, va en `conectar({ get x() { return x; } })`; si `control.js` necesita algo de una parte, se importa.

### Seguridad

- **La contraseña de OBS** solo vive en el enlace de la fuente *Cámaras* y en el navegador de la computadora de la cabina. Los reportes de errores no la llevan: `js/secretos.js` quita los valores de `clave`, `token`, `code`… del enlace y de los mensajes.
- **Puente con OBS** (`js/obs-puente.js`, canal público `obs-cmd-<sala>`): todo cifrado con AES-GCM y una llave sacada de la contraseña con PBKDF2 (210 000 vueltas). Cada orden lleva un *reto* que la fuente de OBS acaba de dar (sirve una vez, 60 s): una orden grabada no se puede repetir. La respuesta lleva el id de la pregunta. Versión `VERSION_CAMARAS = 5`.
- **Salas**: sin sesión solo se lee la sala cuyo id va en el encabezado `x-sala` (`loadRoom`); nadie puede listar las salas de todas las congregaciones. Realtime no cambia. SQL `20261228000000_seguridad.sql` (trae al final cómo regresar la regla anterior si algo falla).
- **Turnos** (quién tiene abierta la cabina o el diseño): canal privado del equipo.
- **Prueba de Cámaras** (Probar en OBS): se quita sola a los 20 minutos (`PRUEBA_DURA` en `js/camaras.js`), y elegir algo en la cabina siempre la quita.
- **Papel Transmitir**: esconde la página y el botón, pero la protección de verdad es la contraseña de OBS (para mandarle órdenes) y la cuenta de Google del canal (para YouTube). No hay servidor propio que lo pueda revisar.
- **Lector de fotos** (Tesseract): vive en `public/vendor/tesseract/` (`npm run vendor`), no en un CDN.
- **Iniciar sesión** con `?volver=`: solo regresa a páginas de este sitio (`destinoSeguro`).
- **Service worker**: si la red no contesta en 4 s (8 s para archivos), usa la copia guardada.

### Calidad: pruebas, errores y respaldos

- **Pruebas**: `npm test` (detector, lector de fotos, cámaras, secretos…) y `npm run test:e2e` (abre la app con Playwright; un archivo por tema en `tests/e2e/`: cabina, cantos, cámaras, equipo y transmisión, con los ayudantes en `comun.mjs`). Corren solas en GitHub en cada push (*Actions → Pruebas*). La primera vez en tu compu: `npm install` y `npx playwright install chromium`.
- **Errores**: lo que truene en el navegador (cabina, overlay, etc.) queda en la tabla `errores` de Supabase (*Table Editor → errores*). Se borran solos a los 90 días.
- **Respaldo automático**: cada domingo Supabase guarda una copia de cantos y diseños de cada equipo (tabla `respaldos`, últimas 8). Se descargan en *Equipo → Copias automáticas*. Usa la extensión `pg_cron`, que el SQL activa.
- **Oído privado**: el canal del Oído es privado; solo los miembros del equipo de la sala pueden mandar o recibir texto.

## Uso

**Voz:** presiona **Escuchar**. Lo que se detecta aparece como tarjeta: **Poner en pantalla** la manda al aire y la ✕ la descarta. Si el expositor dice "versículo 18" sin repetir el libro, se usa el último libro y capítulo que mencionó.

**Buscador** (`/`):

| Escribes | Sale |
| --- | --- |
| `jn 3 16` · `juan 3:16-18` · `1co 13` | Cita (un versículo, un rango o el capítulo completo) |
| `h246` · `himno 246` | Himno |
| `c7` · `coro 7` | Coro |
| `t: La fe que vence` | Tema del culto |
| `un pedazo de letra` | Busca en títulos y letras |

**Teclas** (con el cursor fuera de los campos de texto): `→` / `AvPág` para avanzar y `←` / `RePág` para regresar. Cualquier letra que escribas va al buscador.

## Cantos

En `/cantos` puedes capturarlos uno por uno o importar un archivo. Primero elige la pestaña Himnario o Coros, luego **Importar…**. Si un canto llega con un número que ya existe, se reemplaza.

**TXT**: cada canto empieza con `# número Título`, las estrofas se separan con una línea en blanco y la etiqueta va entre corchetes, que son opcionales:

```text
# 1 Mi primer canto
[Estrofa 1]
Primera línea
Segunda línea

[Coro]
Línea del coro
```

**JSON**: una lista de objetos. Se aceptan nombres en inglés o español:

```json
[{ "numero": 1, "titulo": "Mi primer canto", "letra": "Primera línea\nSegunda línea\n\n[Coro]\nLínea del coro" },
 { "number": 2, "title": "Otro", "sections": [{ "type": "chorus", "label": "Coro", "lines": ["..."] }] }]
```

### Leer de una foto

**Leer de una foto** lee una partitura de coro o una página del himnario y llena el editor para revisar antes de guardar. Todo pasa en el navegador y la foto no se sube a ningún lado:

1. Se juntan las hojas: la partitura admite hasta 30 y el himnario 2. Se agregan en tandas o una por una desde la cámara, y se reordenan o quitan antes de leer.
2. Cada hoja se achica y se lee una tras otra. En partituras se pasa a blanco y negro y se borran las líneas del pentagrama. En las hojas 2 en adelante se quita el título repetido arriba.
3. Se lee con Tesseract.js, un OCR gratis que se descarga de jsDelivr la primera vez.
4. `public/js/foto-texto.js` limpia el texto: junta sílabas ("a - le - lu - ya"), quita notas, acordes y créditos, y separa estrofas y coro.

En partituras con varias estrofas apiladas bajo el mismo pentagrama, el lector las puede mezclar, así que hay que revisarlas.

## Desarrollo

```bash
npm install        # solo para pruebas y para actualizar supabase-js
npm run dev        # http://localhost:5173  (sin config.js arranca en modo demo)
npm test
npm run vendor     # vuelve a empaquetar public/vendor/supabase.js
```

El **modo demo** (`?demo`, o `config.js` vacío) funciona sin base de datos con tres cantos de prueba, y solo sincroniza ventanas del mismo navegador.

## Notas

- La voz usa el reconocimiento del navegador: necesita Chrome o Edge y conexión a internet.
- La Biblia incluida es la **Reina-Valera 1909**, que es de dominio público (`public/data/rv1909.json`).
- Equipos: cantos, salas y diseños pertenecen a un equipo y los comparten todos sus miembros. Los administradores invitan o quitan personas y crean salas; los miembros operan la cabina y editan cantos y diseño. Al entrar, se aceptan solas las invitaciones hechas a tu correo (ya confirmado).
- Seguridad: los cantos solo los ve su equipo. El estado de una sala (lo que se proyecta) lo puede leer cualquiera que tenga el enlace, porque es lo mismo que se ve en las TVs. Solo su equipo puede cambiarlo.

## Créditos

- **Himnario y coros base** (`public/data/catalogo-base/`): vienen de los recursos de [Proyector LLDM](https://github.com/HuriTolentino/ProyectorLLDM), de **Huri Tolentino**, bajo su licencia PolyForm Noncommercial 1.0.0 (copia en esa carpeta). Por eso esos catálogos solo se pueden usar y compartir **sin fines de lucro**. En la app se ofrecen como opción en **Cantos**; cada equipo decide si los agrega.
- **Biblia:** Reina-Valera 1909 (dominio público).
- **Fuentes:** licencias libres, ver `public/fonts/LICENCIAS.txt`.
- **Íconos:** [Lucide](https://lucide.dev) (licencia ISC).
