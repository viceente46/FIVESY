# Render gratis sin perder cuentas ni ligas

**El problema:** Render gratis no tiene disco persistente. Cuando el servicio se duerme (a los ~15 min sin visitas) o se reinicia, se borra todo lo que no esté en el repositorio: cuentas, ligas y pronósticos.

**La solución (gratis):** la app guarda una copia **cifrada** de su base de datos en un repositorio **privado** de GitHub y la recupera sola al arrancar.
- Se guarda cada 30 s si hay cambios, y una última vez cuando Render la apaga.
- Si al arrancar no puede recuperar la copia (clave mal, GitHub caído…), **no arranca** en vez de empezar vacía: así nunca pisa tus datos.
- Solo se guarda la base de datos del juego. **Tus plantillas, calendario y `data/*.json` siguen saliendo del repositorio del código y no se tocan.**

## Pasos (10 minutos, una sola vez)

1. **Repo privado para las copias.** GitHub → New repository → nombre `fivesy-datos` → **Private** → Create.
2. **Token.** GitHub → Settings → Developer settings → Personal access tokens → *Fine-grained tokens* → Generate new token.
   - Repository access: *Only select repositories* → `fivesy-datos`.
   - Permissions → Repository permissions → **Contents: Read and write**.
   - Expiration: 1 año (apunta la fecha para renovarlo). Copia el token (empieza por `github_pat_`).
3. **Render** → tu servicio → *Environment* → añade:
   - `BACKUP_REPO` = `viceente46/fivesy-datos`
   - `BACKUP_TOKEN` = el token del paso 2
   - `BACKUP_SECRET` = una frase larga inventada por ti. **Guárdala**: sin ella no se pueden recuperar las copias.
   - (`ADMIN_TOKEN` y `SITE_URL` ya los tienes.)
4. Sube estos cambios a GitHub; Render redespliega solo.
5. **Comprueba** que va: en los *Logs* de Render debe salir `[copia] activada`. O abre
   `https://TU-APP.onrender.com/api/game/admin/backup` con la cabecera de admin: `enabled: true`.
   Crea una cuenta de prueba, espera 1 minuto y mira el repo `fivesy-datos`: debe aparecer `game.db.enc`.

## Para que no tarde en despertar (opcional, gratis)
Render gratis duerme la web a los 15 min y tarda ~1 min en despertar (los datos no se pierden). Para que esté siempre despierta: crea un monitor gratuito en UptimeRobot (o cron-job.org) que abra `https://TU-APP.onrender.com/` cada 5 minutos. Los ~750 h gratuitas al mes de Render cubren un servicio encendido todo el mes.

## Qué conviene saber
- Se pueden perder como mucho ~30 s de actividad si Render mata el servicio de golpe sin avisar.
- Cada copia es un commit en `fivesy-datos` (≈150 KB). No hace falta limpiarlo.
- Los cambios que hagas en el **panel de admin de Render** (plantillas, calendario) se pierden al reiniciar, porque esos archivos vienen del repo del código. Edítalos en tu ordenador y súbelos con git; el calendario además se actualiza solo.
- Los resultados de Copa que pongas con `PUT /api/game/admin/copa/ID` **sí** se conservan (van dentro de la copia de la base de datos).
- Para restaurar a mano una copia vieja: el historial de commits de `fivesy-datos` guarda todas las versiones.
