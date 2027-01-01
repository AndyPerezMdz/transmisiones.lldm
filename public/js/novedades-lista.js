// Lista de novedades (la usan la app y el manual). La más nueva va ARRIBA.
// Para cada versión nueva: súbela en js/version.js (VERSION) y agrega aquí su entrada.
// donde: en qué parte de la app está; ir: a qué página lleva el botón (se le agrega la sala abierta).
export const NOVEDADES = [
  { version: '1.14.1', fecha: '2026-12-31', titulo: 'Separar el video', items: [
    { icono: 'pantalla', titulo: 'Separar el video en otra ventana', texto: 'El botón junto a “Ver en grande” saca la vista a una ventana aparte, como el proyector de OBS. Con “OBS en vivo” es la imagen real de OBS: sirve para compartirla en Meet o mandarla a otra pantalla (sin sonido).', donde: 'Cabina → vista previa, abajo a la derecha', ir: '/control' }
  ] },
  { version: '1.14.0', fecha: '2026-12-31', titulo: 'Videos de YouTube', items: [
    { icono: 'play', titulo: 'Video en pantalla completa', texto: 'Pega el enlace o el código para insertar de YouTube y sale en OBS (con sonido) y en las TVs (sin sonido). Puede empezar ahora o quedar listo para una hora; si una pantalla se recarga, sigue donde iba. Hay que darle “Actualizar caché” a las fuentes de OBS una vez.', donde: 'Cabina → pestaña Video', ir: '/control' }
  ] },
  { version: '1.13.1', fecha: '2026-12-28', titulo: 'Lo que dice, a la vista', items: [
    { icono: 'texto', titulo: 'Lo que dice el expositor', texto: 'En Sugerencias se ve lo que va diciendo, de arriba hacia abajo y con todo el espacio libre. Si subes a leer algo anterior, no te mueve; “Ir a lo último” te regresa.', donde: 'Cabina → Sugerencias', ir: '/control' },
    { icono: 'detener', titulo: 'El contador del culto se detiene', texto: 'Clic en el contador rojo de arriba → Terminar el culto. También se detiene solo si cierran OBS (a los 10 minutos). Si después pones algo, vuelve a contar desde ahí.', donde: 'Cabina, arriba junto a la hora', ir: '/control' },
    { icono: 'coro', titulo: 'Fotos del himnario más limpias', texto: 'Ya no se confunde con lo que se transparenta de la otra cara de la hoja, lee mejor las fotos chicas de WhatsApp, y si el himno ya viene en el himnario base pone esa letra (sin errores), con opción de regresar a lo que leyó.', donde: 'Cantos → Leer de una foto', ir: '/cantos' }
  ] },
  { version: '1.13.0', fecha: '2026-12-28', titulo: 'Más seguro y sin pisarse', items: [
    { icono: 'escudo', titulo: 'Puente con OBS blindado', texto: 'Las órdenes a OBS (transmitir, cámaras) ya no se pueden grabar y volver a mandar, y la contraseña de OBS ya no se puede adivinar escuchando. Hay que darle “Actualizar caché” a las fuentes de OBS una vez.', donde: 'OBS → fuentes de Navegador' },
    { icono: 'refrescar', titulo: 'Dos cabinas a la vez', texto: 'Si dos computadoras tienen abierta la cabina, cada una ve lo que pone la otra. Ya no se regresan al aire cosas que alguien quitó.', donde: 'Cabina', ir: '/control' },
    { icono: 'camara', titulo: 'La prueba de Cámaras se quita sola', texto: 'Probar en OBS se apaga sola a los 20 minutos, aunque nadie la quite.', donde: 'Cámaras → Probar en OBS', ir: '/camaras' },
    { icono: 'aviso', titulo: 'Arranca aunque el wifi no tenga internet', texto: 'Si la red no contesta en unos segundos, la app abre con lo último que guardó en vez de quedarse esperando.', donde: 'Todas las páginas' }
  ] },
  { version: '1.12.0', fecha: '2026-12-27', titulo: 'Leer cantos de una foto, mejor', items: [
    { icono: 'coro', titulo: 'Entiende el himnario', texto: 'Separa las estrofas por el número suelto, reconoce CORO arriba del coro y quita la cita bíblica y el pie de página. Si en la página vienen dos o tres himnos, escoges cuál pasar al editor.', donde: 'Cantos → Leer de una foto', ir: '/cantos' },
    { icono: 'texto', titulo: 'Partituras más limpias', texto: 'Junta las sílabas sueltas ("Cier ta men te" → "Ciertamente"), separa palabras pegadas ("deDios"), quita autores y créditos, y lee cada hoja de dos formas para quedarse con la mejor.', donde: 'Cantos → Leer de una foto', ir: '/cantos' }
  ] },
  { version: '1.11.0', fecha: '2026-12-27', titulo: 'Transmisión más tranquila', items: [
    { icono: 'tv', titulo: 'Transmisión rediseñada', texto: 'El en vivo al frente (estado, calidad de la señal y botones grandes) y la preparación como lista de pendientes con palomitas.', donde: 'Cabina → menú ⋯ → Transmisión de YouTube', ir: '/transmision' },
    { icono: 'aviso', titulo: 'EN VIVO en la cabina', texto: 'Junto al semáforo sale EN VIVO con el tiempo (o “YouTube: llega la señal”) mientras alguien tenga abierta la página de Transmisión.', donde: 'Cabina, arriba', ir: '/control' },
    { icono: 'detener', titulo: 'Termina solo al detener OBS', texto: 'Los en vivo nuevos terminan solos cuando OBS deja de mandar la señal, aunque se haya vencido el permiso de YouTube (se puede apagar al programarlo).', donde: 'Transmisión → Programar uno nuevo', ir: '/transmision' },
    { icono: 'texto', titulo: 'Manual con capturas nuevas', texto: 'Transmisión, Revisar el sistema, la barrita de avisos y los estilos ya salen en el manual.', donde: 'Menú ⋯ → Manual de usuario' }
  ] },
  { version: '1.10.1', fecha: '2026-12-27', titulo: 'Quién transmite', items: [
    { icono: 'escudo', titulo: 'Papel Transmitir', texto: 'La transmisión de YouTube solo la ven los administradores y quien tenga el papel Transmitir. No se le da a nadie solo: un administrador lo marca en Equipo.', donde: 'Equipo → personas', ir: '/equipo' },
    { icono: 'salir', titulo: 'Salir de YouTube', texto: 'En Transmisión, “Salir de YouTube” cierra la cuenta del canal en esa computadora (y le quita el permiso a la app).', donde: 'Transmisión → Cuenta de YouTube', ir: '/transmision' }
  ] },
  { version: '1.10.0', fecha: '2026-12-27', titulo: 'YouTube desde la app', items: [
    { icono: 'tv', titulo: 'Transmisión de YouTube', texto: 'Entra con la cuenta del canal, programa el en vivo (título, hora, quién lo ve, miniatura), y la app le pone a OBS la clave de YouTube. El día del culto: Mandar señal, revisar que llegue bien y Empezar en vivo con un botón.', donde: 'Cabina → menú ⋯ → Transmisión de YouTube', ir: '/transmision' },
    { icono: 'camara', titulo: 'Sin marco', texto: 'En la fila de Cámaras de la cabina, “Sin marco” quita el marco y el fondo de la transmisión sin mover las cámaras. Si quedó prendida una prueba de Diseño → Cámaras, la cabina lo dice.', donde: 'Cabina → fila Cámaras', ir: '/control' },
    { icono: 'enlace', titulo: 'Cómo saber la IP de OBS', texto: 'En la conexión directa, debajo de la IP vienen los pasos para encontrarla.', donde: 'Cabina → Ajustes de la sala → Sin internet', ir: '/control' }
  ] },
  { version: '1.9.0', fecha: '2026-12-27', titulo: 'El sistema se cuida solo', items: [
    { icono: 'escudo', titulo: 'Revisar el sistema y simulacro', texto: 'Revisa internet, OBS, la conexión directa, el micrófono, los cantos y el respaldo sin poner nada en pantalla. El simulacro pone 30 segundos de prueba y confirma que todo llegó.', donde: 'Cabina → menú ⋯ → Revisar el sistema', ir: '/control' },
    { icono: 'aviso', titulo: 'Barrita de avisos', texto: 'Arriba de la cabina aparece solo cuando algo falla: sin internet, OBS sin fuentes, versión vieja en OBS o el micrófono callado. Cada problema queda anotado con su hora.', donde: 'Cabina, arriba', ir: '/control' },
    { icono: 'calendario', titulo: 'Historial del diseño', texto: 'Las últimas 40 veces que se guardó el diseño y quién lo hizo; regresas a cualquiera.', donde: 'Diseño → Historial (abajo)', ir: '/diseno' },
    { icono: 'refrescar', titulo: 'Respaldos con un clic', texto: 'Cada copia semanal tiene Restaurar, y los administradores pueden hacer una copia cuando quieran.', donde: 'Equipo → Respaldos', ir: '/equipo' },
    { icono: 'editar', titulo: 'Nota para el siguiente turno', texto: 'Quien abra la cabina después ve tu nota y lo que ya está listo (orden, tema, letreros).', donde: 'Cabina → menú ⋯', ir: '/control' },
    { icono: 'play', titulo: 'Arranque de un clic', texto: 'Abre la cabina, la letra en la TV, el Oído y la imagen de OBS con un solo botón.', donde: 'Salas → Arranque', ir: '/arranque' },
    { icono: 'paleta', titulo: 'Estilo del sistema', texto: 'Elige cómo se ve la app para ti: Actual, Noche y oro, Atril o Consola oscura.', donde: 'Mi perfil → Estilo del sistema', ir: '/perfil' },
    { icono: 'texto', titulo: 'Manual en cada ventana', texto: 'Cada ventana trae un enlace a su parte del manual, y el manual siempre es el de la versión que usas.', donde: 'Abajo de cada ventana' }
  ] },
  { version: '1.8.0', fecha: '2026-12-27', titulo: 'Aunque se vaya el internet', items: [
    { icono: 'enlace', titulo: 'Conexión directa con OBS', texto: 'Si se va el internet, la cabina sigue mandando todo a OBS por la red de aquí. La app también abre sin internet.', donde: 'Cabina → Ajustes de la sala → Sin internet', ir: '/control' },
    { icono: 'subtitulos', titulo: 'Subtítulos en la transmisión', texto: 'Lo que se escucha sale como subtítulo en OBS. Su diseño y lugar se eligen como cualquier letrero.', donde: 'Cabina → ⋯ de Sugerencias → Subtítulos', ir: '/control' },
    { icono: 'compartir', titulo: 'Resumen del culto', texto: 'Quién participó, el tema, himnos, coros y citas, listo para WhatsApp o PDF.', donde: 'Cabina → ⋯ de Sugerencias → Resumen del culto', ir: '/control' },
    { icono: 'coro', titulo: 'Coros completos', texto: 'El coro se repite solo después de cada estrofa, como se canta.', donde: 'Al poner un coro' }
  ] },
  { version: '1.7.0', fecha: '2026-12-20', titulo: 'Sencillo o Completo', items: [
    { icono: 'capas', titulo: 'Modo Sencillo y modo Completo', texto: 'Sencillo enseña lo necesario con todo explicado; Completo, todas las herramientas.', donde: 'Menú ⋯ → Cambiar de modo' },
    { icono: 'camara', titulo: 'Cámaras: acomodos, marcos y guía', texto: 'Arma acomodos de cámaras (lado a lado, recuadro…) y la cabina mueve las cámaras en OBS con un botón.', donde: 'Diseño → Cámaras', ir: '/camaras' }
  ] }
];
