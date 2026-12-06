# Publicar en Render

**Escrito:** 2026-12-06, 05:00 (Santiago). **Estado:** nadie ha seguido estos pasos todavía. Lo marcado «sin confirmar» se ve en el primer intento.

**Para quién:** Walter. Todo lo que pasa en el panel de Render lo hace él. Ningún agente crea, cambia ni despliega nada en Render.

Los nombres de botones y campos están en inglés, como en el panel. Cada dato de Render se leyó en su documentación el 2026-12-06; los enlaces están al final.

## Qué se publica

| Qué | Sale de | Quién lo ve |
|---|---|---|
| La página web | La carpeta `web/`, entera | Cualquiera con el enlace |
| El proxy | La carpeta `proxy/` | Solo quien tenga la clave del proxy. `/salud` es abierta |

Tres reglas, decididas por Walter el 2026-12-06:

- Se publica solo la carpeta de la web. El resto del repositorio sigue privado.
- Ninguna subida a GitHub despliega sola.
- Publicar es un paso aparte, que haces tú en el panel.

## 1. Antes de crear los servicios

Se hace una vez.

1. **Decide el plan y la región del proxy.** Quien orquesta los escribe en `render.yaml`, donde hoy dice `PENDIENTE-WALTER`.
   - Plan: `free` es gratis, pero se apaga a los 15 minutos sin tráfico y tarda cerca de un minuto en volver. No sirve para medir rapidez. Los pagados parten en `0.5c-512mb`.
   - Región: `oregon`, `ohio`, `virginia`, `frankfurt` o `singapore`. Después de crear el servicio no se puede cambiar.
2. **Ten a mano tres claves:** la de Anthropic, la de Mistral y la de Inkling. Render las pide una sola vez, al crear.
3. **Genera la clave del proxy.** Es la que ElevenLabs va a mandar en cada pedido. Este comando escribe una clave nueva en tu pantalla:

   ```text
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```

   Guárdala en `.env` como `CLAVE_DEL_PROXY=...`. `.env` no va al repositorio. La misma clave se guarda después como secreto en ElevenLabs.
4. **Corre las pruebas.** Tienen que pasar todas:

   ```text
   node --test "proxy/**/*.test.ts" "despliegue/**/*.test.mjs"
   ```

5. **Pide el commit y la subida.** Render lee el repositorio desde GitHub.
6. **Avisa que vas a crear los servicios.** Entre los pasos 2.6 y 2.7 nadie sube nada a GitHub.

## 2. Crear los dos servicios

Toma unos 10 a 15 minutos (estimación, sin medir).

1. En el panel de Render: **New > Blueprint**.
2. **Connect**, junto al repositorio de este proyecto. Si no aparece, falta darle a Render acceso a ese repositorio en GitHub. Dale acceso solo a ese.
3. Escribe un nombre para el Blueprint y elige la rama `main`.
4. Render muestra lo que va a crear. Tienen que ser dos servicios: `examen-de-voz` y `examen-de-voz-proxy`. Si en vez de eso muestra errores, lo más probable es que `render.yaml` todavía diga `PENDIENTE-WALTER`.
5. Escribe las cuatro claves cuando las pida: `CLAVE_DEL_PROXY`, `ANTHROPIC_API_KEY`, `MISTRAL_API_KEY` e `INKLING_API_KEY`.
6. **Deploy Blueprint.** Desde aquí Render despliega: esta es la primera publicación.
7. **De inmediato:** en la página del Blueprint, **Settings**, pon **Auto Sync** en **No**. Sin esto, una subida que cambie `render.yaml` vuelve a desplegar.
8. En cada uno de los dos servicios, **Settings**: el campo **Auto-Deploy** tiene que decir **Off**. Viene así de `render.yaml`; se mira igual.

Qué esperar:

- El proxy queda arriba en uno o dos minutos.
- La web se publica solo si `web/` existe y pasa la revisión. Si no, su despliegue falla y no queda nada público. Es lo esperado mientras la web no esté lista: se publica después, con el paso 4.

## 3. Comprobar

Cambia `<proxy>` y `<web>` por las direcciones que muestra el panel.

1. **El proxy responde y tiene sus claves.**

   ```text
   curl.exe -s https://<proxy>/salud
   ```

   Tiene que devolver `"ok": true`, `"node": "v22.18.0"` y `"faltan": []`. Si `faltan` trae un nombre, esa clave no quedó escrita: se agrega en la página **Environment** del servicio. Si `node` dice otra versión, anótala: no es grave, pero no es la que se probó.

2. **La respuesta por partes no queda retenida.** Sirve cuando el proxy completo ya está desplegado. En PowerShell, primero pones la clave del proxy en una variable de esa ventana y después llamas:

   ```text
   $env:CLAVE_DEL_PROXY = "<la clave del proxy>"
   curl.exe -N -H "Authorization: Bearer $env:CLAVE_DEL_PROXY" https://<proxy>/salud/partes
   ```

   Tienen que aparecer cinco líneas, una cada medio segundo. Si aparecen las cinco juntas al final, Render las está reteniendo: avisa a quien orquesta, porque afecta la rapidez de las ocho configuraciones que pasan por el proxy.

3. **La web abre** en `https://<web>/`, cuando ya esté publicada.
4. **Una subida no despliega.** Después de la próxima subida normal a GitHub, mira la página **Deploys** de cada servicio: no tiene que aparecer un despliegue nuevo.
5. Quien orquesta anota las dos direcciones, el plan, la región y la versión de Node en `despliegue/direcciones.md`. De ahí las toma quien crea los agentes.

## 4. Publicar una versión nueva

Cada vez que quieras que lo publicado cambie.

1. Corre las pruebas del paso 1.4.
2. Si cambia la web, corre la revisión. Tiene que terminar sin hallazgos:

   ```text
   node despliegue/revisar.mjs web
   ```

   Render corre este mismo comando antes de publicar la web. Si encuentra una clave, un identificador de agente o un archivo que no es de página, el despliegue falla y sigue publicada la versión anterior.
3. Una persona mira lo que cambió en `web/`. La revisión no ve datos personales.
4. Pide el commit y la subida.
5. En el servicio que cambió, página **Deploys**: **Manual Deploy > Deploy latest commit**. La web y el proxy se despliegan por separado.
6. Si cambió `render.yaml`: en la página del Blueprint, **Manual sync**. Ojo: Render vuelve a desplegar los servicios que el cambio toca.
7. Repite las comprobaciones del paso 3 que correspondan.

No despliegues el proxy mientras hay llamadas corriendo: las llamadas en curso pueden cortarse (criterio de Claude, sin medir).

## 5. Volver atrás

1. En el servicio, página **Deploys**.
2. Busca el último despliegue que funcionaba y aprieta **Rollback**.
3. En la página de confirmación: **Rollback to this deploy**.

- No vuelve a construir: usa lo que se construyó esa vez. Es rápido.
- Usa las variables de ese despliegue. Si cambiaste una clave después, revisa `/salud`.
- Para volver a avanzar: **Manual Deploy > Deploy latest commit**.
- Si lo que hay que sacar es la primera publicación de la web y no hay una anterior a la cual volver: suspende el servicio desde su página **Settings** (sin confirmar en la documentación leída).

## 6. Si algo falla

| Qué ves | Causa más probable | Qué hacer |
|---|---|---|
| El Blueprint muestra errores en vez de la lista de servicios | `render.yaml` dice `PENDIENTE-WALTER` | Decidir plan y región, subir y repetir |
| El despliegue de la web falla | No existe `web/`, o la revisión encontró algo | Leer el registro del despliegue: dice el archivo, la línea y la regla |
| El despliegue de la web falla con «node: not found» o parecido | El entorno donde Render construye la web no trae Node | Avisar a quien orquesta: el comando de build se deja vacío y la revisión se corre a mano antes de cada despliegue |
| El despliegue del proxy falla porque no detecta un puerto | El proxy no está escuchando en `0.0.0.0` y en `PORT` | Avisar a quien orquesta. Es un error del código |
| `/salud` muestra nombres en `faltan` | Una clave no quedó escrita | Agregarla en **Environment** y desplegar de nuevo |
| Apareció un despliegue después de una subida | **Auto Sync** o **Auto-Deploy** quedó encendido | Apagarlos (pasos 2.7 y 2.8) y avisar |
| Se publicó algo que no debía | — | Volver atrás (paso 5) de inmediato y avisar |

## 7. Lo que no se hace

- No encender **Auto-Deploy** ni **Auto Sync**.
- No escribir claves en ningún archivo del repositorio, tampoco en `render.yaml`.
- No guardar en el repositorio la dirección que despliega al llamarla (el *deploy hook*): quien la tenga puede desplegar.
- No usar las herramientas de Render desde un agente.

## Sin confirmar

- Que Render lea un repositorio privado sin más pasos que conectarlo. Su página de GitHub dice que despliega «any repository you have access to».
- En qué pantalla exacta se escriben las cuatro claves. La documentación dice que las pide al crear.
- Que `PENDIENTE-WALTER` aparezca como error en el paso 2.4. Se eligió para eso, y no se ha probado.
- Que el entorno donde se construye la web traiga Node.
- Si guardar una variable en **Environment** despliega solo.
- Si el servicio de la web falla al crear, que el proxy se cree igual.
- Que la versión de Node salga de `.node-version` cuando el servicio usa una carpeta raíz propia.

## Fuentes

Leídas el 2026-12-06.

- Blueprint, campo por campo: https://render.com/docs/blueprint-spec
- Crear un Blueprint, *Auto Sync* y *Manual sync*: https://render.com/docs/infrastructure-as-code
- Despliegue automático y manual: https://render.com/docs/deploys
- Volver atrás: https://render.com/docs/rollbacks
- Carpeta raíz de un servicio: https://render.com/docs/monorepo-support
- Versión de Node: https://render.com/docs/node-version
- Puerto y dirección de un servicio web: https://render.com/docs/web-services
- Plan gratis: https://render.com/docs/free
- Conectar GitHub: https://render.com/docs/github
