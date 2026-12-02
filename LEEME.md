# Fantasy Liga

Página con la probabilidad de titular de cada jugador de Primera División, el once probable, el banquillo, los próximos partidos, las novedades de última hora, los mejores fichajes de la jornada y un comparador de jugadores.

Hay dos formas de alimentarla:

- **Manual (gratis, temporada actual):** tú colocas la alineación y los porcentajes en el panel de administración, y pegas o importas el calendario.
- **Con la API de API-Football:** el servidor descarga plantillas, minutos y calendario y calcula los porcentajes. El plan gratuito solo da las temporadas 2022 a 2024.

Se pueden combinar: la API sirve de punto de partida y después tú lo ajustas todo a mano. Mientras exista `data/manual.json`, la web usa lo manual.

No hace falta instalar nada, solo Node 20 o superior.

## Puesta en marcha

1. Copia `.env.example` como `.env` y rellena:
   - `ADMIN_TOKEN`: una clave larga que te inventes, para entrar en el panel.
   - `API_FOOTBALL_KEY`: tu clave de API-Football (opcional si trabajas solo en manual).
   - `SEASON`: solo cuenta para la API. El plan gratuito admite 2022, 2023 y 2024.
2. Opcional, para partir de datos reales: `npm run sync` (descarga equipos y plantillas de la temporada que pongas en `SEASON`).
3. Arranca: `npm start`
4. La web está en http://localhost:3000 y el panel en http://localhost:3000/admin.html

## Panel de administración

Entra con tu `ADMIN_TOKEN`. La primera vez elige:
- **Copiar los datos descargados de la API:** copia equipos, plantillas y porcentajes de lo que bajó `npm run sync`.
- **Empezar vacío:** creas tú los equipos y las plantillas.

Todo se guarda solo, unos segundos después de cada cambio (arriba a la derecha verás «Guardado»). La copia está en `data/manual.json`: guarda ese archivo para tener una copia de seguridad.

### Alineación
- Elige el equipo y el sistema (4-3-3, 4-4-2, 3-5-2, 5-3-2, 4-5-1, 3-4-3).
- **Arrastra** jugadores del banquillo a un hueco del campo, de un hueco a otro (se intercambian) o de vuelta al banquillo. En móvil o con teclado: toca un jugador y después un hueco.
- Agarra la ficha por la foto o por el nombre, no por el campo del porcentaje.
- Escribe el **porcentaje** directamente en cada ficha. Pulsa la etiqueta de estado para cambiar entre Disponible, Duda y Baja (la baja pone el porcentaje en 0).
- «Autocompletar por %» coloca a los mejores de cada posición.
- Cuando hay 11 jugadores colocados, la web muestra tu once. Si faltan, usa el once automático por porcentaje.

### Plantilla
- Edita nombre, posición, estado y porcentaje (con barra o con número) de cada jugador, o pásalo a otro equipo.
- Añade jugadores uno a uno o **pega una plantilla**: una línea por jugador, `Nombre; Posición; Porcentaje` (la posición puede ser POR, DEF, MED, DEL o portero, defensa, centrocampista, delantero; sin porcentaje se pone 60).

### Equipos
- Añade los recién ascendidos y cambia nombres y siglas.
- La «posición esperada» (1 es la mejor) sirve para calcular la dificultad de cada rival.

### Calendario
- **Descargar:** importa un calendario público en formato openfootball desde una dirección. Está puesta la de 2026-27. No he podido comprobar que ese archivo ya exista: si da error, usa el CSV.
- **CSV:** una línea por partido, `jornada; fecha; hora; local; visitante` y, si ya se jugó, `; golesLocal; golesVisitante`. La fecha puede ser 2026-08-16 o 16/08/2026. La hora es la de Madrid.
- Antes de importar verás una tabla para comprobar que cada nombre del calendario apunta a tu equipo (o crear uno nuevo). Importar reemplaza el calendario anterior.
- Después puedes cambiar fechas, equipos y resultados partido a partido. Pon el resultado cuando acabe cada partido para que salga de «próximos partidos».

### Novedades
- Publica novedades (rueda de prensa, entrenamiento, parte médico) indicando la fuente: Oficial, Declaración o Prensa. Puedes borrarlas.

## Cómo se calcula el porcentaje (modo API)

- 50% titularidades en los últimos 5 partidos del equipo.
- 25% minutos medios sobre 90.
- 15% si fue titular en el último partido.
- 10% riesgo de rotación.
- Baja o sanción: 0%. Duda: la mitad.

En modo manual el porcentaje es el que escribes tú.

## Llamadas a la API

El plan gratuito permite 100 al día y unas 10 por minuto. El servidor espera entre llamadas, guarda lo que ya descargó y cuenta las llamadas en `data/budget.json`. La primera sincronización puede tardar unos minutos, o repartirse en dos días.

## Cosas que debes comprobar antes de abrirla al público

- **Términos del proveedor:** si el plan gratuito permite uso comercial y mostrar sus fotos de jugadores.
- **Fotos:** si el proveedor las ofrece, se muestran; si no, queda una cara ilustrada.
- **Calendario 2026-27:** comprueba que lo importado coincide con el oficial de LaLiga.
- **Servidor:** para que otras personas la vean, hay que alojarla en un servidor que esté siempre encendido. Protege el panel con una clave larga y, si lo alojas, usa HTTPS.

## Tema claro / oscuro

La web es **clara por defecto**; el botón de la luna/sol de la cabecera cambia a oscuro y se recuerda en ese navegador (`public/theme.js`).
Todos los colores están en `public/brand.css`: `--accent` (verde para texto), `--accent-fill` (verde neón de la marca para botones) y el resto de variables, una vez para el tema claro y otra para el oscuro.
El logo lleva siempre su fondo oscuro para verse bien en ambos temas.

## Cargar plantillas que faltan

`data/squads-2026-27.json` trae las plantillas de Elche, Levante, Málaga, Deportivo, Espanyol y Racing, con un porcentaje de titular **estimado** a partir de la jerarquía de titulares publicada (Clave 90 · Importante 75 · Rotación 50 · Revulsivo 28 · Reserva 8). Para añadirlas a tus datos:

    npm run cargar-plantillas

Solo rellena los equipos que no tienen jugadores, hace copia de seguridad antes y se puede ejecutar más veces sin duplicar nada. Después reinicia el servidor y ajusta los porcentajes y lesionados en el panel. Racing y Málaga se basan en guías anteriores (septiembre/octubre): son los que más conviene revisar.

## Juego: reglas v2 (capitán, rareza, duelos)
- **Reglas por liga** (`leagues.rules`): las ligas existentes se quedan en `v1` y no cambian de puntos; las nuevas nacen en `v2`. El creador puede pasar su liga a v2 desde la propia pantalla de la liga (`POST /api/game/leagues/:id/rules`).
- **Once v2:** 1 punto por acierto, +3 con 10 y +5 con 11 (16 máx.). **Resultado:** 10 por club. **Rareza:** +5 si aciertas un resultado que acertó <25% de los votantes (mín. 5 votantes). **Capitán:** un club por jornada, ×2 (`PUT /api/game/leagues/:id/captain`), editable hasta que empiece su partido.
- **Duelos:** `GET /api/game/leagues/:id/duels`. Emparejamiento round-robin determinista (`src/duels.js`), 3/1/0 y 1 por descanso; solo cuentan jornadas completas.
- **Simulación:** `node src/simulate.js 300 20` compara v1 y v2 (correlación habilidad–puntos, prob. de que el mejor gane la liga, victorias del mejor en duelos).
- Tests: `npm test` (29).

## Copa del Rey en el juego
- `data/copa.json` (rondas 2–7, rivales con id 9101+, partidos con fecha en UTC). El juego lo lee solo: al cambiar el archivo se actualiza sin reiniciar.
- En la pestaña **Jornada** hay un selector **Liga | Copa del Rey**; se abre por defecto la competición del próximo partido. Cada liga sigue con sus 5 clubes: en cada ronda de Copa puntúan solo los que juegan y se avisa de los que descansan. Capitán, duelos y rareza funcionan igual.
- El 1/X/2 es el resultado a los **90 minutos**.
- Resultado: `PUT /api/game/admin/copa/ID` con `{"gh":0,"ga":2}` (cabecera de admin; con `{}` lo borra). ID = `copa2-9101-543` (ronda-local-visitante). También puedes escribirlo a mano en `copa.json`.
- Alineación oficial de un partido de Copa: igual que en Liga, con el ID de arriba.

## Publicar (URL para los amigos)
La app guarda cuentas y ligas en SQLite: necesita **disco persistente**. Incluye `Dockerfile` y `render.yaml` (Render, plan Starter ≈ 7 $/mes: New → Blueprint → tu repo; rellena `ADMIN_TOKEN` y `SITE_URL`). En Railway o Fly.io usa el `Dockerfile` con un volumen en `/data` y `DATA_DIR=/data`. Con `DATA_DIR`, los archivos de `data/` se copian al disco la primera vez; para cambiar luego `copa.json` en producción, edítalo en el disco (o bórralo para que se vuelva a copiar). Solución rápida desde tu ordenador: `npm start` y `cloudflared tunnel --url http://localhost:3000`.

### Prórroga y penaltis en la Copa
- **1/X/2:** siempre el resultado a los **90 minutos**. Un 1-1 a los 90 es «X», aunque luego gane uno en la prórroga.
- **Quién pasa de ronda:** cada jugador lo elige aparte (+5 puntos). Lo decide el resultado final de la eliminatoria, con prórroga y penaltis incluidos.
- **Cómo introducirlo tú:**
  - Gana uno a los 90 minutos: solo `{"gh":2,"ga":0}`; pasa el ganador automáticamente.
  - Empate a los 90: `{"gh":1,"ga":1,"pass":"away"}` (`"home"` si pasa el local, `"away"` si pasa el visitante). Mientras no pongas `pass`, el 1/X/2 y el once ya puntúan y el pase queda pendiente.
  - Mismo formato a mano en `data/copa.json` (campo `"pass"`).
- Los clubes que pierden la eliminatoria salen como «(eliminado)» en las rondas siguientes y no puntúan.
- Hay clasificación **Total / Liga / Copa del Rey** en la pestaña Ranking de cada liga.

## Render gratis sin perder datos
La base de datos se copia cifrada a un repo privado de GitHub y se recupera al arrancar. Guía paso a paso en `DESPLIEGUE-RENDER-GRATIS.md`. Variables: `BACKUP_REPO`, `BACKUP_TOKEN`, `BACKUP_SECRET`. Estado: `GET /api/game/admin/backup` (admin); `POST` fuerza una copia ahora.
