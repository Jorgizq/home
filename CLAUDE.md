# Diorama de la casa (Home Assistant)

Proyecto de Jorge: diorama de su piso para un panel de Home Assistant, siguiendo la guía
[danderik88/home-diorama](https://github.com/danderik88/home-diorama). Todo en **español**.
Rama de trabajo: `claude/intelligent-hypatia-tapfw6` (`main` solo tiene el escaneo y las fotos originales).

## Estado (actualizar al terminar cada tarea)
- ✅ Plano a partir de escaneo LiDAR + correcciones de Jorge → `casa/layout.json`
- ✅ Modelo Blender con muebles y acabados → `casa/modelo.py`
- ✅ 110 renders (noche, 33 capas de luz, 76 posiciones del sol) → `render/salida/`
- ✅ Áreas creadas en HA (planta "Vivienda"); ids en `layout.json` (`area_ha_id`)
- ✅ Tarjeta `ha/home-3d-card.js` v0.5.0 (`kiosk: <usuario>` oculta barra y menú sin HACS; encaja en pantalla `fit`; tono 2200–4000 K; panel con brillo y temperatura; pulsación larga = ventana de HA) (sol, luces con fundido, iconos, panel, tiempo, hora dorada/azul, hojas, murciélagos, aviones, golondrinas)
- ✅ HA enlazado al repo: clon parcial en `/config/www/diorama`; actualizar con `git -C www/diorama pull`
  y subir `?v=` del recurso `/local/diorama/ha/home-3d-card.js` cuando cambie la tarjeta (va por `?v=18`)
- ✅ Tablet en la pared (Samsung Galaxy Tab, Android): usuario `tablet`, app de HA, `kiosk: tablet`, `fit: cover`,
  pantalla activa y app fijada (pasos en `ha/INSTALAR.md`)
- ✅ Dispositivos de HA revisados (nov 2026): 24 TRADFRI (DIRIGERA por Matter), 6 mandos, Denon AVR-X1400H (salón),
  Sonos Era 300 ×2 en pareja (`media_player.oficina_oficina`, despacho), Epson (tendedero). Sin aspirador, persianas,
  clima ni sensores de puertas. Las luces **no** tienen área en HA (la tarjeta no la necesita).
- ✅ 2 regletas Shelly Power Strip 4 Gen4 en el despacho, un enchufe por aparato (`switch.despacho_*`, `sensor.despacho_*_potencia`
  / `_energia`), todas en el panel de Energía: Regleta 1 = Sonos 1, aire, libre, Sonos 2 · Regleta 2 = monitor derecho, mesa,
  dock ThinkPad, monitor izquierdo. El aire es el split de la antigua terraza (sobre la ventana del despacho).
- ✅ Tarjeta v0.6.0: aparatos en vivo (`render/salida/aparatos.json`): pantallas de los monitores y brillo en el escritorio,
  tele (color cambiante), notas en Denon y Sonos al reproducir, flechas de la mesa al moverse, aire soplando; el panel
  de la habitación muestra cada aparato con sus W y el total. Demo «Aparatos» en la pastilla del tiempo.
- ✅ Tele LG OLED65C1 en HA (LG webOS, 192.168.1.52, área Salón): `media_player.television` y `switch.television_pantalla`;
  en `casa/aparatos.json` y en el panel `dashboard-diorama` (`devices: {tele: media_player.television}`).
- ✅ Tarjeta v0.7.1: página de energía `custom:home-energy-card` (vista `energia` del panel `dashboard-diorama`):
  coste de cada aparato hoy / mes / año (deslizar), diorama pequeño con el coste por zona, factura por mes, dónde ahorrar.
  Tarifa en la configuración de esa tarjeta (no en el repo): Iberdrola Plan Estable 2.0TD 4,6 kW, 0,215 €/kWh con
  impuestos, 1,136 €/día fijo, 1.970 kWh/año, fondo de la casa 80 W. Medido = regletas; tele = 100 W × horas encendida;
  Echo = 3 W; «fondo sin medir» = 80 W − consumo mínimo habitual (percentil 20 por hora) de lo medido; «resto sin medir» = factura − todo lo demás.
  En el diorama, `energy: /dashboard-diorama/energia` pone la pastilla «⚡ … € hoy» (lee la tarifa de esa tarjeta).
- ✅ Alexa Devices conectada (Echo Dot → salón, detrás de la tele; Echo Show → cocina). Amazon la frena a menudo
  («too many requests»): no reintentar seguido.
- ✅ Tarjeta v0.8.0: `temperatures` pone etiquetas «🌡️ 22,6°» sobre el diorama (toque = historial). Salón:
  `sensor.echo_dot_de_jorge_temperatura` en `at: [0.74, 0.36]` (junto a la tele). Como Alexa se corta a ratos, enseña el
  último valor bueno hasta 1 h (más apagado pasados 20 min) y, al abrir con el sensor caído, lo busca en el historial.
- ✅ Tarjeta v0.8.1: todas las luces se pintan en un solo canvas (suma 'lighter') en vez de una `<img>` filtrada por luz:
  la tablet ya no se atasca al encender/apagar varias a la vez.
- ✅ 3 Shelly Plug M Gen3 (30 nov 2026): nevera (192.168.1.107), «Tele y Denon» (192.168.1.108: tele + Denon + Echo Dot)
  y lavavajillas (192.168.1.109). Falta el de la lavadora. Router, NAS, mini PC de HA y Dirigera NO van en Shelly.
- ✅ Tarjeta v0.9.0 (página de energía): tele medida por «Tele y Denon» (ya no 100 W × horas); nevera y lavavajillas;
  tarjeta «Lavados y consumo fijo» (lavados del lavavajillas sacados de la curva de potencia: `ciclos` en aparatos.json;
  % del motor de la nevera: `motor`; «siempre encendido»); barra de reparto con %. Fondo de la casa = **140 W**
  (`base_w: 140`, medido con Iberdrola: de madrugada nunca baja de ~120 W).
- ✅ Tarjeta v0.9.1: luces calculadas con **PowerCalc** (integración del Marketplace; 25 luces IKEA con perfil de su
  biblioteca → `sensor.luz_<luz>_potencia` / `_energia`). En `casa/aparatos.json` una entrada `luces_<habitación>` por
  habitación con `calculado: true` y `grupo: "Luces (N)"`: la página de energía la pinta como «calculado (PowerCalc)»;
  el panel de la habitación no la repite (ya lista cada luz) pero sí suma sus W al total.
- ✅ Tarjeta v0.10.0: tema claro de día (`theme: auto` por defecto; `light` / `dark` lo fuerzan), en el diorama y en la
  página de energía: tonos crema, pastillas y paneles claros. El suelo gris oscuro de los renders se pinta en crema en
  el navegador con la máscara `render/salida/suelo.png` (`python tools/suelo.py`: proyecta la planta + muros de 18 cm
  hasta el corte con la cámara de los iconos, sin Blender); las sombras quedan en un crema más oscuro. De noche, igual que antes.
- ✅ Tarjeta v0.11.0: `custom:home-panel-card`, panel de la casa para la tablet en vertical (vista `panel` del panel
  `dashboard-diorama`; en horizontal se reparte en tres columnas y todo se escala para caber en la pantalla): saludo y tiempo,
  pastillas (luces, W ahora, € hoy, trabajando, en casa), diorama pequeño solo para mirar, electrodomésticos (lavavajillas con
  tiempo restante, nevera, caldera, lavadora), energía de hoy, «Ahora» (app de la tele con su icono, atajos de fuentes, PS5,
  música con mandos), robot (espera a `vacuum:`) y luces encendidas. Netflix/Prime/HBO no dan el título a HA: solo la app.
- ✅ Caldera medida (1 dic 2026): el Shelly itinerante (192.168.1.111) ahora es «Caldera» (`sensor.caldera_potencia` / `_energia`,
  interruptor oculto, `initial_state: on` + `auto_on` 60 s). Entrada `caldera` en `casa/aparatos.json` (`motor` = parte del día en marcha).
- ✅ Tarjeta v0.12.0: robot Roborock Qrevo 2 Pro (`vacuum.tendedero_qrevo_2_pro_series`, 12 habitaciones = segmentos 1–12;
  `vacuum_rooms` en la vista `panel`). Tarjeta del robot con su base: «Limpiar…» → toda la casa o habitaciones + modo (select
  `cleaning_mode`: aspirar/fregar); limpiando: habitación actual, %, m², pausa/base. El robot se mueve por los dos dioramas
  (`vacuum:` también en `home-3d-card`): pide `roborock.get_vacuum_current_position` cada 3 s y lo proyecta con `robot.h` de
  `render/salida/aparatos.json` (homografía mm del robot → imagen; `tools/aparatos.py` la calcula desde `robot.mm_a_cm` de
  `casa/aparatos.json`, calibrada emparejando las habitaciones de su mapa con `layout.json`).
- ✅ Tarjeta v0.13.0 (página de energía con pasado): `history_energy: iberdrola:consumo_casa` (estadística importada a mano en
  HA con el consumo horario de Iberdrola, hoy 1 jun–30 nov 2026). Pestañas Día · Mes · Año con flechas ‹ › y «Hoy»; tocar un
  mes abre el mes y tocar un día, el día. Con datos de Iberdrola: total real, fondo del día = su hora más baja menos lo que ya
  se medía, «resto sin medir» (Iberdrola − medido − fondo) en las barras. Las horas de días de hace más de 7 días se piden al
  mirarlos. Para probar dentro de HA sin publicar: servir una copia con los `customElements.define` renombrados e importarla
  en la pestaña (scratchpad `energia/servir_tarjeta.py`).
- ✅ Tarjeta v0.13.1 (caldera bomba / quemador): `motor.quemador` (W) en `casa/aparatos.json` separa la bomba (~60 W, en
  marcha casi siempre) del quemador (>85 W, ráfagas de ~2 min). Panel: «Circulando» / «Quemando», la barra es el % de quemador
  y «N/día» los encendidos; la página de energía pone «bomba el X % · quemador el Y %, N encendidos al día».
- ⏳ Siguiente: contador de toda la casa (Shelly EM o Datadis → `total_energy`); válvulas IKEA LILJEBAGGE (temperatura por habitación) cuando salgan en España.

## Cómo trabajar desde el escritorio
- Para hablar con HA: navegador (Claude in Chrome). Desde el portátil de empresa la terminal no llega a HA; desde el Mac sí debería.
- Para renderizar en local: Blender 5.2 instalado y `render/renderizar.command` (Mac) o `renderizar.bat` (Windows).
  Sin Blender, `pip install bpy==5.2.3 trimesh shapely mapbox_earcut` y usar Blender como módulo de Python.
- Las imágenes de `render/salida/` se versionan en git (HA las baja con `git pull`).
- Cada cambio de la tarjeta: subir `VERSION` dentro del `.js` y avisar a Jorge de que suba `?v=` en Recursos.
- Aparatos (monitores, tele, altavoces, aire…): posición en cm y entidades en `casa/aparatos.json`; luego
  `python tools/aparatos.py` los proyecta a `render/salida/aparatos.json` (recupera la cámara de los iconos de `indice.json`, sin Blender).
  Ojo: los iconos se proyectaron a 1 m (focos/techo/colgantes) o a su z (máx. 1,20 m); los muros están cortados a 1,40 m.
- Probar la tarjeta antes de publicarla: servidor local con una copia de `render/salida/` y un `hass` simulado en Playwright.

## Estructura
| Ruta | Qué es |
|---|---|
| `casa/layout.json` | Plano: habitaciones (polígonos), aberturas, ventanas, muebles, orientación, cámara. **cm**, +Y = sur (fachada del salón), +X = oeste, origen esquina inferior izquierda del escaneo enderezado (giro 24,6°) |
| `casa/aparatos.json` | Aparatos dibujados en vivo y contados en la página de energía (tipo, x/y/z en cm, entidades de estado y potencia, `estimado_w`, `grupo`) → `tools/aparatos.py` |
| `casa/luces.json` | Puntos de luz (n, tipo, x/y/z en cm, entidad de HA o `null` = interruptor sin domótica) |
| `casa/modelo.py` | Construye la escena desde layout.json y renderiza (Blender como módulo `bpy` 5.2.3) |
| `render/casa.blend` + `render/renderizar.py` | Escena lista + script que genera todas las imágenes y `indice.json` (reanudable; `--solo`, `--max`, `--muestras`) |
| `render/salida/` | Imágenes publicadas que lee la tarjeta + `indice.json` (posiciones en imagen de luces/habitaciones, vectores de cámara) |
| `ha/home-3d-card.js` | Tarjetas Lovelace `custom:home-3d-card` (diorama), `custom:home-energy-card` (energía) y `custom:home-panel-card` (panel vertical); la configuración de cada una está en su comentario |
| `ha/INSTALAR.md`, `ha/ACTUALIZAR.md` | Instalación y actualización en HA |
| `tools/suelo.py` | Máscara del suelo alrededor de la casa (`render/salida/suelo.png`) para el tema claro |
| `tools/escaneo/` | Scripts del escaneo (rejillas, alzados, vista cenital, techo, mapa de luces) |
| `tools/ha/crear_areas.js` | Crea áreas/planta y asigna luces desde la consola del navegador de HA |
| `fotos/<habitación>/` | Fotos de referencia de cada estancia |

## Reglas y decisiones
- **La cámara es fija** (desde el oeste, 30° desde la vertical, girada 25°). Cambiarla obliga a re-renderizar todo.
- Qué obliga a re-renderizar: mueble/color/geometría → todo; luz nueva → solo su `luz_NN.jpg` (+ `indice.json`);
  cambiar entidad de una luz → solo `indice.json` (`renderizar.py --max 0`). Lo que se mueve (tiempo, robot…) se dibuja en vivo en la tarjeta.
- Tras cambiar `layout.json`/`luces.json`: reconstruir `render/casa.blend`
  (`python casa/modelo.py casa/layout.json /dev/null --techo --luces todas --blend render/casa.blend --sin-render`).
- Orientación real (OSM): fachada del salón a 183,8° (Calle del Ferrocarril, Madrid). Luces TRADFRI a ~2700 K.
- Antes de cambiar algo, enseñar a Jorge una imagen (render, plano o detalle), no código.
- Jorge usa un portátil Windows de empresa: PowerShell/curl **no** llegan a HA (bloqueo del equipo), solo el navegador.
  HA en `http://homeassistant.local` (sin puerto). Tiene también un Mac M1 (más potente para Blender).
- Nunca subir tokens al repo.

## Habitaciones (clave layout → área HA)
salon→salon · comedor→comedor · hall→hall · despacho→despacho · dormitorio_principal→dormitorio ·
dormitorio_2→segundo_dormitorio · distribuidor→distribuidor · bano_1→bano_grande · bano_2→bano_pequeno ·
cocina→cocina · pasillo→pasillo · tendedero→tendedero
