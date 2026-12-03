/*
 * home-3d-card · diorama de la casa para Home Assistant
 *
 * Apila imágenes pre-renderizadas en Blender (render/salida/):
 *   - de día, las dos imágenes de sol más cercanas a la posición real de sun.sun, fundidas
 *   - al atardecer funde con la imagen de noche
 *   - encima, la capa de cada luz encendida (se suma a la imagen: mix-blend-mode plus-lighter),
 *     con el brillo y la temperatura de color reales de la bombilla
 *   - iconos de luz (toque = encender/apagar) y zonas de habitación (toque = panel con sus luces)
 *
 * Configuración mínima:
 *   type: custom:home-3d-card
 *   path: /local/home-3d/
 * Opcionales:
 *   sun: sun.sun
 *   icons: true            # mostrar iconos de luz
 *   rooms: true            # zonas táctiles de habitación
 *   weather: weather.casa  # entidad del tiempo (por defecto, la primera weather.* que haya)
 *   effects: true          # lluvia, nieve, nubes, niebla, tormenta, hojas, golondrinas, murciélagos y aviones
 *   devices:               # aparatos dibujados en vivo (render/salida/aparatos.json): monitores, tele, música, mesa, aire
 *     tele: media_player.lg_c1   # cambia la entidad de un aparato por su id · devices: false = sin aparatos
 *   energy: /dashboard-diorama/energia   # pastilla «⚡ … € hoy» que abre la página de energía (custom:home-energy-card)
 *   temperatures:          # etiquetas «🌡️ 22,6°» sobre el diorama (toque = historial del sensor)
 *     - entity: sensor.echo_dot_de_jorge_temperatura
 *       at: [0.74, 0.36]   # posición en la imagen (0..1); o `room: salon` para ponerla en el centro de esa habitación
 *                          # Si el sensor se queda «no disponible» (Alexa se corta a ratos), sigue mostrando el último
 *                          # valor bueno durante una hora.
 *   fit: contain           # contain = cabe entera en la pantalla (por defecto) · cover = llena la pantalla recortando bordes
 *                          # · width = ocupa todo el ancho (como antes)
 *   header: 56px           # alto de la barra de HA que hay que descontar (0 con kiosk-mode)
 *   kiosk: tablet          # oculta la barra de arriba y el menú lateral de HA (sin HACS):
 *                          #   true = para todos · nombre de usuario (o lista) = solo para ese usuario
 *                          #   Para editar el panel en ese dispositivo, añade ?editar a la dirección.
 *   theme: auto            # auto = tonos crema claros de día y oscuros de noche · light · dark
 *                          # (también en custom:home-energy-card)
 *   vacuum: vacuum.roborock   # el robot moviéndose por el diorama mientras limpia (Roborock; calibración en aparatos.json)
 * Tocar la pastilla del tiempo (abajo a la izquierda) prueba los efectos aunque no esté lloviendo.
 */
const VERSION = '0.13.1';

// Tema claro: ¿de día? (sol por encima del horizonte), salvo que la configuración fuerce uno.
const temaClaro = (config, el) => (config.theme === 'light' || ((config.theme || 'auto') === 'auto' && el > 0));

function cargarImagen(src) {
  return new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = src; });
}

// De día, el suelo gris oscuro que rodea la casa en los renders se pinta en tonos crema sin volver a renderizar:
// render/salida/suelo.png (tools/suelo.py) marca dónde está el suelo; las sombras quedan en un crema más oscuro.
const SueloCrema = {
  _mascaras: new Map(), _urls: new Map(), _listas: new Map(),
  mascara(path) {
    if (!this._mascaras.has(path)) {
      this._mascaras.set(path, cargarImagen(`${path}suelo.png?v=${VERSION}`).then((img) => {
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
        const d = x.getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(c.width * c.height);
        for (let i = 0; i < a.length; i++) a[i] = d[i * 4];
        return { w: c.width, h: c.height, a };
      }).catch(() => null));  // sin suelo.png: se queda el suelo del render
    }
    return this._mascaras.get(path);
  },
  ya(path, archivo) { return this._listas.get(path + archivo) || null; },  // la URL si ya está preparada
  url(path, archivo) {
    const k = path + archivo;
    if (!this._urls.has(k)) {
      const prep = (async () => {
        const [m, img] = await Promise.all([this.mascara(path), cargarImagen(path + archivo)]);
        if (!m || img.naturalWidth !== m.w || img.naturalHeight !== m.h) return path + archivo;
        const c = document.createElement('canvas'); c.width = m.w; c.height = m.h;
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
        const datos = x.getImageData(0, 0, m.w, m.h), p = datos.data, a = m.a;
        for (let j = 0, i = 0; j < a.length; j++, i += 4) {
          if (!a[j]) continue;
          const t = Math.min(1, Math.max(0, (Math.max(p[i], p[i + 1], p[i + 2]) - 31) / 18)), f = a[j] / 255;
          p[i] += (206 + 32 * t - p[i]) * f; p[i + 1] += (195 + 36 * t - p[i + 1]) * f; p[i + 2] += (181 + 40 * t - p[i + 2]) * f;
        }
        x.putImageData(datos, 0, 0);
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
        return blob ? URL.createObjectURL(blob) : path + archivo;
      })().catch(() => path + archivo).then((u) => { this._listas.set(k, u); return u; });
      this._urls.set(k, prep);
      if (this._urls.size > 10) {  // el sol se mueve: olvidar las más antiguas
        const viejo = this._urls.keys().next().value, u = this._listas.get(viejo);
        this._urls.delete(viejo); this._listas.delete(viejo);
        if (u && u.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(u), 5000);
      }
    }
    return this._urls.get(k);
  },
};

class Home3dCard extends HTMLElement {
  setConfig(config) {
    if (!config.path) throw new Error('Falta "path" (carpeta con indice.json y las imágenes)');
    this._config = { sun: 'sun.sun', icons: true, rooms: true, effects: true, fit: 'contain', ...config };
    this._path = this._config.path.endsWith('/') ? this._config.path : this._config.path + '/';
    this._firma = '';
    if (!this._root) this._montar();
    this._cargarIndice();
  }

  getCardSize() { return 8; }

  set hass(hass) {
    this._hass = hass;
    this._kiosko();
    if (!this._indice) return;
    this._pintarTemperaturas();
    if (this._robotMapa) this._robotMapa.poner(hass, this._config.vacuum);
    if (this._pastillaEnergia) {
      this._iniciarEnergia();
      if (Date.now() - (this._energiaPintada || 0) > 30e3) this._pintarEnergia();
    }
    // Solo redibuja si ha cambiado algo que la tarjeta usa (HA manda muchas actualizaciones por segundo).
    const firma = this._entidades().map((e) => {
      const s = hass.states[e];
      if (!s) return '';
      if (e === this._config.sun) return `${Math.round(s.attributes.azimuth)}|${Math.round(s.attributes.elevation * 2)}`;
      if (e.startsWith('weather.')) return `${s.state}|${s.attributes.temperature}|${s.attributes.wind_speed}|${s.attributes.wind_bearing}`;
      return `${s.state}|${s.attributes.brightness || ''}|${s.attributes.color_temp_kelvin || ''}`;
    }).join(';') + '#' + this._firmaAparatos();
    const fPanel = this._firmaPanel();  // los vatios cambian a menudo: solo refrescan el panel abierto
    if (firma === this._firma) {
      if (fPanel !== this._fPanel) { this._fPanel = fPanel; if (this._panelAbierto && !this._arrastrando) this._abrirPanel(this._panelAbierto); }
      return;
    }
    this._firma = firma; this._fPanel = fPanel;
    this._pintar();
  }

  // ---------- montaje ----------
  _montar() {
    this._root = this.attachShadow({ mode: 'open' });
    this._root.innerHTML = `
      <style>
        :host { display: block; }
        ha-card { overflow: hidden; background: #111; position: relative; }
        .escena { position: relative; width: 100%; }
        /* encajar en la pantalla: el alto disponible es la ventana menos la barra de HA */
        ha-card.ajustar { height: calc(100vh - var(--cabecera)); height: calc(100dvh - var(--cabecera));
                          display: flex; align-items: center; justify-content: center; }
        ha-card.contain .escena { flex: none; width: min(100%, calc((100vh - var(--cabecera)) * var(--ar)));
                                  width: min(100%, calc((100dvh - var(--cabecera)) * var(--ar))); }
        ha-card.cover .escena { flex: none; width: max(100%, calc((100vh - var(--cabecera)) * var(--ar)));
                                width: max(100%, calc((100dvh - var(--cabecera)) * var(--ar))); }
        .escena img { position: absolute; inset: 0; width: 100%; height: 100%; display: block;
                      user-select: none; -webkit-user-drag: none; pointer-events: none; }
        canvas.luces { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; mix-blend-mode: plus-lighter; }
        .sol, .noche { transition: opacity 1.5s; }
        .tinte { position: absolute; inset: 0; pointer-events: none; mix-blend-mode: soft-light; transition: opacity 2s, background 2s; }
        svg { position: absolute; inset: 0; width: 100%; height: 100%; }
        .zona { fill: transparent; stroke: transparent; cursor: pointer; }
        .zona:hover { fill: rgba(255,255,255,.06); }
        .icono { position: absolute; width: 22px; height: 22px; margin: -11px 0 0 -11px; border-radius: 50%;
                 border: 2px solid rgba(255,255,255,.85); background: rgba(20,20,20,.45); cursor: pointer;
                 box-shadow: 0 1px 4px rgba(0,0,0,.5); transition: background .3s, box-shadow .3s; padding: 0; }
        .icono.on { background: #ffc46b; box-shadow: 0 0 10px 3px rgba(255,190,90,.7); }
        .panel { position: absolute; left: 50%; top: 50%; transform: translate(-50%,-50%); min-width: 220px;
                 background: rgba(28,28,30,.92); color: #eee; border-radius: 14px; padding: 12px 14px;
                 font: 14px/1.4 var(--paper-font-body1_-_font-family, system-ui, sans-serif); box-shadow: 0 6px 24px rgba(0,0,0,.5); }
        .panel h3 { margin: 0 0 8px; font-size: 16px; font-weight: 600; }
        .panel .fila { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 0;
                       border-top: 1px solid rgba(255,255,255,.08); cursor: pointer; }
        .panel .estado { font-size: 12px; opacity: .7; }
        .panel .fila.on .estado { color: #ffc46b; opacity: 1; }
        .panel .cerrar { position: absolute; top: 6px; right: 10px; cursor: pointer; opacity: .6; font-size: 18px; }
        .panel .lista { max-height: 60vh; overflow-y: auto; }
        .panel .luzfila { border-top: 1px solid rgba(255,255,255,.08); }
        .panel .luzfila .fila { border-top: 0; }
        .panel .mandos { display: grid; gap: 4px; padding: 0 0 8px; }
        .panel .mandos label { display: flex; align-items: center; gap: 8px; font-size: 13px; opacity: .85; }
        .panel input[type=range] { flex: 1; accent-color: #ffc46b; min-width: 150px; }
        .panel input.kelvin { accent-color: #ffe2b0; background: linear-gradient(90deg, #ffb14e, #fff4e6); border-radius: 4px; height: 6px; }
        .aviso { color: #ccc; padding: 16px; font: 14px system-ui, sans-serif; }
        canvas.aparatos { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
        canvas.aparatos.brillo { mix-blend-mode: plus-lighter; }
        .panel h3 .total { float: right; margin-left: 16px; margin-right: 18px; font-size: 13px; font-weight: 500; color: #ffc46b; }
        .panel .seccion { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; opacity: .5; padding: 8px 0 2px; }
        canvas.clima { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
        .destello { position: absolute; inset: 0; background: #dfe8ff; opacity: 0; pointer-events: none; mix-blend-mode: screen; }
        .pastillas { position: absolute; left: 2%; bottom: 3%; display: flex; gap: 8px; }
        .tiempo.energia b { color: #ffc46b; }
        .termo { position: absolute; transform: translate(-50%,-50%); display: flex; align-items: center; gap: 4px;
                 padding: 4px 10px 4px 7px; border-radius: 999px; border: 0; background: rgba(20,20,22,.62); color: #eee;
                 font: 600 13px/1 var(--paper-font-body1_-_font-family, system-ui, sans-serif); cursor: pointer;
                 backdrop-filter: blur(4px); box-shadow: 0 1px 4px rgba(0,0,0,.4); white-space: nowrap; transition: opacity .4s; }
        .termo .icono-t { font-size: 15px; } .termo.viejo { opacity: .55; }
        .tiempo { display: flex; align-items: center; gap: 8px; padding: 6px 12px;
                  border-radius: 999px; border: 0; background: rgba(20,20,22,.6); color: #eee; cursor: pointer;
                  font: 600 14px/1 var(--paper-font-body1_-_font-family, system-ui, sans-serif); backdrop-filter: blur(6px); }
        .tiempo .icono-t { font-size: 18px; } .tiempo .demo { font-size: 11px; font-weight: 500; color: #ffc46b; }
        /* tema claro (de día): tonos crema */
        ha-card.claro { background: #eee7dd; }  /* el crema del suelo al sol: sin costura donde acaba la imagen */
        ha-card.claro .tiempo, ha-card.claro .termo { background: rgba(255,251,246,.82); color: #2b2723;
                       box-shadow: 0 4px 16px rgba(80,60,35,.18); backdrop-filter: blur(10px); }
        ha-card.claro .tiempo .demo, ha-card.claro .tiempo.energia b { color: #e08a10; }
        ha-card.claro .panel { background: rgba(251,248,243,.95); color: #2b2723; box-shadow: 0 12px 40px rgba(80,60,35,.25);
                               border: 1px solid #fff; border-radius: 20px; }
        ha-card.claro .panel .fila, ha-card.claro .panel .luzfila { border-top-color: rgba(43,39,35,.08); }
        ha-card.claro .panel .fila.on .estado, ha-card.claro .panel h3 .total { color: #e08a10; }
        ha-card.claro .panel input[type=range] { accent-color: #f29a1f; }
        ha-card.claro .icono:not(.on) { background: rgba(255,255,255,.35); box-shadow: 0 2px 6px rgba(80,60,35,.25); }
        ha-card.claro .aviso { color: #6b625a; }
      </style>
      <ha-card><div class="escena"><div class="aviso">Cargando el diorama…</div></div></ha-card>`;
    this._escena = this._root.querySelector('.escena');
  }

  async _cargarIndice() {
    try {
      const r = await fetch(`${this._path}indice.json?v=${VERSION}`, { cache: 'no-cache' });
      this._indice = await r.json();
      this._listaAparatos = [];
      if (this._config.devices !== false) {
        const ra = await fetch(`${this._path}aparatos.json?v=${VERSION}`, { cache: 'no-cache' }).catch(() => null);
        if (ra && ra.ok) { const j = await ra.json(); this._listaAparatos = j.aparatos || []; this._calibRobot = j.robot || null; }
      }
    } catch (e) {
      this._escena.innerHTML = `<div class="aviso">No encuentro ${this._path}indice.json</div>`;
      return;
    }
    const [w, h] = this._indice.resolucion;
    this._escena.innerHTML = '';
    this._escena.style.aspectRatio = `${w} / ${h}`;
    const card = this._root.querySelector('ha-card'), fit = this._config.fit;
    card.className = fit === 'contain' || fit === 'cover' ? `ajustar ${fit}` : '';
    card.style.setProperty('--ar', (w / h).toFixed(4));
    const cab = this._config.header ?? 'var(--header-height, 56px)';
    card.style.setProperty('--cabecera', typeof cab === 'number' ? `${cab}px` : cab);
    this._solA = this._img('sol'); this._solB = this._img('sol');
    this._noche = this._img('noche'); this._noche.src = this._path + 'noche.jpg';
    this._tinte = document.createElement('div'); this._tinte.className = 'tinte'; this._escena.appendChild(this._tinte);
    // Todas las luces en UN canvas (sumadas con 'lighter'): con una <img> filtrada y fundida por luz, la tablet
    // (GPU modesta) se quedaba sin memoria gráfica y dejaba capas en negro.
    this._cvLuces = document.createElement('canvas'); this._cvLuces.className = 'luces';
    const fz = Math.min(1, 1280 / w);
    this._cvLuces.width = Math.round(w * fz); this._cvLuces.height = Math.round(h * fz);
    this._escena.appendChild(this._cvLuces);
    this._dibujoAparatos = this._listaAparatos.length ? new Aparatos(this._escena, this._listaAparatos, this._indice.camara) : null;
    this._robotMapa = this._config.vacuum && this._calibRobot ? new RobotEnMapa(this._escena, this._calibRobot) : null;
    if (this._config.effects) {
      this._clima = new Clima(this._escena, this._indice);
      this._pastilla = document.createElement('button'); this._pastilla.className = 'tiempo';
      this._pastilla.addEventListener('click', (ev) => { ev.stopPropagation(); this._siguienteDemo(); });
    }
    this._luces = {};  // entidad → { img, alfa, objetivo, filtro }, solo mientras está encendida o apagándose
    if (this._config.rooms) this._montarZonas();
    if (this._config.icons) this._montarIconos();
    this._montarTemperaturas();
    if (this._config.energy) {
      this._pastillaEnergia = document.createElement('button'); this._pastillaEnergia.className = 'tiempo energia';
      this._pastillaEnergia.innerHTML = '<span class="icono-t">⚡</span><span>Energía</span>';
      this._pastillaEnergia.addEventListener('click', (ev) => { ev.stopPropagation(); navegar(this._config.energy); });
    }
    if (this._pastilla || this._pastillaEnergia) {  // pegadas a la pantalla, no a la imagen: siempre visibles
      const caja = document.createElement('div'); caja.className = 'pastillas';
      for (const p of [this._pastilla, this._pastillaEnergia]) if (p) caja.appendChild(p);
      card.appendChild(caja);
    }
    this._firma = '';
    this._kioskoAplicado = undefined;
    if (this._hass) this.hass = this._hass;
  }

  _img(clase) {
    const i = document.createElement('img'); i.className = clase; i.alt = ''; i.decoding = 'async';
    this._escena.appendChild(i); return i;
  }

  _montarZonas() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const [W, H] = this._indice.resolucion;  // coordenadas en píxeles de la imagen (con 0..1 Chrome falla al detectar toques)
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    for (const [clave, hab] of Object.entries(this._indice.habitaciones || {})) {
      const p = document.createElementNS(ns, 'polygon');
      p.setAttribute('points', hab.poligono.map(([u, v]) => `${(u * W).toFixed(1)},${(v * H).toFixed(1)}`).join(' '));
      p.setAttribute('class', 'zona');
      p.addEventListener('click', (ev) => { ev.stopPropagation(); this._abrirPanel(clave); });
      svg.appendChild(p);
    }
    this._escena.appendChild(svg);
    this._escena.addEventListener('click', () => this._cerrarPanel());
  }

  _montarIconos() {
    this._iconos = {};
    for (const l of this._indice.luces) {
      if (!l.entidad) continue;
      const b = document.createElement('button');
      b.className = 'icono'; b.title = l.nombre;
      b.style.left = `${l.icono[0] * 100}%`; b.style.top = `${l.icono[1] * 100}%`;
      let temporizador = null, largo = false;
      b.addEventListener('pointerdown', () => {
        largo = false; temporizador = setTimeout(() => { largo = true; this._masInfo(l.entidad); }, 550);
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach((t) => b.addEventListener(t, () => clearTimeout(temporizador)));
      b.addEventListener('click', (ev) => { ev.stopPropagation(); if (!largo) this._alternar(l.entidad); });
      b.addEventListener('contextmenu', (ev) => ev.preventDefault());
      this._escena.appendChild(b);
      this._iconos[l.entidad] = b;
    }
  }

  // ---------- temperaturas (etiquetas sobre el diorama) ----------
  _montarTemperaturas() {
    this._termos = [];
    for (const t of [].concat(this._config.temperatures || [])) {
      const cfg = typeof t === 'string' ? { entity: t } : t;
      if (!cfg || !cfg.entity) continue;
      const hab = cfg.room && this._indice.habitaciones[cfg.room];
      const at = cfg.at || (hab && hab.centro) || [0.5, 0.5];
      const b = document.createElement('button'); b.className = 'termo'; b.style.display = 'none';
      b.style.left = `${at[0] * 100}%`; b.style.top = `${at[1] * 100}%`;
      b.addEventListener('click', (ev) => { ev.stopPropagation(); this._masInfo(cfg.entity); });
      this._escena.appendChild(b);
      this._termos.push({ entidad: cfg.entity, b, texto: '' });
      this._buscarUltimaTemperatura(cfg.entity);
    }
  }

  // Último valor bueno de cada sensor: en memoria y en el navegador (sobrevive a recargar la página).
  _guardarTemperatura(entidad, valor, cuando) {
    this._ultimas = this._ultimas || {};
    const prev = this._ultimas[entidad];
    if (prev && prev.cuando >= cuando) return;
    this._ultimas[entidad] = { valor, cuando };
    try { localStorage.setItem(`home-3d-card:${entidad}`, JSON.stringify({ valor, cuando })); } catch (e) { /* sin almacenamiento */ }
  }

  _ultimaTemperatura(entidad) {
    this._ultimas = this._ultimas || {};
    if (!this._ultimas[entidad]) {
      try {
        const g = JSON.parse(localStorage.getItem(`home-3d-card:${entidad}`) || 'null');
        if (g && Number.isFinite(g.valor)) this._ultimas[entidad] = g;
      } catch (e) { /* sin almacenamiento */ }
    }
    return this._ultimas[entidad];
  }

  async _buscarUltimaTemperatura(entidad) {  // al abrir con el sensor caído: el último valor de la última hora
    if (!this._hass || !this._hass.callWS) return;
    try {
      const h = await this._hass.callWS({ type: 'history/history_during_period', entity_ids: [entidad],
        start_time: new Date(Date.now() - 3600e3).toISOString(), minimal_response: true, no_attributes: true });
      for (const x of (h && h[entidad]) || []) {
        const v = Number(x.s);
        if (x.s !== '' && Number.isFinite(v)) this._guardarTemperatura(entidad, v, (x.lu || x.lc) * 1000);
      }
      this._pintarTemperaturas();
    } catch (e) { /* sin historial: esperamos al próximo valor */ }
  }

  _pintarTemperaturas() {
    if (!this._termos || !this._hass) return;
    for (const t of this._termos) {
      const s = this._hass.states[t.entidad];
      const v = s ? Number(s.state) : NaN;
      if (s && s.state !== '' && Number.isFinite(v)) this._guardarTemperatura(t.entidad, v, Date.now());  // disponible ahora = dato vigente
      const u = this._ultimaTemperatura(t.entidad);
      const edad = u ? Date.now() - u.cuando : Infinity;
      const ver = edad < 3600e3;
      const texto = ver ? `${u.valor.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}°` : '';
      const viejo = ver && edad > 20 * 60e3;  // más de 20 min sin dato nuevo: se ve más apagada
      if (texto === t.texto && viejo === t.viejo) continue;
      t.texto = texto; t.viejo = viejo;
      t.b.style.display = ver ? '' : 'none';
      t.b.classList.toggle('viejo', viejo);
      t.b.title = (s && s.attributes.friendly_name) || t.entidad;
      t.b.innerHTML = `<span class="icono-t">🌡️</span><span>${texto}</span>`;
    }
  }

  // ---------- modo kiosko (sin HACS) ----------
  _kioskoActivo() {
    const k = this._config.kiosk;
    if (!k || /[?&]editar\b/.test(location.search)) return false;
    if (k === true) return true;
    const nombre = (this._hass && this._hass.user && this._hass.user.name || '').toLowerCase();
    return [].concat(k).some((u) => String(u).toLowerCase() === nombre);
  }

  _kiosko() {
    const activo = this._kioskoActivo();
    const card = this._root && this._root.querySelector('ha-card');
    if (card && this._config.header == null)  // sin barra de HA no hay que descontar su alto
      card.style.setProperty('--cabecera', activo ? '0px' : 'var(--header-height, 56px)');
    if (activo === this._kioskoAplicado) return;
    this._kioskoAplicado = activo;
    // Busca en el árbol de HA (atravesando shadow roots) los elementos de la barra y el menú.
    const buscar = (raiz, sel, prof = 0) => {
      if (!raiz || prof > 8) return null;
      const e = raiz.querySelector(sel); if (e) return e;
      for (const n of raiz.querySelectorAll('*')) { if (n.shadowRoot) { const r = buscar(n.shadowRoot, sel, prof + 1); if (r) return r; } }
      return null;
    };
    const ha = document.querySelector('home-assistant');
    const main = ha && ha.shadowRoot && ha.shadowRoot.querySelector('home-assistant-main');
    const huiRoot = buscar(document, 'hui-root');
    const estilo = (raiz, id, css) => {
      if (!raiz) return;
      let st = raiz.querySelector(`style#${id}`);
      if (!activo) { if (st) st.remove(); return; }
      if (!st) { st = document.createElement('style'); st.id = id; raiz.appendChild(st); }
      st.textContent = css;
    };
    estilo(huiRoot && huiRoot.shadowRoot, 'diorama-kiosko',
      `.header, app-header, ha-app-layout > app-header, .toolbar { display: none !important; }
       :host { --header-height: 0px !important; }
       #view { padding-top: 0 !important; margin-top: 0 !important; min-height: 100vh !important; }`);
    estilo(main && main.shadowRoot, 'diorama-kiosko',
      `ha-sidebar { display: none !important; }
       ha-drawer { --mdc-drawer-width: 0px !important; }
       partial-panel-resolver { --mdc-top-app-bar-width: 100% !important; }`);
    if (main && main.shadowRoot) {  // la variante antigua del menú lateral (app-drawer)
      const drawer = main.shadowRoot.querySelector('ha-drawer, app-drawer-layout');
      if (drawer && drawer.shadowRoot) estilo(drawer.shadowRoot, 'diorama-kiosko',
        `.mdc-drawer, aside { display: none !important; } .mdc-drawer-app-content { margin-left: 0 !important; }`);
    }
  }

  // ---------- estado ----------
  _entidades() {
    const t = this._entidadTiempo();
    return [this._config.sun, ...(t ? [t] : []), ...this._indice.luces.filter((l) => l.entidad).map((l) => l.entidad)];
  }

  _entidadTiempo() {
    if (this._config.weather) return this._config.weather;
    if (!this._hass) return null;
    return Object.keys(this._hass.states).find((e) => e.startsWith('weather.')) || null;
  }

  _masInfo(entidad) {  // la ventana estándar de HA con todos los controles de la luz
    this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: entidad }, bubbles: true, composed: true }));
  }

  _alternar(entidad) {
    this._hass.callService('light', 'toggle', { entity_id: entidad });
  }

  _pintar() {
    this._pintarSol();
    this._pintarLuces();
    this._pintarAparatos();
    this._pintarTiempo();
    if (this._panelAbierto && !this._arrastrando) this._abrirPanel(this._panelAbierto);
  }

  _pintarSol() {
    const s = this._hass.states[this._config.sun];
    const d = this._demo || {};
    const az = d.az ?? (s ? Number(s.attributes.azimuth) : 180);
    const el = d.el ?? (s ? Number(s.attributes.elevation) : 45);
    // hora dorada (sol bajo) y hora azul (justo después de ponerse)
    if (el > 0 && el < 12) { this._tinte.style.background = '#ffb54d'; this._tinte.style.opacity = (0.55 * (1 - el / 12)).toFixed(2); }
    else if (el <= 0 && el > -7) { this._tinte.style.background = '#5a6cff'; this._tinte.style.opacity = (0.5 * Math.min(1, -el / 3)).toFixed(2); }
    else this._tinte.style.opacity = 0;
    // noche: del todo por debajo de -6° (fin del crepúsculo civil), nada por encima de 5°
    const noche = Math.min(1, Math.max(0, (5 - el) / 11));
    this._noche.style.opacity = noche; this._nocheF = noche;
    // de noche cerrada las imágenes de sol no se ven: fuera (menos capas para la GPU de la tablet)
    clearTimeout(this._tSol);
    if (noche >= 1) this._tSol = setTimeout(() => { if (this._nocheF >= 1) this._solA.style.display = this._solB.style.display = 'none'; }, 1700);
    else this._solA.style.display = this._solB.style.display = '';
    this._noche.style.display = noche <= 0 ? 'none' : '';
    // día: las dos posiciones de sol renderizadas más cercanas, fundidas según la distancia
    const elc = Math.max(5, el);
    const dist = (p) => {
      const da = ((p.az - az + 540) % 360) - 180;
      return Math.hypot(da * Math.cos((elc * Math.PI) / 180), p.el - elc);
    };
    const [a, b] = [...this._indice.sol].sort((p, q) => dist(p) - dist(q));
    const claro = temaClaro(this._config, el);
    this._root.querySelector('ha-card').classList.toggle('claro', claro);
    if (this._clima) this._clima.sombra = claro ? 'rgba(120,85,45,0.07)' : 'rgba(0,0,0,0.12)';
    this._ponerSol(this._solA, a, claro);
    if (b) this._ponerSol(this._solB, b, claro);
    const da = dist(a), db = b ? dist(b) : Infinity;
    this._solB.style.opacity = b ? da / (da + db || 1) : 0;
    this._solA.style.opacity = 1;
  }

  // Imagen de sol tal cual o, con el tema claro, con el suelo en crema (se prepara una vez y se guarda).
  _ponerSol(img, p, claro) {
    const k = p.archivo + (claro ? '#crema' : '');
    if (img.dataset.k === k) return;
    img.dataset.k = k;
    if (!claro) { img.src = this._path + p.archivo; return; }
    const ya = SueloCrema.ya(this._path, p.archivo);
    if (ya) { img.src = ya; return; }
    if (!img.getAttribute('src')) img.src = this._path + p.archivo;  // mientras se prepara, la de siempre
    SueloCrema.url(this._path, p.archivo).then((u) => { if (img.dataset.k === k) img.src = u; });
  }

  _pintarLuces() {
    for (const l of this._indice.luces) {
      if (!l.entidad) continue;
      const s = this._hass.states[l.entidad];
      const on = s && s.state === 'on';
      if (this._iconos && this._iconos[l.entidad]) this._iconos[l.entidad].classList.toggle('on', !!on);
      let c = this._luces[l.entidad];
      if (!on) { if (c) c.objetivo = 0; continue; }  // se apaga con un fundido y luego se suelta la imagen
      if (!c) {
        const img = new Image(); img.decoding = 'async';
        c = this._luces[l.entidad] = { img, alfa: 0, objetivo: 0, filtro: '' };
        img.onload = () => this._animarLuces();
        img.src = this._path + l.archivo;
      }
      const bri = s.attributes.brightness != null ? s.attributes.brightness / 255 : 1;
      c.objetivo = 0.2 + 0.8 * bri;
      // render a 2700 K: con luz más fría se le quita saturación (más blanca)
      c.filtro = Home3dCard._tono(s.attributes.color_temp_kelvin);
    }
    this._animarLuces();
  }

  // Funde cada luz hacia su brillo objetivo (0,4 s) y redibuja el canvas solo mientras algo cambia.
  _animarLuces() {
    if (this._rafLuces) return;
    let antes = performance.now();
    const paso = (t) => {
      const dt = Math.min(0.1, (t - antes) / 1000); antes = t;
      let moviendo = false;
      for (const [e, c] of Object.entries(this._luces)) {
        if (!c.img.complete || !c.img.naturalWidth) { moviendo = moviendo || c.objetivo > 0; continue; }
        const d = c.objetivo - c.alfa, max = dt / 0.4;
        c.alfa = Math.abs(d) <= max ? c.objetivo : c.alfa + Math.sign(d) * max;
        if (c.alfa !== c.objetivo) moviendo = true;
        if (c.objetivo === 0 && c.alfa === 0) delete this._luces[e];  // apagada del todo: suelta la imagen
      }
      this._dibujarLuces();
      this._rafLuces = moviendo ? requestAnimationFrame(paso) : null;
    };
    this._rafLuces = requestAnimationFrame(paso);
  }

  _dibujarLuces() {
    const cv = this._cvLuces; if (!cv) return;
    const ctx = cv.getContext('2d');
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.filter = 'none';
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.globalCompositeOperation = 'lighter';
    for (const c of Object.values(this._luces)) {
      if (c.alfa <= 0.004 || !c.img.complete || !c.img.naturalWidth) continue;
      ctx.globalAlpha = c.alfa;
      ctx.filter = c.filtro || 'none';
      ctx.drawImage(c.img, 0, 0, cv.width, cv.height);
    }
    ctx.filter = 'none'; ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  // Las capas están renderizadas a 2700 K: más frío → menos saturado (más blanco); más cálido → más ámbar.
  static _tono(k) {
    if (!k || Math.abs(k - 2700) < 60) return '';
    if (k > 2700) {
      const f = Math.min(1, (k - 2700) / 2800);
      return `saturate(${(1 - 0.8 * f).toFixed(2)}) hue-rotate(${(-6 * f).toFixed(1)}deg) brightness(${(1 + 0.08 * f).toFixed(2)})`;
    }
    const f = Math.min(1, (2700 - k) / 500);  // 2200 K = f 1
    return `sepia(${(0.35 * f).toFixed(2)}) saturate(${(1 + 0.6 * f).toFixed(2)}) hue-rotate(${(-8 * f).toFixed(1)}deg) brightness(${(1 - 0.08 * f).toFixed(2)})`;
  }

  // ---------- aparatos (monitores, tele, música, mesa elevable, aire) ----------
  _ent(a) { const d = this._config.devices; return (d && d[a.id]) || a.estado || null; }

  _vatios(a) {  // suma de los sensores de potencia del aparato (null si no tiene o no hay datos)
    if (!a.potencia || !this._hass) return null;
    let t = 0, hay = false;
    for (const e of a.potencia) {
      const s = this._hass.states[e], v = s ? parseFloat(s.state) : NaN;
      if (Number.isFinite(v)) { t += v; hay = true; }
    }
    return hay ? t : null;
  }

  _activo(a) {
    const e = this._ent(a);
    if (e) {
      const s = this._hass.states[e]; if (!s) return false;
      if (a.tipo === 'altavoz') return s.state === 'playing';
      return !['off', 'standby', 'unavailable', 'unknown'].includes(s.state);
    }
    if (a.tipo === 'tele' || a.tipo === 'altavoz') return false;
    const w = this._vatios(a);
    return w != null && w > (a.umbral ?? 5);
  }

  _firmaAparatos() {
    return (this._listaAparatos || []).map((a) => (this._activo(a) ? 1 : 0)).join('') + (this._demo && this._demo.aparatos ? 'd' : '');
  }

  _firmaPanel() {
    if (!this._panelAbierto || !this._listaAparatos) return '';
    return this._listaAparatos.filter((a) => a.habitacion === this._panelAbierto).map((a) => {
      const w = this._vatios(a), e = this._ent(a), s = e && this._hass.states[e];
      return `${w == null ? '' : Aparatos.vatios(w)}|${s ? s.state : ''}`;
    }).join(';');
  }

  _pintarAparatos() {
    if (!this._dibujoAparatos) return;
    const demo = this._demo && this._demo.aparatos;  // la demo enciende todo (para ver la tele antes de tenerla en HA)
    const activos = new Set(this._listaAparatos.filter((a) => demo || this._activo(a)).map((a) => a.id));
    this._dibujoAparatos.poner(activos, this._nocheF ?? 1);
  }

  _filaAparato(a) {
    const w = this._vatios(a), on = this._activo(a), e = this._ent(a), s = e && this._hass.states[e];
    const MEDIA = { playing: 'reproduciendo', paused: 'en pausa', idle: 'parado', on: 'encendido', off: 'apagado', standby: 'en espera',
      buffering: 'cargando', unavailable: 'no disponible', unknown: 'sin datos' };
    let txt;
    if (a.tipo === 'altavoz' || a.tipo === 'tele') txt = s ? (MEDIA[s.state] || s.state) : (e ? 'no disponible' : 'sin conectar a HA');
    else if (a.tipo === 'mesa') txt = on ? 'moviéndose' : 'en reposo';
    else if (a.tipo === 'aire') txt = on ? 'encendido' : 'en reposo';
    else if (a.tipo === 'enchufe') txt = on ? '' : 'apagado';
    else if (a.tipo === 'nevera') txt = on ? 'motor en marcha' : 'motor parado';
    else if (a.tipo === 'caldera') txt = on ? 'en marcha' : 'en reposo';
    else if (a.tipo === 'lavavajillas' || a.tipo === 'lavadora') txt = on ? 'lavando' : 'en reposo';
    else txt = on ? 'encendido' : 'apagado';
    if (w != null && (on || w >= 0.5)) txt = (txt ? txt + ' · ' : '') + `${Aparatos.vatios(w)} W`;
    const info = a.info || e;
    return `<div class="luzfila${on ? ' on' : ''}"><div class="fila"${info ? ` data-info="${info}"` : ''}><span>${a.nombre}</span>
            <span class="estado">${txt || '—'}</span></div></div>`;
  }

  // ---------- pastilla de energía (lee la tarifa de la tarjeta de energía de esa página) ----------
  async _iniciarEnergia() {
    if (this._energiaIniciada || !this._hass) return;
    this._energiaIniciada = true;
    let cfg = null;
    try {
      const [, panel, vista] = this._config.energy.split('?')[0].split('/');
      const lv = await this._hass.callWS({ type: 'lovelace/config', url_path: panel });
      for (const v of lv.views || []) {
        if (vista && v.path !== vista) continue;
        cfg = [...(v.cards || []), ...(v.sections || []).flatMap((s) => s.cards || [])].find((c) => c.type === 'custom:home-energy-card');
        if (cfg) break;
      }
    } catch (e) { /* sin tarifa: solo lo medido */ }
    this._energia = new Energia({ ...(cfg || {}), devices: { ...(cfg && cfg.devices), ...this._config.devices } }, this._listaAparatos);
    const ciclo = async () => {
      if (!this.isConnected && this._energia.cargadoEn) return;
      try { await this._energia.cargar(this._hass); this._pintarEnergia(); } catch (e) { /* se reintenta en el siguiente ciclo */ }
    };
    ciclo(); setInterval(ciclo, 5 * 60e3);
  }

  _pintarEnergia() {
    if (!this._energia || !this._energia.cargadoEn) return;
    this._energiaPintada = Date.now();
    this._energia.hass = this._hass;
    const r = this._energia.resumen('hoy');
    this._pastillaEnergia.innerHTML = `<span class="icono-t">⚡</span><span><b>${Energia.euros(r.total, 2)}</b> hoy</span>`;
  }

  // ---------- tiempo ----------
  _siguienteDemo() {
    const DEMOS = [null, { estado: 'rainy' }, { estado: 'lightning-rainy', el: -12 }, { estado: 'snowy' }, { estado: 'fog' },
      { estado: 'cloudy' }, { estado: 'sunny', mes: 11, avion: true, nombre: 'Otoño', icono: '🍂' },
      { estado: 'sunny', el: 4, az: 245, nombre: 'Atardecer', icono: '🌇' },
      { estado: 'clear-night', el: -15, mes: 7, nombre: 'Noche de verano', icono: '🦇' },
      { estado: 'clear-night', el: -15, mes: 1, aparatos: true, nombre: 'Aparatos', icono: '🎵' }];
    this._demoIdx = ((this._demoIdx || 0) + 1) % DEMOS.length;
    this._demo = DEMOS[this._demoIdx];
    this._pintar();
  }

  _pintarTiempo() {
    if (!this._clima) return;
    const e = this._entidadTiempo(); const s = e && this._hass.states[e];
    const sol = this._hass.states[this._config.sun];
    const d = this._demo || {};
    const estado = d.estado || (s ? s.state : 'sunny');
    const a = s ? s.attributes : {};
    const el = d.el ?? (sol ? Number(sol.attributes.elevation) : 45);
    this._clima.poner({
      estado, viento: Number(a.wind_speed) || (this._demo ? 15 : 0), rumbo: Number(a.wind_bearing) || 250,
      dia: el > 0, mes: d.mes || new Date().getMonth() + 1, avion: !!d.avion,
    });
    const ICONOS = { sunny: '☀️', 'clear-night': '🌙', partlycloudy: '⛅', cloudy: '☁️', rainy: '🌧️', pouring: '🌧️',
      'lightning-rainy': '⛈️', lightning: '🌩️', snowy: '❄️', 'snowy-rainy': '🌨️', fog: '🌫️', hail: '🌨️', windy: '💨', exceptional: '⚠️' };
    const NOMBRES = { sunny: 'Despejado', 'clear-night': 'Despejado', partlycloudy: 'Algo nuboso', cloudy: 'Nublado', rainy: 'Lluvia',
      pouring: 'Lluvia fuerte', 'lightning-rainy': 'Tormenta', lightning: 'Tormenta', snowy: 'Nieve', 'snowy-rainy': 'Aguanieve',
      fog: 'Niebla', hail: 'Granizo', windy: 'Viento', exceptional: 'Aviso' };
    const temp = a.temperature != null ? `${Math.round(a.temperature)}°` : '';
    this._pastilla.innerHTML = `<span class="icono-t">${d.icono || ICONOS[estado] || '🌡️'}</span><span>${temp} ${d.nombre || NOMBRES[estado] || estado}</span>` +
      (this._demo ? '<span class="demo">demo</span>' : '');
  }

  // ---------- panel de habitación ----------
  _abrirPanel(clave) {
    const hab = this._indice.habitaciones[clave];
    const luces = this._indice.luces.filter((l) => l.habitacion === clave && l.entidad);
    this._cerrarPanel(false);
    this._panelAbierto = clave;
    const div = document.createElement('div'); div.className = 'panel';
    div.addEventListener('click', (ev) => ev.stopPropagation());
    const filas = luces.map((l) => {
      const s = this._hass.states[l.entidad]; if (!s) return '';
      const a = s.attributes, on = s.state === 'on';
      const pct = on && a.brightness != null ? Math.round((a.brightness / 255) * 100) : null;
      const modos = a.supported_color_modes || [];
      const regulable = modos.some((m) => m !== 'onoff');
      const conTemp = modos.includes('color_temp');
      const kmin = a.min_color_temp_kelvin || 2200, kmax = a.max_color_temp_kelvin || 4000;
      const ctrl = on && regulable ? `<div class="mandos">
          <label title="Brillo">☀︎<input type="range" class="brillo" min="1" max="100" value="${pct ?? 100}" data-e="${l.entidad}"></label>
          ${conTemp ? `<label title="Temperatura de color">🌡︎<input type="range" class="kelvin" min="${kmin}" max="${kmax}" step="50"
              value="${a.color_temp_kelvin || kmin}" data-e="${l.entidad}"></label>` : ''}</div>` : '';
      return `<div class="luzfila${on ? ' on' : ''}"><div class="fila" data-e="${l.entidad}"><span>${l.nombre}</span>
              <span class="estado">${on ? (pct != null ? `${pct} %` : 'encendida') + (a.color_temp_kelvin ? ` · ${a.color_temp_kelvin} K` : '') : 'apagada'}</span></div>${ctrl}</div>`;
    }).join('');
    const aps = (this._listaAparatos || []).filter((a) => a.habitacion === clave);
    const ws = aps.map((a) => this._vatios(a)).filter((w) => w != null);
    const total = ws.length ? `<span class="total">${Aparatos.vatios(ws.reduce((x, y) => x + y, 0))} W ahora</span>` : '';
    const filasAp = aps.filter((a) => a.tipo !== 'luces').map((a) => this._filaAparato(a)).join('');  // las luces ya salen abajo, una a una
    const cuerpo = filasAp
      ? `<div class="seccion">Aparatos</div>${filasAp}${filas ? `<div class="seccion">Luces</div>${filas}` : ''}`
      : filas || '<div class="estado">Sin luces en Home Assistant</div>';
    div.innerHTML = `<span class="cerrar">×</span><h3>${hab.nombre}${total}</h3><div class="lista">${cuerpo}</div>`;
    div.querySelector('.cerrar').addEventListener('click', () => this._cerrarPanel());
    div.querySelectorAll('.fila[data-e]').forEach((f) => f.addEventListener('click', () => this._alternar(f.dataset.e)));
    div.querySelectorAll('.fila[data-info]').forEach((f) => f.addEventListener('click', () => this._masInfo(f.dataset.info)));
    div.querySelectorAll('input[type=range]').forEach((r) => {
      r.addEventListener('pointerdown', () => { this._arrastrando = true; });
      r.addEventListener('change', () => {
        this._arrastrando = false;
        const datos = r.classList.contains('brillo') ? { brightness_pct: Number(r.value) } : { color_temp_kelvin: Number(r.value) };
        this._hass.callService('light', 'turn_on', { entity_id: r.dataset.e, ...datos });
      });
    });
    this._escena.appendChild(div); this._panel = div;
  }

  _cerrarPanel(olvidar = true) {
    if (this._panel) { this._panel.remove(); this._panel = null; }
    if (olvidar) this._panelAbierto = null;
  }
}

/*
 * Efectos del tiempo dibujados en vivo sobre un canvas (no son imágenes renderizadas).
 * La lluvia y la nieve caen alrededor de la casa (dentro no llueve: hay techo), con salpicaduras
 * al tocar el suelo; las nubes proyectan sombras que se mueven con el viento real; la niebla vela
 * la escena; en tormenta hay relámpagos; de abril a septiembre pasan golondrinas de día.
 * Solo anima mientras hay algo que mover, y se para si la pestaña no está visible.
 */
class Clima {
  constructor(escena, indice) {
    this.escena = escena; this.indice = indice;
    this.cv = document.createElement('canvas'); this.cv.className = 'clima'; escena.appendChild(this.cv);
    this.flash = document.createElement('div'); this.flash.className = 'destello'; escena.appendChild(this.flash);
    this.ctx = this.cv.getContext('2d');
    this.gotas = []; this.charcos = []; this.copos = []; this.nubes = []; this.pajaros = []; this.estado = null;
    this.hojas = []; this.murcielagos = []; this.aviones = [];
    this.sombra = 'rgba(0,0,0,0.12)';  // sombras de hojas y golondrinas en el suelo (más suaves con el tema claro)
    this.cam = indice.camara || { arriba: [0, -0.04], norte: [0, -0.05], este: [0.05, 0] };
    new ResizeObserver(() => this._medir()).observe(escena);
    document.addEventListener('visibilitychange', () => this._arrancar());
    this._medir();
  }

  _medir() {
    const r = this.escena.getBoundingClientRect(); if (!r.width) return;
    const escala = Math.min(1, 1100 / r.width) * Math.min(2, window.devicePixelRatio || 1);  // canvas contenido: memoria y 60 fps
    this.W = this.cv.width = Math.round(r.width * escala); this.H = this.cv.height = Math.round(r.height * escala);
    // la casa (suelo + muros hasta el corte) como un trazado, para no pintar lluvia dentro
    this.casa = new Path2D();
    for (const h of Object.values(this.indice.habitaciones || {})) {
      const pts = [...h.poligono, ...(h.poligono_alto || [])].map(([u, v]) => [u * this.W, v * this.H]);
      const casco = Clima._casco(pts); this.casa.moveTo(...casco[0]);
      for (const p of casco.slice(1)) this.casa.lineTo(...p); this.casa.closePath();
    }
  }

  static _casco(p) {  // envolvente convexa (monotone chain)
    p = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const x = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const q of p) { while (lo.length >= 2 && x(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (const q of p.reverse()) { while (hi.length >= 2 && x(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
    return lo.slice(0, -1).concat(hi.slice(0, -1));
  }

  poner(t) {
    const e = t.estado;
    this.lluvia = { rainy: 1, pouring: 2.2, 'lightning-rainy': 1.6, 'snowy-rainy': 0.6, hail: 1 }[e] || 0;
    this.nieve = { snowy: 1, 'snowy-rainy': 0.6 }[e] || 0;
    this.nubosidad = { cloudy: 0.22, partlycloudy: 0.12, rainy: 0.2, pouring: 0.25, 'lightning-rainy': 0.28, lightning: 0.25,
      snowy: 0.15, 'snowy-rainy': 0.18, fog: 0.08, windy: 0.1 }[e] || 0;
    if (!t.dia) this.nubosidad = 0;
    this.niebla = e === 'fog' ? 1 : 0;
    this.rayos = e === 'lightning' || e === 'lightning-rainy';
    this.golondrinas = t.dia && t.mes >= 4 && t.mes <= 9 && !this.lluvia && !this.nieve && !this.niebla;
    this.dia = t.dia;
    this.otono = t.dia && (t.mes === 10 || t.mes === 11) && !this.lluvia && !this.nieve;
    this.verano_noche = !t.dia && t.mes >= 3 && t.mes <= 10 && !this.lluvia && !this.nieve;
    // viento: hacia dónde va (rumbo + 180), en la imagen; velocidad en km/h
    const hacia = ((t.rumbo + 180) * Math.PI) / 180, n = this.cam.norte, es = this.cam.este;
    const v = [Math.cos(hacia) * n[0] + Math.sin(hacia) * es[0], Math.cos(hacia) * n[1] + Math.sin(hacia) * es[1]];
    const m = Math.hypot(...v) || 1; this.viento = [v[0] / m, v[1] / m]; this.fuerza = Math.min(1, (t.viento || 0) / 40);
    this.estado = e;
    if (this.nubes.length === 0) for (let i = 0; i < 5; i++) this.nubes.push(this._nube(true));
    if (!this.verano_noche) this.murcielagos = [];
    else if (!this.murcielagos.length) for (let i = 0; i < 7; i++) this.murcielagos.push(this._murcielago());
    if (t.avion) this._lanzarAvion();
    this._programarRayo(); this._programarPajaros(); this._programarAvion(); this._arrancar();
  }

  _activo() {
    return !document.hidden && (this.lluvia || this.nieve || this.nubosidad || this.niebla || this.pajaros.length || this.charcos.length
      || this.otono || this.hojas.length || this.murcielagos.length || this.aviones.length);
  }

  _arrancar() {
    if (this._raf || !this._activo()) return;
    let antes = performance.now();
    const paso = (ahora) => {
      const dt = Math.min(0.05, (ahora - antes) / 1000); antes = ahora;
      this._dibujar(dt);
      this._raf = this._activo() ? requestAnimationFrame(paso) : null;
      if (!this._raf) this.ctx.clearRect(0, 0, this.W, this.H);
    };
    this._raf = requestAnimationFrame(paso);
  }

  _suelo() {  // un punto del suelo fuera de la casa
    for (let i = 0; i < 12; i++) {
      const x = Math.random() * this.W, y = Math.random() * this.H * 1.1 - this.H * 0.05;
      if (!this.ctx.isPointInPath(this.casa, x, y)) return [x, y];
    }
    return null;
  }

  _nube(alAzar) {
    const r = (0.18 + Math.random() * 0.22) * this.W;
    const x = alAzar ? Math.random() * this.W : this.W / 2 - this.viento[0] * (this.W * 0.7 + r) + (Math.random() - 0.5) * this.W;
    const y = alAzar ? Math.random() * this.H : this.H / 2 - this.viento[1] * (this.H * 0.7 + r) + (Math.random() - 0.5) * this.H;
    return { x, y, r, f: 0.6 + Math.random() * 0.8 };
  }

  _dibujar(dt) {
    const c = this.ctx, W = this.W, H = this.H, arr = this.cam.arriba, metro = Math.hypot(...arr) * H;
    c.clearRect(0, 0, W, H);
    const deriva = [this.viento[0] * this.fuerza * W * 0.04, this.viento[1] * this.fuerza * H * 0.04];
    // sombras de nubes
    if (this.nubosidad) {
      const vel = (20 + 90 * this.fuerza) * (W / 1000);
      for (let i = 0; i < this.nubes.length; i++) {
        const n = this.nubes[i]; n.x += this.viento[0] * vel * n.f * dt; n.y += this.viento[1] * vel * n.f * dt;
        if (n.x < -n.r * 1.5 || n.x > W + n.r * 1.5 || n.y < -n.r * 1.5 || n.y > H + n.r * 1.5) this.nubes[i] = this._nube(false);
        const g = c.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r);
        g.addColorStop(0, `rgba(10,14,30,${this.nubosidad})`); g.addColorStop(1, 'rgba(10,14,30,0)');
        c.fillStyle = g; c.fillRect(n.x - n.r, n.y - n.r, n.r * 2, n.r * 2);
      }
    }
    // lluvia: cada gota cae desde ~6 m sobre un punto del suelo y salpica al llegar
    if (this.lluvia) {
      const objetivo = Math.round(220 * this.lluvia * (W / 1000));
      while (this.gotas.length < objetivo) {
        const p = this._suelo(); if (!p) break;
        const alto = (4 + Math.random() * 4) * metro;
        this.gotas.push({ x: p[0], y: p[1], h: alto, v: metro * (18 + Math.random() * 6) });
      }
      c.strokeStyle = this.dia ? 'rgba(210,222,240,0.55)' : 'rgba(170,190,230,0.5)'; c.lineWidth = Math.max(1, W / 1100);
      c.beginPath();
      for (let i = this.gotas.length - 1; i >= 0; i--) {
        const g = this.gotas[i]; g.h -= g.v * dt;
        if (g.h <= 0) { this.charcos.push({ x: g.x, y: g.y, t: 0 }); this.gotas.splice(i, 1); continue; }
        const k = g.h / metro, x = g.x + arr[0] * W * k + deriva[0] * k, y = g.y + arr[1] * H * k + deriva[1] * k;
        const largo = 0.5 * metro;
        c.moveTo(x, y); c.lineTo(x - arr[0] * W * 0.5 - deriva[0] * 0.5 / 1, y + largo);
      }
      c.stroke();
    }
    // salpicaduras: anillos que se abren y se desvanecen
    if (this.charcos.length) {
      c.lineWidth = Math.max(1, W / 1400);
      for (let i = this.charcos.length - 1; i >= 0; i--) {
        const s = this.charcos[i]; s.t += dt * 3.2;
        if (s.t >= 1) { this.charcos.splice(i, 1); continue; }
        c.strokeStyle = `rgba(220,230,245,${0.5 * (1 - s.t)})`;
        c.beginPath(); c.ellipse(s.x, s.y, 2 + s.t * metro * 0.25, 1 + s.t * metro * 0.1, 0, 0, Math.PI * 2); c.stroke();
      }
    }
    // nieve: copos lentos que se mecen
    if (this.nieve) {
      const objetivo = Math.round(160 * this.nieve * (W / 1000));
      while (this.copos.length < objetivo) {
        const p = this._suelo(); if (!p) break;
        this.copos.push({ x: p[0], y: p[1], h: (2 + Math.random() * 7) * metro, v: metro * (0.8 + Math.random() * 0.7),
                          fase: Math.random() * 6, r: (0.6 + Math.random() * 1.4) * W / 1000 });
      }
      c.fillStyle = 'rgba(255,255,255,0.9)';
      for (let i = this.copos.length - 1; i >= 0; i--) {
        const f = this.copos[i]; f.h -= f.v * dt; f.fase += dt * 2;
        if (f.h <= 0) { this.copos.splice(i, 1); continue; }
        const k = f.h / metro, x = f.x + arr[0] * W * k + Math.sin(f.fase) * metro * 0.15 + deriva[0] * k;
        const y = f.y + arr[1] * H * k + deriva[1] * k;
        c.beginPath(); c.arc(x, y, f.r * 1.6, 0, Math.PI * 2); c.fill();
      }
    } else if (this.copos.length) this.copos = [];
    if (!this.lluvia && this.gotas.length) this.gotas = [];
    // niebla: velo claro con manchas que se desplazan despacio
    if (this.niebla) {
      this.tN = (this.tN || 0) + dt;
      c.fillStyle = this.dia ? 'rgba(225,228,232,0.32)' : 'rgba(120,130,150,0.3)'; c.fillRect(0, 0, W, H);
      for (let i = 0; i < 4; i++) {
        const x = ((i * 0.31 + this.tN * 0.012 * (1 + i * 0.3)) % 1.4 - 0.2) * W, y = (0.2 + i * 0.2) * H, r = W * 0.35;
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, this.dia ? 'rgba(235,238,242,0.35)' : 'rgba(130,140,160,0.3)'); g.addColorStop(1, 'rgba(235,238,242,0)');
        c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
    // hojas de otoño: cruzan con el viento, girando, y se posan en el suelo
    if (this.otono || this.hojas.length) {
      const objetivo = this.otono ? Math.round(55 * (W / 1000)) : 0;
      while (this.hojas.length < objetivo) {
        const p = this._suelo(); if (!p) break;
        const col = ['#c8742a', '#a8481e', '#d9a03a', '#8a5a2b', '#b5651d'][Math.floor(Math.random() * 5)];
        this.hojas.push({ x: p[0], y: p[1], h: (2 + Math.random() * 6) * metro, v: metro * (0.5 + Math.random() * 0.5),
          rot: Math.random() * 6, vr: (Math.random() - 0.5) * 6, fase: Math.random() * 6, col, s: W * (0.007 + Math.random() * 0.005), suelo: 0 });
      }
      const empuje = (0.4 + this.fuerza) * metro;
      for (let i = this.hojas.length - 1; i >= 0; i--) {
        const f = this.hojas[i];
        if (f.h > 0) { f.h -= f.v * dt; f.rot += f.vr * dt; f.fase += dt * 2.5;
                       f.x += this.viento[0] * empuje * dt * 3; f.y += this.viento[1] * empuje * dt * 3; }
        else { f.suelo += dt; if (f.suelo > 4) { this.hojas.splice(i, 1); continue; } }
        const k = Math.max(0, f.h) / metro, x = f.x + arr[0] * W * k + Math.sin(f.fase) * metro * 0.3, y = f.y + arr[1] * H * k;
        c.save(); c.globalAlpha = f.h > 0 ? 0.95 : Math.max(0, 1 - f.suelo / 4); c.translate(x, y); c.rotate(f.rot);
        c.fillStyle = f.col; c.beginPath(); c.ellipse(0, 0, f.s * 1.2, f.s * 0.55 * Math.abs(Math.cos(f.fase)) + f.s * 0.15, 0, 0, Math.PI * 2);
        c.fill(); c.restore();
        if (f.h > 0) { c.fillStyle = this.sombra; c.beginPath(); c.ellipse(f.x, f.y, f.s, f.s * 0.5, 0, 0, Math.PI * 2); c.fill(); }
      }
    }
    // murciélagos: vuelo errático alrededor de la casa
    if (this.murcielagos.length) {
      for (const m of this.murcielagos) {
        m.t += dt; m.giro += (Math.random() - 0.5) * 8 * dt;
        m.x += Math.cos(m.giro) * m.v * dt; m.y += Math.sin(m.giro) * m.v * dt * 0.75;
        const dx = m.cx - m.x, dy = m.cy - m.y;  // vuelven hacia su zona
        if (Math.hypot(dx, dy) > m.radio) m.giro = Math.atan2(dy, dx) + (Math.random() - 0.5);
        const ala = Math.sin(m.t * 22 + m.fase), s = m.s;
        c.save(); c.translate(m.x, m.y); c.fillStyle = 'rgba(28,28,38,0.95)'; c.strokeStyle = 'rgba(190,200,240,0.7)'; c.lineWidth = Math.max(1.2, W / 900);
        c.beginPath(); c.moveTo(0, 0);
        c.quadraticCurveTo(-s * 0.6, -s * (0.2 + ala * 0.7), -s * 1.2, -s * ala * 0.4);
        c.quadraticCurveTo(-s * 0.7, s * 0.15, 0, s * 0.25);
        c.quadraticCurveTo(s * 0.7, s * 0.15, s * 1.2, -s * ala * 0.4);
        c.quadraticCurveTo(s * 0.6, -s * (0.2 + ala * 0.7), 0, 0);
        c.fill(); c.stroke(); c.restore();
      }
    }
    // aviones: cruzan muy alto; de día dejan estela, de noche llevan luces que parpadean
    for (let i = this.aviones.length - 1; i >= 0; i--) {
      const a = this.aviones[i]; a.t += dt;
      a.x += a.vx * dt; a.y += a.vy * dt; a.estela.push([a.x, a.y]); if (a.estela.length > 140) a.estela.shift();
      if (a.x < -W * 0.2 || a.x > W * 1.2 || a.y < -H * 0.2 || a.y > H * 1.2) { this.aviones.splice(i, 1); continue; }
      const ang = Math.atan2(a.vy, a.vx), s = a.s;
      if (this.dia) {
        c.lineWidth = s * 0.35; c.lineCap = 'round';
        for (let j = 1; j < a.estela.length; j++) {
          c.strokeStyle = `rgba(255,255,255,${0.35 * j / a.estela.length})`;
          c.beginPath(); c.moveTo(...a.estela[j - 1]); c.lineTo(...a.estela[j]); c.stroke();
        }
        c.save(); c.translate(a.x, a.y); c.rotate(ang); c.fillStyle = 'rgba(245,245,250,0.95)';
        c.beginPath(); c.ellipse(0, 0, s * 1.6, s * 0.22, 0, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.moveTo(s * 0.3, 0); c.lineTo(-s * 0.4, -s * 1.3); c.lineTo(-s * 0.7, -s * 1.3); c.lineTo(-s * 0.3, 0);
        c.lineTo(-s * 0.7, s * 1.3); c.lineTo(-s * 0.4, s * 1.3); c.closePath(); c.fill(); c.restore();
      } else {
        const blanco = (a.t % 1.2) < 0.08, rojo = (a.t % 1.0) < 0.5;
        c.save(); c.translate(a.x, a.y); c.rotate(ang);
        if (blanco) { c.fillStyle = 'rgba(255,255,255,0.95)'; c.beginPath(); c.arc(0, 0, s * 0.5, 0, Math.PI * 2); c.fill(); }
        c.fillStyle = rojo ? 'rgba(255,60,60,0.95)' : 'rgba(255,60,60,0.25)'; c.beginPath(); c.arc(-s * 0.5, -s * 1.1, s * 0.25, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(60,255,120,0.8)'; c.beginPath(); c.arc(-s * 0.5, s * 1.1, s * 0.25, 0, Math.PI * 2); c.fill();
        c.restore();
      }
    }
    // golondrinas: una bandada cruza la imagen batiendo las alas
    if (this.pajaros.length) {
      c.strokeStyle = 'rgba(25,25,30,0.85)'; c.lineWidth = Math.max(1.2, W / 800);
      for (let i = this.pajaros.length - 1; i >= 0; i--) {
        const b = this.pajaros[i]; b.t += dt;
        b.x += b.vx * dt; b.y += b.vy * dt + Math.sin(b.t * 1.7 + b.fase) * W * 0.02 * dt;
        if (b.x < -W * 0.1 || b.x > W * 1.1 || b.y < -H * 0.1 || b.y > H * 1.1) { this.pajaros.splice(i, 1); continue; }
        const ala = Math.sin(b.t * 14 + b.fase) * 0.6, s = b.s, ang = Math.atan2(b.vy, b.vx);
        c.save(); c.translate(b.x, b.y); c.rotate(ang);
        c.beginPath(); c.moveTo(-s * 0.4, -s * (0.9 + ala)); c.quadraticCurveTo(-s * 0.1, -s * 0.2, s * 0.3, 0);
        c.quadraticCurveTo(-s * 0.1, s * 0.2, -s * 0.4, s * (0.9 + ala)); c.stroke(); c.restore();
        // sombra en el suelo
        c.fillStyle = this.sombra; c.beginPath(); c.ellipse(b.x - arr[0] * W * 6, b.y - arr[1] * H * 6, s * 0.5, s * 0.25, 0, 0, Math.PI * 2); c.fill();
      }
    }
  }

  _murcielago() {
    const W = this.W || 1000, H = this.H || 750, p = this._suelo() || [W / 2, H / 2];
    return { x: p[0], y: p[1], cx: p[0], cy: p[1], radio: W * (0.06 + Math.random() * 0.08), giro: Math.random() * 6,
             v: W * (0.09 + Math.random() * 0.05), t: 0, fase: Math.random() * 6, s: W * (0.013 + Math.random() * 0.004) };
  }

  _lanzarAvion() {
    const W = this.W, H = this.H, desdeIzq = Math.random() < 0.5;
    const y0 = (0.1 + Math.random() * 0.8) * H, y1 = (0.1 + Math.random() * 0.8) * H, dur = 22 + Math.random() * 10;
    const x0 = desdeIzq ? -W * 0.1 : W * 1.1, x1 = desdeIzq ? W * 1.1 : -W * 0.1;
    this.aviones.push({ x: x0, y: y0, vx: (x1 - x0) / dur, vy: (y1 - y0) / dur, t: 0, estela: [], s: W * 0.009 });
    this._arrancar();
  }

  _programarAvion() {
    if (this._tAvion) return;  // uno cada pocos minutos, haga el tiempo que haga
    const siguiente = () => { this._tAvion = setTimeout(() => { if (!document.hidden) this._lanzarAvion(); siguiente(); },
                                                          (90 + Math.random() * 240) * 1000); };
    siguiente();
  }

  _programarRayo() {
    clearTimeout(this._tRayo);
    if (!this.rayos) return;
    this._tRayo = setTimeout(() => {
      const f = this.flash, golpe = (o, t) => setTimeout(() => { f.style.transition = 'none'; f.style.opacity = o; }, t);
      golpe(0.55, 0); golpe(0.1, 70); golpe(0.7, 140);
      setTimeout(() => { f.style.transition = 'opacity .6s'; f.style.opacity = 0; }, 220);
      this._programarRayo();
    }, 4000 + Math.random() * 9000);
  }

  _programarPajaros() {
    clearTimeout(this._tPaj);
    if (!this.golondrinas) return;
    this._tPaj = setTimeout(() => {
      const W = this.W, H = this.H, n = 3 + Math.floor(Math.random() * 5);
      const izq = Math.random() < 0.5, y0 = (0.15 + Math.random() * 0.6) * H, v = W * (0.22 + Math.random() * 0.08);
      for (let i = 0; i < n; i++) this.pajaros.push({ x: izq ? -W * 0.05 - i * W * 0.03 : W * 1.05 + i * W * 0.03,
        y: y0 + (Math.random() - 0.5) * H * 0.08, vx: izq ? v : -v, vy: (Math.random() - 0.5) * H * 0.05,
        t: 0, fase: Math.random() * 6, s: W * (0.008 + Math.random() * 0.003) });
      this._arrancar(); this._programarPajaros();
    }, (this.pajaros.length ? 15000 : 4000) + Math.random() * 20000);
  }
}

/*
 * Aparatos dibujados en vivo (no están en los renders): pantallas encendidas que iluminan lo que
 * tienen delante, la tele cambiando de color, notas que suben de los altavoces que suenan, flechas
 * de la mesa elevable mientras se mueve y el aire acondicionado soplando.
 * Dos lienzos: uno de luz (se suma a la imagen, como las capas de luz) y otro normal (notas, flechas, el split).
 * Posiciones en render/salida/aparatos.json (tools/aparatos.py las proyecta desde casa/aparatos.json).
 */
class Aparatos {
  constructor(escena, lista, cam) {
    this.escena = escena; this.lista = lista;
    this.cam = cam || { arriba: [0, -0.04] };
    this.cvL = document.createElement('canvas'); this.cvL.className = 'aparatos brillo'; escena.appendChild(this.cvL);
    this.cvO = document.createElement('canvas'); this.cvO.className = 'aparatos'; escena.appendChild(this.cvO);
    this.luz = this.cvL.getContext('2d'); this.obj = this.cvO.getContext('2d');
    this.activos = new Set(); this.notas = []; this.t = 0; this.noche = 1; this.proxima = {};
    new ResizeObserver(() => { this._medir(); this._dibujar(0); }).observe(escena);
    document.addEventListener('visibilitychange', () => this._arrancar());
    this._medir();
  }

  static vatios(w) {  // 4,5 · 37 · 650
    return w < 10 ? (Math.round(w * 10) / 10).toLocaleString('es-ES') : String(Math.round(w));
  }

  _medir() {
    const r = this.escena.getBoundingClientRect(); if (!r.width) return;
    const escala = Math.min(1, 1100 / r.width) * Math.min(2, window.devicePixelRatio || 1);
    this.W = this.cvL.width = this.cvO.width = Math.round(r.width * escala);
    this.H = this.cvL.height = this.cvO.height = Math.round(r.height * escala);
  }

  poner(activos, noche) {
    this.activos = activos; this.noche = noche;
    this._arrancar();
    if (!this._raf) this._dibujar(0);
  }

  _animado() {  // las pantallas solas no se mueven: basta con dibujarlas una vez
    return !document.hidden && (this.notas.length ||
      this.lista.some((a) => this.activos.has(a.id) && ['tele', 'altavoz', 'mesa', 'aire'].includes(a.tipo)));
  }

  _arrancar() {
    if (this._raf || !this._animado()) return;
    let antes = performance.now();
    const paso = (ahora) => {
      const dt = Math.min(0.05, (ahora - antes) / 1000); antes = ahora;
      this._dibujar(dt);
      this._raf = this._animado() ? requestAnimationFrame(paso) : null;
      if (!this._raf) this._dibujar(0);
    };
    this._raf = requestAnimationFrame(paso);
  }

  _p([u, v]) { return [u * this.W, v * this.H]; }

  _dibujar(dt) {
    if (!this.W) return;
    const L = this.luz, O = this.obj;
    L.clearRect(0, 0, this.W, this.H); O.clearRect(0, 0, this.W, this.H);
    this.t += dt;
    const k = 0.4 + 0.6 * this.noche;  // de día la luz de una pantalla apenas se nota
    for (const a of this.lista) {
      if (!this.activos.has(a.id)) continue;
      if (a.tipo === 'pantalla') this._pantalla(a, [150, 190, 255], k);
      else if (a.tipo === 'tele') {
        const tt = this.t, h = 215 + 30 * Math.sin(tt * 0.45) + 12 * Math.sin(tt * 1.7);  // la imagen cambia de color
        const parpadeo = 0.88 + 0.12 * Math.sin(tt * 7.3) * Math.sin(tt * 2.9);
        this._pantalla(a, Aparatos._hsl(h, 0.55, 0.68), k * parpadeo);
      } else if (a.tipo === 'altavoz' && dt) this._soltarNotas(a, dt);
      else if (a.tipo === 'mesa' && a.punto) this._flechas(a.punto);
      else if (a.tipo === 'aire') this._aire(a, k);
    }
    this._notas(dt);
  }

  static _hsl(h, s, l) {
    const f = (n) => { const q = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return 255 * (l - a * Math.max(-1, Math.min(q - 3, 9 - q, 1))); };
    return [f(0), f(8), f(4)].map(Math.round);
  }

  _pantalla(a, [r, g, b], k) {
    const L = this.luz;
    if (a.brillo) {  // luz que cae delante (escritorio, alfombra)
      const [cx, cy] = this._p(a.brillo.c), rx = a.brillo.rx * this.W * 2.1, ry = a.brillo.ry * this.H * 2.1;
      L.save(); L.translate(cx, cy); L.scale(1, ry / rx);
      const gr = L.createRadialGradient(0, 0, 0, 0, 0, rx);
      gr.addColorStop(0, `rgba(${r * 0.6},${g * 0.65},${b * 0.8},${k})`); gr.addColorStop(0.45, `rgba(${r * 0.3},${g * 0.35},${b * 0.5},${0.6 * k})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
      L.fillStyle = gr; L.fillRect(-rx, -rx, rx * 2, rx * 2); L.restore();
    }
    if (a.pantalla) {
      const pts = a.pantalla.map((p) => this._p(p));
      L.save(); L.beginPath(); L.moveTo(...pts[0]); for (const p of pts.slice(1)) L.lineTo(...p); L.closePath();
      L.shadowColor = `rgba(${r},${g},${b},${k})`; L.shadowBlur = this.W * 0.012;
      L.fillStyle = `rgba(${r},${g},${b},${0.85 * k})`; L.fill(); L.fill(); L.restore();
    }
  }

  _soltarNotas(a, dt) {
    for (let i = 0; i < (a.emisores || []).length; i++) {
      const clave = `${a.id}${i}`;
      this.proxima[clave] = (this.proxima[clave] ?? Math.random() * 0.6) - dt;
      if (this.proxima[clave] > 0) continue;
      this.proxima[clave] = 0.8 + Math.random() * 0.7;
      this.notas.push({ e: a.emisores[i], t: 0, dur: 2.4 + Math.random() * 0.8, lado: Math.random() < 0.5 ? -1 : 1,
                        fase: Math.random() * 6, g: Math.random() < 0.6 ? '♪' : '♫', s: 0.8 + Math.random() * 0.4 });
    }
  }

  _notas(dt) {
    if (!this.notas.length) return;
    const O = this.obj, W = this.W, H = this.H, metro = Math.abs(this.cam.arriba[1]) * H;
    O.save(); O.textAlign = 'center'; O.textBaseline = 'middle';
    O.shadowColor = 'rgba(0,0,0,0.65)'; O.shadowBlur = W * 0.004; O.shadowOffsetY = W * 0.001;
    for (let i = this.notas.length - 1; i >= 0; i--) {
      const n = this.notas[i]; n.t += dt;
      if (n.t >= n.dur) { this.notas.splice(i, 1); continue; }
      const f = n.t / n.dur, [x0, y0] = this._p(n.e);
      const x = x0 + n.lado * W * (0.004 + 0.008 * f) + Math.sin(n.t * 3 + n.fase) * W * 0.003;
      const y = y0 - metro * (0.15 + 0.75 * f);
      O.globalAlpha = Math.min(1, f / 0.15) * Math.min(1, (1 - f) / 0.35);
      O.font = `600 ${Math.round(W * 0.02 * n.s)}px system-ui, "Segoe UI Symbol", "Noto Sans Symbols", sans-serif`;
      O.fillStyle = n.g === '♪' ? '#ffe2a8' : '#ffc878';
      O.fillText(n.g, x, y);
    }
    O.restore();
  }

  _flechas(punto) {  // ↑↓ que suben y bajan mientras el motor de la mesa consume
    const O = this.obj, [x, y] = this._p(punto), s = this.W * 0.009, d = Math.sin(this.t * 5) * s * 0.35;
    O.save(); O.fillStyle = '#fff'; O.strokeStyle = '#fff'; O.lineWidth = s * 0.28; O.lineCap = 'round';
    O.shadowColor = 'rgba(0,0,0,0.7)'; O.shadowBlur = s * 0.5;
    const flecha = (cx, cy, dir) => {
      O.beginPath(); O.moveTo(cx, cy + dir * s); O.lineTo(cx, cy - dir * s * 0.4); O.stroke();
      O.beginPath(); O.moveTo(cx, cy - dir * s); O.lineTo(cx - s * 0.5, cy - dir * s * 0.3); O.lineTo(cx + s * 0.5, cy - dir * s * 0.3); O.closePath(); O.fill();
    };
    flecha(x - s * 0.45, y - d, 1); flecha(x + s * 0.45, y + d, -1);
    O.restore();
  }

  _aire(a, k) {
    k = Math.max(k, 0.8);  // también de día
    const L = this.luz, O = this.obj, W = this.W;
    for (const [i, camino] of (a.flujo || []).entries()) {  // corrientes frías que salen del split y caen
      const pts = camino.map((p) => this._p(p)), fin = pts[pts.length - 1];
      const gr = L.createLinearGradient(...pts[0], ...fin);
      gr.addColorStop(0, `rgba(140,205,255,${0.85 * k})`); gr.addColorStop(1, 'rgba(140,205,255,0)');
      L.save(); L.strokeStyle = gr; L.lineWidth = W * 0.0028; L.lineCap = 'round';
      L.setLineDash([W * 0.018, W * 0.012]); L.lineDashOffset = -this.t * W * 0.05 - i * W * 0.007;
      L.beginPath(); L.moveTo(...pts[0]); for (const p of pts.slice(1)) L.lineTo(...p); L.stroke();
      L.setLineDash([]); L.globalAlpha = 0.25; L.lineWidth = W * 0.006; L.stroke(); L.restore();
    }
    if (a.cuerpo) {  // el split (en el modelo 3D no está)
      const pts = a.cuerpo.map((p) => this._p(p));
      O.save(); O.beginPath(); O.moveTo(...pts[0]); for (const p of pts.slice(1)) O.lineTo(...p); O.closePath();
      O.fillStyle = '#e8ebee'; O.strokeStyle = '#8e959c'; O.lineWidth = Math.max(1, W / 900);
      O.shadowColor = 'rgba(0,0,0,0.5)'; O.shadowBlur = W * 0.004; O.fill(); O.shadowBlur = 0; O.stroke();
      const [p0, p1, p2, p3] = pts, m = 0.3;  // rejilla de salida, abajo
      O.strokeStyle = '#5d646b'; O.beginPath();
      O.moveTo(p0[0] + (p3[0] - p0[0]) * m, p0[1] + (p3[1] - p0[1]) * m); O.lineTo(p1[0] + (p2[0] - p1[0]) * m, p1[1] + (p2[1] - p1[1]) * m);
      O.stroke(); O.restore();
    }
  }
}

/*
 * El robot aspirador moviéndose por el diorama. Mientras limpia (o vuelve a la base) pide su posición cada 3 s
 * (servicio roborock.get_vacuum_current_position, en mm de su mapa), la pasa a la imagen con la homografía de
 * render/salida/aparatos.json («robot.h», la calcula tools/aparatos.py) y la anima entre lecturas. Lo que ya ha
 * recorrido queda como una franja clara. En la base no se dibuja nada.
 */
const ROBOT_ACTIVO = ['cleaning', 'returning', 'paused', 'error'];
class RobotEnMapa {
  constructor(contenedor, calib, opciones = {}) {
    this.h = calib.h; this.min = opciones.min || 0;  // radio mínimo en px de pantalla (el diorama pequeño del panel)
    this.cv = document.createElement('canvas'); this.cv.className = 'robotcv';
    Object.assign(this.cv.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', mixBlendMode: 'normal' });
    contenedor.appendChild(this.cv);
    this.x = this.cv.getContext('2d');
    this.rastro = []; this.desde = null; this.hasta = null; this.tLectura = 0; this.estado = null;
  }

  uv(x, y) { const h = this.h, w = h[2][0] * x + h[2][1] * y + h[2][2]; return [(h[0][0] * x + h[0][1] * y + h[0][2]) / w, (h[1][0] * x + h[1][1] * y + h[1][2]) / w]; }

  poner(hass, entidad) {
    this.hass = hass; this.ent = entidad;
    const s = entidad && hass.states[entidad], activo = !!s && ROBOT_ACTIVO.includes(s.state);
    this.estado = s ? s.state : null;
    if (activo && !this._timer) {
      this._leer(); this._timer = setInterval(() => this._leer(), 3000);
      this._animar();
    } else if (!activo && this._timer) {
      clearInterval(this._timer); this._timer = null;
      this.rastro = []; this.desde = this.hasta = null;
      cancelAnimationFrame(this._raf); this._raf = null;
      this.x.clearRect(0, 0, this.cv.width, this.cv.height);
    }
  }

  async _leer() {
    if (document.hidden || !this.hass) return;
    try {
      const r = await this.hass.callWS({ type: 'call_service', domain: 'roborock', service: 'get_vacuum_current_position',
        target: { entity_id: this.ent }, return_response: true });
      const p = r && r.response && r.response[this.ent];
      if (!p || p.x == null) return;
      const q = [p.x, p.y];
      this.desde = this.actual() || q; this.hasta = q; this.tLectura = performance.now();
      const u = this.rastro[this.rastro.length - 1];
      if (!u || Math.hypot(u[0] - q[0], u[1] - q[1]) > 60) this.rastro.push(q);
      if (this.rastro.length > 3000) this.rastro.splice(0, 1000);
    } catch (e) { /* sin posición (robot dormido o sin red): se queda donde estaba */ }
  }

  actual() {  // posición animada (mm) entre las dos últimas lecturas
    if (!this.hasta) return null;
    const k = Math.min(1, (performance.now() - this.tLectura) / 3000);
    return [this.desde[0] + (this.hasta[0] - this.desde[0]) * k, this.desde[1] + (this.hasta[1] - this.desde[1]) * k];
  }

  _animar() {
    const paso = () => { this._dibujar(); this._raf = this._timer ? requestAnimationFrame(paso) : null; };
    if (!this._raf) this._raf = requestAnimationFrame(paso);
  }

  _dibujar() {
    const cv = this.cv, r = cv.getBoundingClientRect(); if (!r.width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), escala = Math.min(1, 1400 / r.width) * dpr;
    const W = Math.round(r.width * escala), H = Math.round(r.height * escala);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const c = this.x; c.clearRect(0, 0, W, H);
    const p = this.actual(); if (!p) return;
    const px = (q) => { const [u, v] = this.uv(q[0], q[1]); return [u * W, v * H]; };
    const [rx0] = px(p), [rx1] = px([p[0] + 350, p[1]]), [, ry1] = px([p[0], p[1] + 350]), [, ry0] = px(p);
    let ancho = Math.hypot(rx1 - rx0, ry1 - ry0) || W / 60;  // 35 cm de robot, en píxeles
    ancho = Math.max(ancho, this.min * 2 * escala);
    // recorrido: franja clara del ancho del robot
    if (this.rastro.length > 1) {
      c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
      c.beginPath(); this.rastro.concat([p]).forEach((q, i) => { const [x, y] = px(q); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
      c.strokeStyle = 'rgba(255,240,214,0.30)'; c.lineWidth = ancho * 0.9; c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = Math.max(1, ancho / 14); c.stroke();
      c.restore();
    }
    const [x, y] = px(p), a = ancho / 2, b = a * 0.62, t = performance.now() / 1000;
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.28)'; c.filter = `blur(${Math.max(1, a / 4)}px)`;
    c.beginPath(); c.ellipse(x, y + b * 0.45, a * 1.08, b * 1.05, 0, 0, Math.PI * 2); c.fill(); c.filter = 'none';
    const pulso = 1.35 + 0.25 * Math.sin(t * 3.2);  // anillo naranja que late
    c.strokeStyle = `rgba(255,160,40,${this.estado === 'paused' ? 0.45 : 0.85})`; c.lineWidth = Math.max(1.5, a / 5);
    c.beginPath(); c.ellipse(x, y, a * pulso, b * pulso, 0, 0, Math.PI * 2); c.stroke();
    const g = c.createLinearGradient(0, y - b, 0, y + b); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#dcd8d2');
    c.fillStyle = g; c.strokeStyle = '#b9b3ab'; c.lineWidth = Math.max(1, a / 12);
    c.beginPath(); c.ellipse(x, y, a, b, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#e6e2dc'; c.beginPath(); c.ellipse(x, y - b * 0.35, a * 0.32, b * 0.3, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.restore();
  }
}

/*
 * Energía: cuánto cuesta cada aparato con la tarifa de la luz.
 * Lo medido sale de las estadísticas de HA (sensores *_energia de las regletas); la tele se estima con las
 * horas que está encendida y los Echo con un consumo fijo; el «fondo sin medir» es lo que la casa gasta
 * siempre (base_w, de la curva horaria de la distribuidora) menos lo que ya se mide; el «resto sin medir»,
 * lo que falta para llegar al consumo de la factura (yearly_kwh) o del contador de la casa (total_energy).
 */
const HORA = 36e5, DIA = 864e5;

function navegar(url) {  // cambiar de página dentro de HA sin recargar
  const editar = /[?&]editar\b/.test(location.search) && !url.includes('?') ? '?editar' : '';
  history.pushState(null, '', url + editar);
  window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace: false } }));
}

class Energia {
  constructor(cfg, lista) {
    this.cfg = { price: 0.215, fixed_day: 0, base_w: 0, yearly_kwh: 0, ...cfg };
    this.lista = (lista || []).filter((a) => (a.potencia && a.potencia.length) || a.estimado_w);
  }

  static sensores(a) { return a.energia || (a.potencia || []).map((s) => s.replace(/_potencia$/, '_energia')); }
  static euros(x, dec) {
    const d = dec ?? (Math.abs(x) < 10 ? 2 : 0);
    return x.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' €';
  }
  static kwh(k) {
    const d = k < 1 ? 2 : k < 10 ? 1 : 0;
    return k.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' }) + ' kWh';
  }

  ent(a) { const d = this.cfg.devices; return (d && d[a.id]) || a.estado || null; }
  medido(a) { return !!(a.potencia && a.potencia.length); }

  async cargar(hass) {
    this.hass = hass;
    const ahora = new Date(), hoy = new Date(ahora); hoy.setHours(0, 0, 0, 0);
    const mes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    const ids = [...new Set(this.lista.flatMap((a) => (this.medido(a) ? Energia.sensores(a) : [])))];
    if (this.cfg.total_energy) ids.push(this.cfg.total_energy);
    this.ids = ids; this.hoy0 = +hoy; this.viejas = {}; this._pedidos = new Set(); this._bases = null;
    const est = (desde, periodo) => (ids.length ? hass.callWS({ type: 'recorder/statistics_during_period', start_time: desde.toISOString(),
      statistic_ids: ids, period: periodo, types: ['change'] }) : Promise.resolve({}));
    // consumo real de toda la casa hora a hora (la distribuidora, importado en HA): se pide cada 6 horas
    const casa = this.cfg.history_energy;
    if (casa && Date.now() - (this._casaEn || 0) > 6 * HORA) {
      try {
        const r = await hass.callWS({ type: 'recorder/statistics_during_period', start_time: new Date(+hoy - 400 * DIA).toISOString(),
          statistic_ids: [casa], period: 'hour', types: ['change'] });
        this._leerCasa((r[casa] || []).map((x) => ({ t: typeof x.start === 'number' ? x.start : Date.parse(x.start), c: x.change || 0 })));
        this._casaEn = Date.now();
      } catch (e) { /* sin histórico: todo estimado */ }
    }
    const teles = this.lista.filter((a) => a.tipo === 'tele' && this.ent(a)).map((a) => this.ent(a));
    const desdeHist = new Date(Math.min(+mes, +hoy - 10 * DIA));
    // curva de potencia de la última semana: lavados (ciclos) y motor de la nevera
    const curvas = [...new Set(this.lista.filter((a) => (a.ciclos || a.motor) && this.medido(a)).flatMap((a) => a.potencia))];
    const [horas, dias, hist, curva] = await Promise.all([
      est(new Date(+hoy - 7 * DIA), 'hour'), est(new Date(+hoy - 366 * DIA), 'day'),
      teles.length ? hass.callWS({ type: 'history/history_during_period', start_time: desdeHist.toISOString(), entity_ids: teles,
        minimal_response: true, no_attributes: true }).catch(() => ({})) : Promise.resolve({}),
      curvas.length ? hass.callWS({ type: 'history/history_during_period', start_time: new Date(Date.now() - 7 * DIA).toISOString(),
        entity_ids: curvas, minimal_response: true, no_attributes: true }).catch(() => ({})) : Promise.resolve({})]);
    this.curva = {};
    for (const [e, v] of Object.entries(curva || {})) {
      this.curva[e] = v.map((x) => ({ t: (x.lu ?? x.last_updated ?? x.last_changed) * (x.lu ? 1000 : 1), w: parseFloat(x.s ?? x.state) }))
        .map((x) => ({ t: Number.isFinite(x.t) ? x.t : Date.parse(x.t), w: Number.isFinite(x.w) ? x.w : 0 })).filter((x) => Number.isFinite(x.t));
    }
    const lista = (r, id) => (r[id] || []).map((x) => ({ t: +new Date(typeof x.start === 'number' ? x.start : Date.parse(x.start)), c: x.change || 0 }));
    this.horas = {}; this.dias = {};
    for (const id of ids) { this.horas[id] = lista(horas, id); this.dias[id] = lista(dias, id); }
    this.hist = {};
    for (const [e, v] of Object.entries(hist || {})) {
      this.hist[e] = v.map((x) => ({ t: (x.lu ?? x.last_updated ?? x.last_changed) * (x.lu ? 1000 : 1), on: Energia._enciende(x.s ?? x.state) }));
      if (this.hist[e][0] && !Number.isFinite(this.hist[e][0].t)) this.hist[e][0].t = +desdeHist;
    }
    this.ultimaHora = Math.max(0, ...Object.values(this.horas).flat().map((x) => x.t + HORA));
    this.primero = {};  // primer día con datos de cada aparato medido (antes no se cuenta su consumo fijo)
    for (const a of this.lista) if (this.medido(a)) {
      const ts = Energia.sensores(a).flatMap((id) => (this.dias[id] || []).filter((x) => x.c > 0).map((x) => x.t));
      this.primero[a.id] = ts.length ? Math.min(...ts) : Infinity;
    }
    this.cargadoEn = Date.now();
  }

  // --- histórico real de la casa (por horas): kWh por hora, y por día el total y el mínimo de madrugada
  _leerCasa(v) {
    this.casaHora = new Map(); this.casaDia = new Map();
    for (const x of v) {
      this.casaHora.set(x.t, (this.casaHora.get(x.t) || 0) + x.c);
      const d = Energia.dia(x.t), e = this.casaDia.get(d) || { kwh: 0, horas: 0, minW: Infinity };
      e.kwh += x.c; e.horas++; e.minW = Math.min(e.minW, x.c * 1000); this.casaDia.set(d, e);
    }
    const ts = [...this.casaHora.keys()];
    this.iniCasa = ts.length ? Math.min(...ts) : null;
    this.finCasa = ts.length ? Math.max(...ts) + HORA : null;
  }

  static dia(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); return +d; }
  static finDia(t) { const d = new Date(t); return +new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1); }
  static finMes(t) { const d = new Date(t); return +new Date(d.getFullYear(), d.getMonth() + 1, 1); }

  // ¿hay consumo real de la casa para todo el tramo?
  esReal(desde, hasta) { return this.iniCasa != null && desde >= this.iniCasa && hasta <= this.finCasa; }
  casaKwh(desde, hasta) { let k = 0; for (let t = desde; t < hasta; t += HORA) k += this.casaHora.get(t) || 0; return k; }

  // primer y último día que se puede mirar
  limites() {
    const ts = [this.iniCasa, ...Object.values(this.primero || {})].filter((t) => t != null && Number.isFinite(t));
    return { min: ts.length ? Energia.dia(Math.min(...ts)) : this.hoy0, max: this.hoy0 };
  }

  // las horas de días de hace más de una semana se piden al mirarlos
  async cargarDia(d) {
    if (!this.hass || d >= this.hoy0 - 7 * DIA || this._pedidos.has(d) || !this.ids.length) return false;
    this._pedidos.add(d);
    const r = await this.hass.callWS({ type: 'recorder/statistics_during_period', start_time: new Date(d).toISOString(),
      end_time: new Date(Energia.finDia(d)).toISOString(), statistic_ids: this.ids, period: 'hour', types: ['change'] });
    for (const id of this.ids) (this.viejas[id] = this.viejas[id] || []).push(...(r[id] || []).map((x) => ({ t: typeof x.start === 'number' ? x.start : Date.parse(x.start), c: x.change || 0 })));
    return true;
  }

  static _enciende(s) { return !['off', 'standby', 'unavailable', 'unknown', undefined].includes(s); }

  // vatios ahora mismo (lo medido) y el estimado de lo que no se mide
  vatiosAhora(a) {
    const h = this.hass;
    if (this.medido(a)) return a.potencia.reduce((t, e) => { const v = h && h.states[e] ? parseFloat(h.states[e].state) : NaN; return t + (Number.isFinite(v) ? v : 0); }, 0);
    if (a.tipo === 'tele') { const s = h && h.states[this.ent(a)]; return s && Energia._enciende(s.state) ? a.estimado_w : 0; }
    return a.estimado_w || 0;
  }

  _sumar(serie, desde, hasta) { return (serie || []).reduce((t, x) => t + (x.t >= desde && x.t < hasta ? x.c : 0), 0); }

  // horas encendida de la tele entre dos instantes (según el historial de HA)
  _horasOn(e, desde, hasta) {
    const v = this.hist[e]; if (!v || !v.length) return null;
    let h = 0;
    for (let i = 0; i < v.length; i++) {
      if (!v[i].on) continue;
      const a = Math.max(v[i].t, desde), b = Math.min(i + 1 < v.length ? v[i + 1].t : Date.now(), hasta);
      if (b > a) h += (b - a) / HORA;
    }
    return h;
  }

  // kWh de un aparato entre dos instantes
  kwhAparato(a, desde, hasta, serie = 'auto') {
    if (this.medido(a)) {
      const usarHoras = serie === 'hora' || (serie === 'auto' && desde >= Date.now() - 7 * DIA);
      let t = 0;
      for (const id of Energia.sensores(a)) {
        t += this._sumar(usarHoras ? this.horas[id] : this.dias[id], desde, hasta);
        if (usarHoras && this.viejas && desde < this.hoy0 - 7 * DIA) t += this._sumar(this.viejas[id], desde, hasta);
      }
      if (hasta >= Date.now() - 60e3 && this.ultimaHora && serie !== 'dia') t += this.vatiosAhora(a) * Math.max(0, Date.now() - this.ultimaHora) / HORA / 1000;
      return t;
    }
    const horas = (hasta - desde) / HORA;
    if (a.tipo === 'tele') { const on = this._horasOn(this.ent(a), desde, hasta); return ((on ?? 0) * a.estimado_w) / 1000; }
    return (horas * (a.estimado_w || 0)) / 1000;
  }

  // kWh al año: media diaria de todo lo registrado × 365
  kwhAnual(a) {
    if (this.medido(a)) {
      let total = 0, primero = Infinity;
      for (const id of Energia.sensores(a)) { for (const x of this.dias[id] || []) { total += x.c; primero = Math.min(primero, x.t); } }
      const dias = (Date.now() - primero) / DIA;
      return dias > 0.25 ? (total / dias) * 365 : 0;
    }
    if (a.tipo === 'tele') {
      const v = this.hist[this.ent(a)]; if (!v || !v.length) return 0;
      const desde = v[0].t, dias = (Date.now() - desde) / DIA;
      return dias > 0.25 ? ((this._horasOn(this.ent(a), desde, Date.now()) * a.estimado_w) / 1000 / dias) * 365 : 0;
    }
    return (a.estimado_w || 0) * 8.76;
  }

  // lo que gastan siempre los aparatos medidos (su mínimo habitual) más lo estimado fijo;
  // con un día, solo los aparatos que ya se medían ese día
  baseMedidaW(dia) {
    if (!this._bases) {
      this._bases = {};
      for (const a of this.lista) {
        if (this.medido(a)) {
          const porHora = {};
          for (const id of Energia.sensores(a)) for (const x of this.horas[id] || []) porHora[x.t] = (porHora[x.t] || 0) + x.c;
          const v = Object.values(porHora).sort((x, y) => x - y);  // percentil 20: una hora suelta (la primera, a medias) no cuenta
          this._bases[a.id] = v.length ? v[Math.floor(v.length * 0.2)] * 1000 : 0;
        } else if (a.tipo !== 'tele') this._bases[a.id] = a.estimado_w || 0;
      }
    }
    let w = 0;
    for (const a of this.lista) {
      if (this._bases[a.id] == null) continue;
      if (dia != null && this.medido(a) && !(this.primero && this.primero[a.id] <= dia)) continue;
      w += this._bases[a.id];
    }
    return w;
  }

  // lo que la casa gasta siempre y no se mide: base_w menos lo que ya se mide
  fondoW() { return Math.max(0, this.cfg.base_w - this.baseMedidaW()); }

  // el fondo de un día pasado sale de su curva real: la hora más baja del día menos lo que ya se medía
  fondoDiaW(d) {
    const c = this.casaDia && this.casaDia.get(d);
    if (!c || c.horas < 20) return this.fondoW();
    return Math.max(0, c.minW - this.baseMedidaW(d));
  }

  // media de €/día de los últimos 30 días con consumo real (sin el fijo)
  mediaRealKwh() {
    if (!this.casaDia || !this.casaDia.size) return null;
    const v = [...this.casaDia.entries()].filter(([, e]) => e.horas >= 23).sort((a, b) => b[0] - a[0]).slice(0, 30);
    return v.length ? { kwh: v.reduce((t, [, e]) => t + e.kwh, 0) / v.length, dias: v.length } : null;
  }

  _curvaDe(a) { return (a.potencia || []).flatMap((e) => (this.curva && this.curva[e]) || []).sort((x, y) => x.t - y.t); }

  // lavados de la última semana: tramos de más de `umbral` W separados por pausas de menos de `pausa_min`
  ciclos(a) {
    const c = { umbral: 15, pausa_min: 30, ...(a.ciclos || {}) }, pausa = c.pausa_min * 60e3, v = this._curvaDe(a), out = [];
    let cur = null, pendiente = 0;
    for (let i = 0; i < v.length; i++) {
      const p = v[i], fin = i + 1 < v.length ? v[i + 1].t : Date.now(), wh = (p.w * Math.max(0, fin - p.t)) / HORA;
      if (p.w > c.umbral) {
        if (cur && p.t - cur.fin > pausa) { out.push(cur); cur = null; }
        if (!cur) { cur = { inicio: p.t, fin, wh: 0 }; pendiente = 0; }
        cur.wh += pendiente + wh; pendiente = 0; cur.fin = fin;
      } else if (cur) pendiente += wh;  // la parte en reposo solo cuenta si el lavado sigue después
    }
    if (cur) { cur.enCurso = Date.now() - cur.fin < pausa; out.push(cur); }
    return out.filter((x) => x.wh >= 20);  // un pico suelto (abrir la puerta, el piloto) no es un lavado
  }

  // motor de la nevera (o bomba de la caldera): parte del tiempo en marcha en las últimas `horas`;
  // con `motor.quemador` (W), además la parte con el quemador encendido y cuántas veces se enciende
  motor(a, horas = 24) {
    const u = (a.motor && a.motor.umbral) || 20, q = a.motor && a.motor.quemador, desde = Date.now() - horas * HORA, v = this._curvaDe(a);
    let on = 0, tot = 0, qOn = 0, arranques = 0, antes = false;
    for (let i = 0; i < v.length; i++) {
      const ini = Math.max(v[i].t, desde), fin = Math.min(i + 1 < v.length ? v[i + 1].t : Date.now(), Date.now());
      if (fin <= ini) continue;
      tot += fin - ini; if (v[i].w > u) on += fin - ini;
      if (q) { const ya = v[i].w > q; if (ya) qOn += fin - ini; if (ya && !antes && tot > fin - ini) arranques++; antes = ya; }
    }
    if (tot < HORA) return null;
    const r = { parte: on / tot, horas: tot / HORA };
    if (q) { r.quemador = qOn / tot; r.arranques = Math.round((arranques / (tot / HORA)) * 24); }  // encendidos al día
    return r;
  }

  // tramo de una vista: día (ref = las 0:00 de ese día) o mes (ref = el día 1); sin ref, el actual
  periodo(vista, ref) {
    const hoy = Energia.dia(Date.now());
    if (vista === 'mes') { const d = new Date(ref ?? hoy); const desde = +new Date(d.getFullYear(), d.getMonth(), 1); return { desde, fin: Energia.finMes(desde) }; }
    const desde = ref ?? hoy; return { desde, fin: Energia.finDia(desde) };
  }

  // filas de un periodo: hoy (un día) | mes | anio
  resumen(vista, ref) {
    const ahora = Date.now();
    const { desde, fin } = vista === 'anio' ? { desde: ahora - 365 * DIA, fin: ahora } : this.periodo(vista, ref);
    const hasta = Math.min(fin, ahora), actual = vista === 'anio' || fin > ahora;
    const horas = vista === 'anio' ? 8760 : Math.max(0, (hasta - desde) / HORA);
    const P = this.cfg.price, fW = this.fondoW();
    const filas = this.lista.map((a) => {
      const k = vista === 'anio' ? this.kwhAnual(a) : this.kwhAparato(a, desde, hasta);
      const w = actual ? this.vatiosAhora(a) : 0;
      const sub = this.medido(a) ? 'medido' : a.tipo === 'tele' ? `estimado: ${a.estimado_w} W × horas encendida` : `estimado: ${a.estimado_w} W`;
      return { id: a.id, nombre: a.nombre, grupo: a.grupo, habitacion: a.habitacion, kwh: k, eur: k * P, sub, w, medido: this.medido(a), calc: !!a.calculado, tele: a.tipo === 'tele' };
    });
    const zonas = {};  // por habitación (antes de juntar grupos, que pueden estar en sitios distintos)
    for (const f of filas) if (f.habitacion) { const z = zonas[f.habitacion] || (zonas[f.habitacion] = { kwh: 0, w: 0 }); z.kwh += f.kwh; z.w += f.w || 0; }
    // fondo y consumo real de la casa, día a día (los días con curva de la distribuidora, reales)
    let fondoK = 0, realK = 0, horasReal = 0, minW = [];
    if (vista === 'anio') fondoK = (fW * horas) / 1000;
    else for (let d = desde; d < hasta; d = Energia.finDia(d)) {
      const h1 = Math.min(Energia.finDia(d), hasta), hs = (h1 - d) / HORA;
      fondoK += (this.fondoDiaW(d) * hs) / 1000;
      if (this.esReal(d, h1)) { realK += this.casaKwh(d, h1); horasReal += hs; minW.push(this.casaDia.get(d).minW); }
    }
    const conocido = filas.reduce((t, f) => t + f.kwh, 0) + fondoK;
    let totalKwh;
    if (this.cfg.total_energy && vista !== 'anio') totalKwh = this.kwhAparato({ potencia: ['x'], energia: [this.cfg.total_energy] }, desde, hasta);
    else totalKwh = realK + (this.cfg.yearly_kwh / 8760) * (horas - horasReal);
    const real = horas ? horasReal / horas : 0, mW = minW.length ? minW.reduce((t, x) => t + x, 0) / minW.length : null;
    const fondoW = horas && vista !== 'anio' ? (fondoK * 1000) / horas : fW;
    filas.push({ id: 'fondo', nombre: 'Fondo sin medir', kwh: fondoK, sinMedir: true,
      sub: real > 0.5 ? `curva de Iberdrola: ~${Math.round(mW)} W la hora más baja, menos lo medido` : `router, HA, NAS y esperas (~${Math.round(fondoW)} W siempre)` });
    filas.push({ id: 'resto', nombre: 'Resto sin medir', sinMedir: true, oscuro: true,
      sub: real > 0.5 ? 'lo que marca Iberdrola y no se mide: lavadora, horno, aire, luces…' : vista === 'anio' ? 'lavadora, horno, cocina, luces sin domótica…' : 'lavadora, horno, cocina… (estimado)',
      kwh: Math.max(0, totalKwh - conocido) });
    // aparatos del mismo grupo (los dos monitores, los dos Echo) en una sola fila
    const juntas = [];
    for (const f of filas) {
      const g = f.grupo && juntas.find((x) => x.grupo === f.grupo);
      if (g) { g.kwh += f.kwh; g.w += f.w || 0; g.ids.push(f.id); } else juntas.push({ ...f, nombre: f.grupo || f.nombre, ids: [f.id] });
    }
    for (const f of juntas) {
      f.eur = f.kwh * P;
      if (f.medido) f.sub = `${f.calc ? 'calculado (PowerCalc)' : 'medido'}${actual ? ` · ${Aparatos.vatios(f.w)} W ahora` : ''}`;
      else if (f.tele && f.w) f.sub += ' · encendida ahora';
    }
    for (const z of Object.values(zonas)) z.eur = z.kwh * P;
    juntas.sort((a, b) => b.kwh - a.kwh);
    if (!actual) for (let i = juntas.length - 1; i >= 0; i--) if (!juntas[i].sinMedir && juntas[i].kwh < 0.005) juntas.splice(i, 1);  // lo que aún no se medía
    const kwh = Math.max(totalKwh, conocido);
    const fijo = this.cfg.fixed_day * (horas / 24);
    return { filas: juntas, zonas, kwh, energia: kwh * P, fijo, total: kwh * P + fijo, horas, fondoW: actual ? fW : fondoW, real, minW: mW, desde, fin, actual };
  }

  // barras del gráfico: [{etiqueta, partes: {id: kWh}, futuro, real, t}] (hoy: horas de un día · mes: días · anio: meses)
  // el «resto» solo sale donde hay consumo real de la casa (es lo real menos lo medido)
  barras(vista, ref) {
    const out = [], ahora = Date.now();
    const lim = this.limites().min;
    const tramo = (desde, hasta, etiqueta, serie, fondoW) => {
      const partes = {};
      const fin = Math.min(hasta, ahora);
      if (hasta <= lim) { out.push({ etiqueta, partes, futuro: false, real: 0, t: desde, sinDatos: true }); return; }  // antes de tener datos
      // parte del tramo con consumo real (un mes puede tenerlo solo hasta la última descarga)
      const finReal = this.iniCasa != null && desde >= this.iniCasa ? Math.min(fin, this.finCasa) : desde;
      const real = desde < ahora && finReal > desde ? (finReal - desde) / (fin - desde) : 0;
      if (desde < ahora) {
        for (const a of this.lista) partes[a.id] = this.kwhAparato(a, desde, fin, serie);
        if (fondoW != null) partes.fondo = (fondoW * (fin - desde)) / HORA / 1000;
        else { partes.fondo = 0; for (let d = desde; d < fin; d = Energia.finDia(d)) partes.fondo += (this.fondoDiaW(d) * (Math.min(Energia.finDia(d), fin) - d)) / HORA / 1000; }
        if (real) partes.resto = Math.max(0, this.casaKwh(desde, finReal) - Object.values(partes).reduce((t, x) => t + x, 0) * real);
      }
      out.push({ etiqueta, partes, futuro: desde >= ahora, real, t: desde });
    };
    if (vista === 'hoy') {
      const { desde, fin } = this.periodo('hoy', ref), fw = this.fondoDiaW(desde);
      for (let t = desde; t < fin; t += HORA) { const h = new Date(t).getHours(); tramo(t, t + HORA, h % 3 ? '' : String(h).padStart(2, '0'), 'hora', fw); }
    } else if (vista === 'mes') {
      const { desde, fin } = this.periodo('mes', ref);
      for (let t = desde; t < fin; t = Energia.finDia(t)) { const d = new Date(t).getDate(); tramo(t, Energia.finDia(t), d === 1 || d % 5 === 0 ? String(d) : '', 'dia'); }
    } else {
      const NOM = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'], hoy = new Date();
      for (let i = 11; i >= 0; i--) { const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1); tramo(+d, Energia.finMes(+d), NOM[d.getMonth()], 'dia'); }
    }
    return out;
  }
}

const COLORES = { dock: '#ffb547', tele: '#7aa7ff', aire: '#7fd6ff', monitor_izquierdo: '#c79bff', monitor_derecho: '#a98bff',
  echo_dot: '#ff8fb1', echo_show: '#ff6f9a', sonos: '#c8e46a', mesa: '#9be3b4', nevera: '#6fe0c8', lavavajillas: '#f59f7a', caldera: '#ff7a59',
  fondo: '#8a8f98', resto: '#5d626b' };
const color = (id, i = 0) => COLORES[id] || (id.startsWith('luces') ? '#ffe08a' : null) || ['#ffd27a', '#6fe0c8', '#f59f7a', '#b0c4ff'][i % 4];

/*
 * Página de energía (una vista aparte del panel):
 *   type: custom:home-energy-card
 *   path: /local/diorama/render/salida/
 *   back: /dashboard-diorama/casa     # botón «← Casa»
 *   kiosk: tablet                      # como en el diorama
 *   price: 0.215                       # €/kWh con impuestos
 *   fixed_day: 1.136                   # €/día fijo con impuestos (potencia, contador, bono social, seguro)
 *   yearly_kwh: 1970                   # consumo anual de la casa (facturas)
 *   base_w: 140                        # consumo de fondo de toda la casa (curva horaria de la distribuidora, de madrugada)
 *   tariff: Iberdrola Plan Estable · 2.0TD · 4,6 kW
 *   billed: { 2025: 602.53 }           # facturado por año (texto bajo el total)
 *   bills: [{ month: 2026-10, kwh: 183, eur: 75.12 }]
 *   savings: [{ text: Bajar la potencia a 3,5 kW, eur: -87 }]
 *   total_energy: sensor.casa_energia  # opcional: contador de toda la casa (sustituye a la estimación del resto)
 *   history_energy: iberdrola:consumo_casa   # opcional: consumo real por horas de la distribuidora (estadística importada);
 *                                      # con él, los días y meses pasados llevan el total real y el «resto sin medir» sale en las barras
 * Las flechas ‹ › recorren días y meses pasados; tocar un mes del año abre ese mes, y un día del mes, ese día.
 *   devices: { tele: media_player.television }
 * En el diorama, `energy: /dashboard-diorama/energia` añade la pastilla «⚡ … € hoy» que abre esta página.
 */
class HomeEnergyCard extends HTMLElement {
  setConfig(config) {
    if (!config.path) throw new Error('Falta "path" (carpeta con indice.json y aparatos.json)');
    this._config = { back: null, ...config };
    this._path = config.path.endsWith('/') ? config.path : config.path + '/';
    this._vista = this._vista || 'hoy';
    if (!this._root) this._montar();
    this._cargar();
  }

  getCardSize() { return 10; }

  set hass(hass) {
    const primera = !this._hass;
    this._hass = hass;
    this._kiosko();
    if (!this._modelo) return;
    this._modelo.hass = hass;
    if (primera || Date.now() - (this._modelo.cargadoEn || 0) > 5 * 60e3) this._actualizar();
    else if (Date.now() - (this._pintadoEn || 0) > 15e3) this._pintar();  // los vatios de ahora, sin volver a pedir datos
  }

  connectedCallback() { if (this._modelo && this._hass) this._actualizar(); }

  _montar() {
    this._root = this.attachShadow({ mode: 'open' });
    this._root.innerHTML = `<style>
      :host { display: block; --naranja: #ffb547; --txt: #f3f0ea; --suave: rgba(243,240,234,.58); --linea: rgba(255,255,255,.08); --tarjeta: rgba(255,255,255,.035); }
      ha-card { height: calc(100vh - var(--cabecera, 56px)); height: calc(100dvh - var(--cabecera, 56px)); overflow: hidden; position: relative; color: var(--txt);
                background: radial-gradient(1200px 700px at 20% 0%, #1a1d24, #0a0c10 70%); border: 0; border-radius: 0;
                font: 15px/1.35 var(--paper-font-body1_-_font-family, "Segoe UI", system-ui, sans-serif); touch-action: pan-y; user-select: none; }
      .pag { position: absolute; inset: 0; display: grid; grid-template-columns: minmax(300px, 34%) 1fr; grid-template-rows: auto 1fr;
             gap: 1.6vh 1.4vw; padding: 2.4vh 2.2vw; }
      .sup { grid-column: 1 / 3; display: flex; align-items: center; gap: 18px; }
      .volver { background: var(--tarjeta); border: 1px solid var(--linea); border-radius: 999px; padding: 8px 16px 8px 12px; color: var(--txt); font: inherit; cursor: pointer; }
      .titulo { font-size: 24px; font-weight: 600; }
      .tabs { display: flex; gap: 6px; background: rgba(255,255,255,.06); border-radius: 999px; padding: 4px; margin: 0 auto; }
      .tabs button { padding: 7px 24px; border-radius: 999px; border: 0; background: none; color: var(--suave); font: inherit; cursor: pointer; }
      .tabs button.on { background: var(--naranja); color: #1b1206; font-weight: 600; }
      .tarifa { font-size: 13px; color: var(--suave); text-align: right; }
      .col { display: flex; flex-direction: column; gap: 1.6vh; min-height: 0; }
      .card { background: var(--tarjeta); border: 1px solid var(--linea); border-radius: 18px; padding: 2vh 1.5vw; position: relative; min-height: 0; }
      h1 { font-size: clamp(40px, 6.5vh, 70px); font-weight: 300; letter-spacing: -1px; line-height: 1; margin: 0; }
      h1 small { font-size: 18px; color: var(--suave); font-weight: 400; margin-left: 8px; letter-spacing: 0; }
      .sub { color: var(--suave); font-size: 13.5px; margin-top: 8px; }
      .stack { display: flex; height: 12px; border-radius: 6px; overflow: hidden; margin: 14px 0 6px; background: rgba(255,255,255,.05); }
      .leyenda { display: flex; justify-content: space-between; font-size: 13px; color: var(--suave); gap: 10px; }
      .leyenda b, .ahora b { color: var(--txt); }
      .ahora { font-size: 14px; color: var(--suave); margin-top: 10px; } .ahora b { color: var(--naranja); font-size: 18px; }
      h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: var(--suave); font-weight: 600; margin: 0 0 1.2vh; }
      .mini { flex: 1; padding: 0; overflow: hidden; }
      .mini .marco { position: absolute; left: -25%; width: 136%; top: 50%; aspect-ratio: var(--ar); transform: translateY(-50%); }
      .mini img { position: absolute; inset: 0; width: 100%; height: 100%; filter: brightness(.5) saturate(.75); }
      .mini img.noche { filter: brightness(1.15); }
      .mini h2 { position: absolute; left: 16px; top: 12px; z-index: 1; }
      .tag { position: absolute; transform: translate(-50%,-50%); background: rgba(10,12,16,.82); border: 1px solid rgba(255,181,71,.55);
             border-radius: 12px; padding: 4px 9px; font-size: 13px; white-space: nowrap; }
      .tag b { color: var(--naranja); } .tag i { display: block; font-style: normal; font-size: 11px; color: var(--suave); }
      .ah { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: .7vh 0; border-bottom: 1px solid var(--linea); font-size: 14px; }
      .ah:last-child { border: 0; } .ah b { color: #8fe3a8; font-size: 16px; white-space: nowrap; }
      .graf { flex: 0 0 36%; display: flex; flex-direction: column; }
      .graf .ley { position: absolute; right: 1.5vw; top: 2vh; display: flex; gap: 14px; font-size: 12px; color: var(--suave); }
      .graf .ley i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }
      .barras { flex: 1; display: flex; align-items: flex-end; gap: var(--hueco, 10px); border-bottom: 1px solid var(--linea); padding: 18px 2px 0; min-height: 0; }
      .barras .m { flex: 1; display: flex; flex-direction: column-reverse; position: relative; height: 100%; justify-content: flex-start; }
      .barras .m i { display: block; flex: none; } .barras .m i:last-child { border-radius: 4px 4px 0 0; }
      .barras .m .v { position: absolute; width: 100%; text-align: center; font-size: 11.5px; color: var(--suave); transform: translateY(-110%); }
      .barras .m.real .v { color: var(--txt); font-weight: 600; }
      .barras .m.fut { opacity: .15; } .barras .m.curso { opacity: .5; }
      .ejes { display: flex; gap: var(--hueco, 10px); padding: 5px 2px 0; } .ejes span { flex: 1; text-align: center; font-size: 12px; color: var(--suave); }
      .lista { flex: 1; overflow: hidden; display: flex; flex-direction: column; }
      .cols { display: grid; grid-template-columns: 1fr 1fr; column-gap: 2.2vw; align-content: start; flex: 1; }
      .fila { display: grid; grid-template-columns: 16px 1fr auto 60px; align-items: center; gap: 2px 8px; padding: .55vh 0 .2vh; font-size: 14.5px; cursor: default; }
      .fila[data-info] { cursor: pointer; }
      .fila .p { width: 11px; height: 11px; border-radius: 3px; }
      .fila .n small { display: block; font-size: 11.5px; color: var(--suave); }
      .fila .k { text-align: right; color: var(--suave); font-size: 13px; } .fila .e { text-align: right; font-weight: 600; }
      .fila .b { grid-column: 2 / 5; height: 4px; border-radius: 2px; background: rgba(255,255,255,.05); }
      .fila .b i { display: block; height: 100%; border-radius: 2px; }
      .rayas { background-image: repeating-linear-gradient(135deg, rgba(255,255,255,.32) 0 4px, rgba(255,255,255,.08) 4px 8px) !important; background-color: transparent !important; }
      .rayas2 { background-image: repeating-linear-gradient(45deg, rgba(255,255,255,.10) 0 1px, transparent 1px 6px) !important; background-color: #4a5260 !important; }
      .tabs:has(+ .nav) { margin: 0 0 0 auto; }
      .nav { margin: 0 auto 0 0; display: flex; align-items: center; gap: 4px; background: rgba(255,255,255,.06); border-radius: 999px; padding: 4px; }
      .nav span { min-width: 150px; text-align: center; font-weight: 600; } .nav span::first-letter { text-transform: uppercase; }
      .nav button { width: 34px; height: 34px; border-radius: 999px; border: 0; background: none; color: var(--txt); font: inherit; font-size: 22px; line-height: 1; cursor: pointer; }
      .nav button:disabled { opacity: .2; cursor: default; }
      .nav button.ya { width: auto; padding: 0 14px; font-size: 14px; background: var(--naranja); color: #1b1206; font-weight: 600; }
      .barras .m.toca { cursor: pointer; } .barras .m.toca:hover { filter: brightness(1.25); }
      .pie { font-size: 12px; color: var(--suave); margin-top: auto; padding-top: 8px; }
      .cy { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: .6vh 0; border-bottom: 1px solid var(--linea); font-size: 14px; }
      .cy:last-child { border: 0; } .cy small { color: var(--suave); font-size: 12.5px; text-align: right; } .cy b { color: var(--naranja); }
      .cy .i { display: inline-block; width: 9px; height: 9px; border-radius: 3px; margin-right: 7px; }
      .reparto { height: 8px; margin: 0 0 6px; } .rep { justify-content: flex-start; gap: 4px 16px; flex-wrap: wrap; font-size: 12px; margin-bottom: .8vh; }
      .aviso { padding: 24px; color: var(--suave); }
      /* tema claro (de día): tonos crema */
      ha-card.claro { --naranja: #f29a1f; --txt: #2b2723; --suave: rgba(43,39,35,.56); --linea: rgba(43,39,35,.08); --tarjeta: rgba(255,255,255,.66);
                      background: radial-gradient(1400px 800px at 15% 0%, #faf7f3, #ebe4da 75%); }
      ha-card.claro .card { border: 1px solid rgba(255,255,255,.9); box-shadow: 0 10px 30px rgba(120,92,55,.10), inset 0 1px 0 #fff; border-radius: 22px; }
      ha-card.claro .volver { background: rgba(255,255,255,.75); border-color: rgba(255,255,255,.9); box-shadow: 0 2px 10px rgba(120,92,55,.10); }
      ha-card.claro .tabs { background: rgba(255,255,255,.6); box-shadow: inset 0 1px 2px rgba(120,92,55,.10); }
      ha-card.claro .tabs button.on { background: linear-gradient(180deg, #ffc15a, #f29a1f); color: #2b1a05; box-shadow: 0 3px 10px rgba(242,154,31,.35); }
      ha-card.claro .stack, ha-card.claro .fila .b { background: rgba(43,39,35,.07); }
      ha-card.claro .rayas { background-image: repeating-linear-gradient(135deg, rgba(43,39,35,.30) 0 4px, rgba(43,39,35,.07) 4px 8px) !important; }
      ha-card.claro .rayas2 { background-image: repeating-linear-gradient(45deg, rgba(255,255,255,.30) 0 1px, transparent 1px 6px) !important; background-color: #a99c8e !important; }
      ha-card.claro .nav { background: rgba(255,255,255,.6); box-shadow: inset 0 1px 2px rgba(120,92,55,.10); }
      ha-card.claro .nav button.ya { background: linear-gradient(180deg, #ffc15a, #f29a1f); color: #2b1a05; }
      ha-card.claro .mini img { filter: none; }
      ha-card.claro .tag { background: rgba(255,255,255,.9); border: 1px solid #fff; box-shadow: 0 4px 14px rgba(120,92,55,.18); }
      ha-card.claro .tag b, ha-card.claro .ahora b, ha-card.claro .cy b { color: #e08a10; }
      ha-card.claro .ah b { color: #2f9a5a; }
      @media (max-width: 900px) {
        ha-card { height: auto; overflow: visible; } .pag { position: static; grid-template-columns: 1fr; }
        .sup { grid-column: 1; flex-wrap: wrap; } .tarifa { display: none; } .mini { min-height: 260px; } .graf { min-height: 260px; } .cols { grid-template-columns: 1fr; }
      }
    </style><ha-card><div class="aviso">Cargando la energía…</div></ha-card>`;
    this._card = this._root.querySelector('ha-card');
    let x0 = null, y0 = null;  // deslizar a izquierda/derecha cambia entre hoy, mes y año
    this._card.addEventListener('pointerdown', (e) => { x0 = e.clientX; y0 = e.clientY; });
    this._card.addEventListener('pointerup', (e) => {
      if (x0 == null) return;
      const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
      if (Math.abs(dx) > 70 && Math.abs(dx) > 1.5 * Math.abs(dy)) this._mover(dx < 0 ? 1 : -1);
    });
  }

  _mover(paso) {
    const V = ['hoy', 'mes', 'anio'], i = V.indexOf(this._vista) + paso;
    if (i < 0 || i >= V.length) return;
    this._vista = V[i]; this._pintar();
  }

  async _cargar() {
    try {
      const [ri, ra] = await Promise.all([fetch(`${this._path}indice.json?v=${VERSION}`, { cache: 'no-cache' }),
        fetch(`${this._path}aparatos.json?v=${VERSION}`, { cache: 'no-cache' })]);
      this._indice = await ri.json();
      this._modelo = new Energia(this._config, (await ra.json()).aparatos || []);
    } catch (e) { this._card.innerHTML = `<div class="aviso">No encuentro ${this._path}indice.json o aparatos.json</div>`; return; }
    this._card.style.setProperty('--ar', (this._indice.resolucion[0] / this._indice.resolucion[1]).toFixed(4));
    const cab = this._config.header ?? 'var(--header-height, 56px)';
    this._card.style.setProperty('--cabecera', typeof cab === 'number' ? `${cab}px` : cab);
    this._kioskoAplicado = undefined;
    if (this._hass) this.hass = this._hass;
  }

  async _actualizar() {
    if (this._cargando) return;
    this._cargando = true;
    try { await this._modelo.cargar(this._hass); this._error = null; } catch (e) { this._error = e.message || String(e); }
    this._cargando = false;
    this._pintar();
  }

  _imagenFondo() {  // la del diorama: de día, la posición de sol más cercana; de noche, la de noche
    const s = this._hass.states['sun.sun'];
    const el = s ? Number(s.attributes.elevation) : 30, az = s ? Number(s.attributes.azimuth) : 210;
    if (el < 3 || !this._indice.sol || !this._indice.sol.length) return 'noche.jpg';
    const d = (p) => Math.hypot(((p.az - az + 540) % 360) - 180, p.el - el);
    return [...this._indice.sol].sort((p, q) => d(p) - d(q))[0].archivo;
  }

  _pintar() {
    if (!this._modelo || !this._modelo.cargadoEn) {
      if (this._error) this._card.innerHTML = `<div class="aviso">No puedo leer las estadísticas de energía: ${this._error}</div>`;
      return;
    }
    this._pintadoEn = Date.now();
    const M = this._modelo, C = this._config, v = this._vista;
    this._ref = this._ref || {};
    const ref = v === 'anio' ? undefined : this._ref[v] ?? undefined;
    if (v === 'hoy' && ref != null) M.cargarDia(ref).then((nuevo) => nuevo && this._pintar()).catch(() => {});
    const r = M.resumen(v, ref);
    const E = Energia.euros, K = Energia.kwh, P = C.price ?? 0.215;
    const hora = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    const diasMes = Math.round((r.fin - r.desde) / DIA);
    const origen = r.real >= 0.99 ? 'real (Iberdrola)' : r.real > 0 ? `${Math.round(r.real * 100)} % real (Iberdrola)` : 'estimado';
    const fecha = (t, o) => new Date(t).toLocaleDateString('es-ES', o);
    // --- total
    let cab, sub, ahora = '';
    if (v === 'hoy' && r.actual) {
      const media = M.mediaRealKwh();
      cab = `${E(r.total, 2)}<small>hoy, hasta las ${hora}</small>`;
      sub = media ? `≈ ${K(r.kwh)} · media real de tu casa: ${E(media.kwh * P + (C.fixed_day || 0), 2)}/día (últimos ${media.dias} días con datos)`
        : `≈ ${K(r.kwh)} · media de tu casa: ${E(((C.yearly_kwh || 0) * P) / 365 + (C.fixed_day || 0), 2)}/día`;
    } else if (v === 'hoy') {
      cab = `${E(r.total, 2)}<small>${fecha(r.desde, { weekday: 'long', day: 'numeric', month: 'short' })}</small>`;
      sub = `≈ ${K(r.kwh)} · ${origen}${r.minW != null ? ` · la hora más baja, ${Math.round(r.minW)} W` : ''}`;
    } else if (v === 'mes' && r.actual) {
      const prev = (r.total / r.horas) * 24 * diasMes;
      cab = `${E(r.total, 0)}<small>este mes · previsión ${E(prev, 0)}</small>`;
      sub = `≈ ${K(r.kwh)} en ${Math.ceil(r.horas / 24)} días · ${origen}`;
    } else if (v === 'mes') {
      cab = `${E(r.total, 0)}<small>${fecha(r.desde, { month: 'long', year: 'numeric' })}</small>`;
      sub = `≈ ${K(r.kwh)} · ${E(r.total / diasMes, 2)}/día · ${origen}${r.minW != null ? ` · fondo de madrugada ~${Math.round(r.minW)} W` : ''}`;
    } else {
      cab = `${E(r.total, 0)}<small>al año · ${E(r.total / 12, 0)}/mes</small>`;
      const fact = Object.entries(C.billed || {}).map(([a, e]) => `${a} → ${E(Number(e), 0)}`).join(' · ');
      sub = `${K(r.kwh)} al año · ${K(r.kwh / 365)} al día${fact ? `<br>Facturado: ${fact}` : ''}`;
    }
    const wMedidos = M.lista.reduce((t, a) => t + M.vatiosAhora(a), 0);
    if (v === 'hoy' && r.actual) ahora = `<div class="ahora">Ahora mismo: <b>${Math.round(wMedidos)} W</b> en lo medido + ~${Math.round(r.fondoW)} W de fondo</div>`;
    const total = `<div class="card"><h1>${cab}</h1><div class="sub">${sub}</div>
      <div class="stack"><i style="flex:${r.fijo};background:#3e4552"></i><i style="flex:${r.energia};background:var(--naranja)"></i></div>
      <div class="leyenda"><span><b>${E(r.fijo, v === 'hoy' ? 2 : 0)}</b> fijo: potencia, contador${C.fixed_day > 1.1 ? ', seguro' : ''}</span><span><b>${E(r.energia, v === 'hoy' ? 2 : 0)}</b> energía</span></div>${ahora}</div>`;
    // --- diorama pequeño con el coste por zona
    const tags = Object.entries(r.zonas).map(([h, z]) => {
      const hab = this._indice.habitaciones[h]; if (!hab) return '';
      const [u, vv] = hab.centro;
      const txt = v === 'hoy' && r.actual ? `<b>${Math.round(z.w)} W</b><i>${hab.nombre.toLowerCase()} · ${E(z.eur, 2)} hoy</i>` : `<b>${E(z.eur)}</b><i>${hab.nombre.toLowerCase()}</i>`;
      return `<div class="tag" style="left:${u * 100}%;top:${vv * 100}%">${txt}</div>`;
    }).join('');
    const fondo = this._imagenFondo();
    const sol = this._hass.states['sun.sun'], claro = temaClaro(C, sol ? Number(sol.attributes.elevation) : 30);
    this._card.classList.toggle('claro', claro);
    let srcFondo = this._path + fondo;
    if (claro && fondo !== 'noche.jpg') {  // el suelo en crema, como en el diorama
      const ya = SueloCrema.ya(this._path, fondo);
      if (ya) srcFondo = ya; else SueloCrema.url(this._path, fondo).then(() => this._pintar());
    }
    const mini = `<div class="card mini"><h2>${v === 'hoy' ? (r.actual ? 'Ahora por zona' : 'Ese día por zona (lo medido)') : v === 'mes' ? (r.actual ? 'Este mes por zona' : 'Ese mes por zona (lo medido)') : 'Al año por zona'}</h2>
      <div class="marco"><img src="${srcFondo}" alt=""${fondo === 'noche.jpg' ? ' class="noche"' : ''}>${tags}</div></div>`;
    // --- lavados, motor de la nevera y lo que se gasta siempre
    const hhmm = (t) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    const cuando = (t) => {
      const d = new Date(t), h0 = new Date(); h0.setHours(0, 0, 0, 0);
      const dia = +d >= +h0 ? 'hoy' : +d >= +h0 - DIA ? 'ayer' : d.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '');
      return `${dia} ${hhmm(t)}`;
    };
    const dura = (ms) => { const m = Math.round(ms / 60e3); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
    const cy = [];
    M.lista.forEach((a) => {
      const pto = `<i class="i" style="background:${color(a.id)}"></i>`;
      if (a.ciclos) {
        const cs = M.ciclos(a), u = cs[cs.length - 1];
        const txt = !u ? 'sin lavados en 7 días'
          : u.enCurso ? `<b>en marcha</b> desde las ${hhmm(u.inicio)} · ${dura(Date.now() - u.inicio)} · ${K(u.wh / 1000)}`
            : `último ${cuando(u.fin)} · ${dura(u.fin - u.inicio)} · ${K(u.wh / 1000)} · ${E(u.wh / 1000 * P)}${cs.length > 1 ? ` · ${cs.length} en 7 días` : ''}`;
        cy.push(`<div class="cy"><span>${pto}${a.nombre}</span><small>${txt}</small></div>`);
      }
      if (a.motor) {
        const m = M.motor(a);
        const hs = m && (m.horas >= 23 ? '24 h' : `${Math.round(m.horas)} h`);
        cy.push(`<div class="cy"><span>${pto}${a.nombre}</span><small>${!m ? 'aún sin datos del motor'
          : m.quemador != null ? `bomba el <b>${Math.round(m.parte * 100)} %</b> · quemador el <b>${Math.round(m.quemador * 100)} %</b>, ${m.arranques} encendidos al día (${hs})`
            : `${a.tipo === 'nevera' ? 'motor ' : ''}en marcha el <b>${Math.round(m.parte * 100)} %</b> del tiempo (${hs})`}</small></div>`);
      }
    });
    if (C.base_w) {
      cy.push(`<div class="cy"><span>Siempre encendido <b>~${Math.round(C.base_w)} W</b></span><small>${E(C.base_w * 8.76 * P, 0)}/año · ${Math.round(r.fondoW)} W sin medir</small></div>`);
    }
    const ciclos = cy.length ? `<div class="card"><h2>Lavados y consumo fijo</h2>${cy.join('')}</div>` : '';
    const ahorros = (C.savings || []).length ? `<div class="card"><h2>Dónde ahorrar</h2>${C.savings.map((s) =>
      `<div class="ah"><span>${s.text}</span><b>${s.eur < 0 ? '−' : ''}${Math.abs(s.eur)} €/año</b></div>`).join('')}</div>` : '';
    // --- gráfico
    const ids = M.lista.map((a) => a.id);
    const bs = M.barras(v, ref), orden = ['fondo', ...ids, 'resto'], hayReal = bs.some((b) => b.real);
    const suma = (b) => Object.values(b.partes).reduce((t, x) => t + x, 0);
    const facturas = Object.fromEntries((C.bills || []).map((b) => [b.month, b]));
    if (v === 'anio') for (const b of bs) {  // € de cada mes: energía + fijo; sin consumo real, la factura si la hay
      const d = new Date(b.t), dias = Math.round((Energia.finMes(b.t) - b.t) / DIA);
      const f = facturas[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`];
      if (!b.real && f) { b.factura = f.kwh; b.eur = f.eur; } else if (!b.real && Energia.finMes(b.t) > Date.now()) b.eur = M.resumen('mes').total;  // en curso, con el resto estimado
      else if (suma(b) > 0) b.eur = suma(b) * P + (C.fixed_day || 0) * Math.min(dias, (Date.now() - b.t) / DIA);
      else b.eur = null;
      b.estimado = !b.real && !f && b.eur != null;
    }
    const max = Math.max(0.05, ...bs.map((b) => b.factura || suma(b)));
    const hueco = v === 'hoy' ? 5 : v === 'mes' ? 3 : 10, pulsable = v !== 'hoy';
    const titG = { hoy: 'Hora a hora · kWh', mes: 'Día a día · kWh · toca un día para verlo', anio: 'Mes a mes · kWh · toca un mes para verlo' }[v];
    const graf = `<h2>${titG}</h2>
      <div class="ley"><span><i class="rayas"></i>fondo sin medir</span>${hayReal ? '<span><i class="rayas2"></i>resto sin medir (Iberdrola)</span>' : `<span>el resto sin medir no sale aquí${C.total_energy ? '' : ' (no hay contador de la casa)'}</span>`}</div>
      <div class="barras" style="--hueco:${hueco}px">${bs.map((b) => `<div class="m${b.futuro ? ' fut' : ''}${(b.real && b.real < 0.99) || b.estimado ? ' curso' : ''}${b.real >= 0.99 || b.factura ? ' real' : ''}${pulsable && !b.futuro && !b.sinDatos ? ' toca' : ''}" data-t="${b.t}">${
        b.factura ? `<i class="rayas2" style="height:${(b.factura / max) * 88}%"></i>` : orden.map((id, i) =>
          `<i class="${id === 'fondo' ? 'rayas' : id === 'resto' ? 'rayas2' : ''}" style="height:${((b.partes[id] || 0) / max) * (v === 'anio' ? 88 : 92)}%;background:${color(id, i)}"></i>`).join('')}${
        v === 'anio' ? `<span class="v" style="bottom:${((b.factura || suma(b)) / max) * 88}%">${b.eur != null ? `${b.estimado ? '~' : ''}${Math.round(b.eur)} €` : '—'}</span>` : ''}</div>`).join('')}</div>
      <div class="ejes" style="--hueco:${hueco}px">${bs.map((b) => `<span>${b.etiqueta}</span>`).join('')}</div>`;
    // --- lista de aparatos
    const mx = Math.max(0.001, ...r.filas.map((f) => f.kwh));
    const fila = (f, i) => { const a = f.ids && f.ids.length === 1 && M.lista.find((x) => x.id === f.id), info = a && (a.info || M.ent(a));
      const ray = f.sinMedir ? (f.oscuro ? 'rayas2' : 'rayas') : '';
      return `<div class="fila"${info ? ` data-info="${info}"` : ''}><i class="p ${ray}" style="background:${color(f.id, i)}"></i>
        <div class="n">${f.nombre}<small>${f.sub}</small></div><div class="k">${K(f.kwh)}</div><div class="e">${E(f.eur)}</div>
        <div class="b"><i class="${ray}" style="width:${Math.max(1, (f.kwh / mx) * 100)}%;background:${color(f.id, i)}"></i></div></div>`; };
    const mitad = Math.ceil(r.filas.length / 2);
    const titulo = { hoy: r.actual ? 'Hoy por aparato' : 'Ese día por aparato', mes: r.actual ? 'Este mes por aparato' : 'Ese mes por aparato', anio: '¿En qué se va la energía? · al año' }[v];
    const totK = r.filas.reduce((t, f) => t + f.kwh, 0);
    const reparto = totK > 0 ? `<div class="stack reparto">${r.filas.map((f, i) => `<i class="${f.sinMedir ? (f.oscuro ? 'rayas2' : 'rayas') : ''}" style="flex:${f.kwh};background:${color(f.id, i)}"></i>`).join('')}</div>
      <div class="leyenda rep">${r.filas.slice(0, 5).map((f) => `<span>${f.nombre} <b>${Math.round((f.kwh / totK) * 100)} %</b></span>`).join('')}</div>` : '';
    const nota = r.real > 0 || hayReal ? ` · con datos de Iberdrola (hasta el ${fecha(M.finCasa - 1, { day: 'numeric', month: 'short' })}) el total es real y el reparto, estimado` : ' · estimado mientras haya pocos días de datos';
    const lista = `<div class="card lista"><h2>${titulo}</h2>${reparto}<div class="cols"><div>${r.filas.slice(0, mitad).map(fila).join('')}</div>
      <div>${r.filas.slice(mitad).map((f, i) => fila(f, i + mitad)).join('')}</div></div>
      <div class="pie">${P.toLocaleString('es-ES')} €/kWh con impuestos · medido con enchufes Shelly, luces calculadas con PowerCalc · rayado = sin medir${v === 'anio' ? ' (factura menos lo medido)' : ''}${nota}</div></div>`;
    const tabs = ['hoy', 'mes', 'anio'].map((x) => `<button data-v="${x}" class="${x === v ? 'on' : ''}">${{ hoy: 'Día', mes: 'Mes', anio: 'Año' }[x]}</button>`).join('');
    // --- moverse por días o meses
    let nav = '';
    if (v !== 'anio') {
      const lim = M.limites(), d0 = new Date(r.desde);
      const ant = v === 'hoy' ? Energia.dia(r.desde - HORA) : +new Date(d0.getFullYear(), d0.getMonth() - 1, 1);
      const sig = v === 'hoy' ? Energia.finDia(r.desde) : Energia.finMes(r.desde);
      const puedeAnt = (v === 'hoy' ? Energia.finDia(ant) : Energia.finMes(ant)) > lim.min;
      const ayer = v === 'hoy' && r.desde === Energia.dia(M.hoy0 - HORA);
      const etq = r.actual ? (v === 'hoy' ? 'Hoy' : fecha(r.desde, { month: 'long' })) : ayer ? 'Ayer'
        : v === 'hoy' ? fecha(r.desde, { weekday: 'short', day: 'numeric', month: 'short' }) : fecha(r.desde, { month: 'long', year: 'numeric' });
      nav = `<div class="nav"><button data-t="${ant}"${puedeAnt ? '' : ' disabled'}>‹</button><span>${etq}</span><button data-t="${sig}"${r.actual ? ' disabled' : ''}>›</button>${
        r.actual ? '' : '<button class="ya" data-t="">Hoy</button>'}</div>`;
    }
    this._card.innerHTML = `<div class="pag">
      <div class="sup">${C.back ? '<button class="volver">← Casa</button>' : ''}<div class="titulo">⚡ Energía</div><div class="tabs">${tabs}</div>${nav}
        <div class="tarifa">${C.tariff || ''}${C.tariff ? '<br>' : ''}${P.toLocaleString('es-ES')} €/kWh con impuestos</div></div>
      <div class="col">${total}${ciclos}${mini}${ahorros}</div>
      <div class="col"><div class="card graf">${graf}</div>${lista}</div></div>`;
    this._card.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { this._vista = b.dataset.v; this._pintar(); }));
    const ir = (vista, t) => { this._vista = vista; this._ref[vista] = t; this._pintar(); };
    this._card.querySelectorAll('.nav button').forEach((b) => b.addEventListener('click', () => {
      const t = b.dataset.t ? Number(b.dataset.t) : null;
      const esActual = t == null || (v === 'hoy' ? t >= M.hoy0 : Energia.finMes(t) > Date.now());
      ir(v, esActual ? null : t);
    }));
    this._card.querySelectorAll('.barras .m.toca').forEach((b) => b.addEventListener('click', () => {
      const t = Number(b.dataset.t), sig = v === 'mes' ? 'hoy' : 'mes';
      ir(sig, (sig === 'hoy' ? t >= M.hoy0 : Energia.finMes(t) > Date.now()) ? null : t);
    }));
    const volver = this._card.querySelector('.volver'); if (volver) volver.addEventListener('click', () => navegar(C.back));
    this._card.querySelectorAll('.fila[data-info]').forEach((f) => f.addEventListener('click', () =>
      this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: f.dataset.info }, bubbles: true, composed: true }))));
  }
}
HomeEnergyCard.prototype._kioskoActivo = Home3dCard.prototype._kioskoActivo;
HomeEnergyCard.prototype._kiosko = Home3dCard.prototype._kiosko;

/*
 * Panel de la casa (pensado para la tablet en vertical; en horizontal se reparte en tres columnas):
 * saludo y tiempo, pastillas de estado, el diorama en pequeño (solo para mirar), electrodomésticos,
 * energía de hoy, lo que se ve en la tele y lo que suena, el robot y las luces encendidas.
 *   type: custom:home-panel-card
 *   path: /local/diorama/render/salida/
 *   energy: /dashboard-diorama/energia   # tarifa de esa tarjeta de energía; la pastilla de € la abre
 *   name: Jorge                           # saludo (opcional)
 *   inside: sensor.echo_dot_de_jorge_temperatura   # «dentro 22,3°»
 *   person: person.jorge_izquierdo        # pastilla «En casa» / «Fuera»
 *   tv: media_player.television
 *   tv_apps: [Netflix, Movistar Plus, Live TV, PlayStation 5]   # atajos: nombres de la lista de fuentes de la tele
 *   console: media_player.salon_playstation_5
 *   music: [media_player.echo_show_de_jorge, media_player.echo_dot_de_jorge, media_player.oficina_oficina]
 *   appliances: [lavavajillas, nevera, caldera, lavadora]   # ids de aparatos.json; los que no estén salen «sin medidor»
 *   room_names: { dormitorio_2: Paula }   # nombres cortos de habitación (robot y luces)
 *   vacuum: vacuum.roborock            # opcional (sin él, la tarjeta del robot espera). «Limpiar…» deja elegir toda la casa o
 *                                      # habitaciones y el modo (aspirar/fregar); mientras limpia, el robot se mueve por el diorama
 *   vacuum_rooms: { salon: 16, cocina: 17 }   # segmento del robot de cada habitación (limpiar por habitaciones)
 *   labels:                            # etiquetas sobre el diorama pequeño
 *     - { entity: sensor.echo_dot_de_jorge_temperatura, room: salon }
 *     - { room: despacho, power: true }  # vatios de los aparatos de esa habitación
 *   theme, kiosk, header: como en el diorama
 */
const ICONO_TIEMPO = { sunny: '☀️', 'clear-night': '🌙', partlycloudy: '⛅', cloudy: '☁️', rainy: '🌧️', pouring: '🌧️',
  'lightning-rainy': '⛈️', lightning: '🌩️', snowy: '❄️', 'snowy-rainy': '🌨️', fog: '🌫️', hail: '🌨️', windy: '💨', exceptional: '⚠️' };
const TIPO_ICONO = { lavavajillas: '🍽️', lavadora: '🧺', nevera: '🧊', caldera: '🔥', secadora: '🌀', horno: '♨️' };
// El robot delante de su base (torre blanca con los depósitos), como en los paneles de Roborock.
const ICONO_ROBOT = `<svg class="ic" viewBox="0 0 80 80" aria-hidden="true"><defs>
  <linearGradient id="rb1" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#e4e1dc"/></linearGradient>
  <linearGradient id="rb2" x1="0" x2="1"><stop offset="0" stop-color="#f4f2ee"/><stop offset="1" stop-color="#d9d5cf"/></linearGradient></defs>
  <ellipse cx="40" cy="73" rx="30" ry="4.5" fill="#000" opacity=".12"/>
  <rect x="22" y="6" width="36" height="58" rx="7" fill="url(#rb2)" stroke="#cfcac3"/>
  <rect x="27" y="11" width="26" height="15" rx="4" fill="#3a3a3c"/><rect x="29.5" y="13.5" width="21" height="2" rx="1" fill="#6b6b70"/>
  <circle cx="40" cy="31.5" r="1.6" fill="#7fd27f"/>
  <rect x="27" y="36" width="10" height="14" rx="3" fill="#e9e6e1" stroke="#d6d1ca"/><rect x="43" y="36" width="10" height="14" rx="3" fill="#e9e6e1" stroke="#d6d1ca"/>
  <path d="M33 39v7M47 39v7" stroke="#8fc7ef" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M14 66 Q16 60 24 60 H56 Q64 60 66 66 Z" fill="#dedad4" stroke="#cfcac3"/>
  <ellipse cx="40" cy="64" rx="22" ry="8.5" fill="url(#rb1)" stroke="#c9c4bd"/><ellipse cx="40" cy="62.5" rx="22" ry="7.5" fill="#fbfaf8"/>
  <ellipse cx="40" cy="58.8" rx="6.5" ry="2.8" fill="#e8e5e0" stroke="#cfcac3"/></svg>`;
const MODOS_ROBOT = [['vac_and_mop', 'Aspirar y fregar'], ['vacuum', 'Solo aspirar'], ['mop', 'Solo fregar']];
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (x, d = 1) => Number(x).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
const hhmm = (t) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const duracion = (ms) => { const m = Math.max(0, Math.round(ms / 60e3)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };

class HomePanelCard extends HTMLElement {
  setConfig(config) {
    if (!config.path) throw new Error('Falta "path" (carpeta con indice.json y aparatos.json)');
    this._config = { appliances: ['lavavajillas', 'nevera', 'caldera', 'lavadora'], tv_apps: [], music: [], labels: [], ...config };
    this._path = config.path.endsWith('/') ? config.path : config.path + '/';
    this._habsRobot = this._habsRobot || new Set();
    if (!this._root) this._montar();
    this._cargar();
  }

  getCardSize() { return 12; }

  set hass(hass) {
    this._hass = hass;
    this._kiosko();
    if (!this._indice) return;
    this._iniciarEnergia();
    if (this._robotMapa) this._robotMapa.poner(hass, this._config.vacuum);
    // repinta si cambia algo que se ve (estados, títulos) y, como mucho cada 15 s, por los vatios
    const C = this._config, S = hass.states;
    const ids = [C.tv, C.console, C.vacuum, C.person, C.inside, this._entidadTiempo(), ...C.music,
      ...['current_room', 'clean_percent', 'cleaning_area', 'vacuum_error', 'cleaning_mode'].map((k) => this._robotEnt(k)),
      ...this._indice.luces.filter((l) => l.entidad).map((l) => l.entidad)].filter(Boolean);
    const firma = ids.map((e) => { const s = S[e]; if (!s) return ''; const a = s.attributes;
      return `${s.state}|${a.source || ''}|${a.media_title || ''}|${a.temperature ?? ''}|${a.brightness || ''}`; }).join(';')
      + `#${Math.round(((S['sun.sun'] || {}).attributes || {}).elevation || 0)}`;
    if (firma === this._firma && Date.now() - (this._pintadoEn || 0) < 15e3) return;
    this._firma = firma;
    this._pintar();
  }

  connectedCallback() { if (this._hass && this._indice) this._pintar(); }

  _montar() {
    this._root = this.attachShadow({ mode: 'open' });
    this._root.innerHTML = `<style>
      :host { display: block; }
      ha-card { --tarjeta: rgba(255,255,255,.045); --borde: rgba(255,255,255,.06); --sombra: none; --txt: #f3f0ea; --suave: rgba(243,240,234,.58);
                --linea: rgba(255,255,255,.08); --sub: rgba(255,255,255,.05); --chip: rgba(255,255,255,.08); --acento: #ffb547; --verde: #7fd99a;
                --chip-on: rgba(255,181,71,.16); --chip-on-txt: #ffc56b;
                height: calc(100vh - var(--cabecera, 56px)); height: calc(100dvh - var(--cabecera, 56px)); overflow: hidden; position: relative;
                color: var(--txt); background: radial-gradient(1200px 800px at 20% 0%, #1a1d24, #0a0c10 70%); border: 0; border-radius: 0;
                font: 14px/1.35 var(--paper-font-body1_-_font-family, Roboto, "Segoe UI", system-ui, sans-serif); user-select: none; }
      ha-card.claro { --tarjeta: rgba(255,255,255,.66); --borde: rgba(255,255,255,.9); --sombra: 0 10px 30px rgba(120,92,55,.10), inset 0 1px 0 #fff;
                --txt: #2b2723; --suave: rgba(43,39,35,.55); --linea: rgba(43,39,35,.08); --sub: rgba(255,255,255,.7); --chip: rgba(43,39,35,.06);
                --acento: #e08a10; --verde: #2f9a5a; --chip-on: #fff3df; --chip-on-txt: #8a4f00;
                background: radial-gradient(1400px 900px at 10% 0%, #faf7f3, #ebe4da 70%); }
      .pag { transform-origin: 0 0; width: var(--ancho, 720px); padding: 18px 16px; box-sizing: border-box;
             display: grid; grid-template-columns: 1fr 1fr; gap: 0 12px; align-items: start; }
      .c0 { grid-column: 1 / 3; display: grid; grid-template-columns: 1fr 280px; gap: 14px; margin-bottom: 12px; }
      .c1, .c2 { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
      ha-card.horizontal .pag { grid-template-columns: .9fr 1fr 1fr; }
      ha-card.horizontal .c0 { grid-column: auto; grid-template-columns: 1fr; margin: 0; }
      .card { background: var(--tarjeta); border: 1px solid var(--borde); border-radius: 22px; padding: 14px 16px; box-shadow: var(--sombra); }
      h2 { font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: var(--suave); margin: 0 0 10px; font-weight: 600; }
      [data-acc] { cursor: pointer; }
      .cab small { color: var(--suave); font-size: 13px; }
      .cab h1 { margin: 2px 0 0; font-size: 30px; font-weight: 600; letter-spacing: -.01em; line-height: 1.15; }
      .clima { margin: 12px 0 14px; display: flex; align-items: baseline; gap: 10px; color: var(--suave); font-size: 13px; }
      .clima b { font-size: 30px; font-weight: 500; color: var(--txt); }
      .pills { display: flex; flex-wrap: wrap; gap: 8px; }
      .pill { background: var(--sub); border-radius: 999px; padding: 7px 12px; font-size: 13px; white-space: nowrap; box-shadow: var(--sombra); }
      .pill b { color: var(--acento); font-weight: 600; } .pill.ok b { color: var(--verde); }
      .dio { padding: 0; overflow: hidden; align-self: start; }
      .marco { position: relative; width: 100%; aspect-ratio: var(--ar-dio, 1.228); overflow: hidden; }
      .lienzo { position: absolute; }
      .lienzo img, .lienzo canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
      .lienzo canvas { mix-blend-mode: plus-lighter; } .lienzo img.noche { filter: brightness(1.45); }
      .et { position: absolute; transform: translate(-50%, -50%); background: rgba(255,251,246,.9); color: #2b2723; border-radius: 999px;
            padding: 3px 8px; font-size: 11px; white-space: nowrap; box-shadow: 0 3px 10px rgba(80,60,35,.2); }
      .et b { color: #e08a10; }
      .rej { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .ap { background: var(--sub); border-radius: 16px; padding: 10px; min-width: 0; }
      .ap .n { font-size: 12.5px; color: var(--suave); }
      .ap .e { font-size: 15px; font-weight: 600; margin: 2px 0 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .ap .e.on { color: var(--acento); } .ap .e.mal { color: #d23b2a; }
      .ap .d { font-size: 11px; color: var(--suave); }
      .ap.gris { opacity: .55; }
      .barra { height: 6px; border-radius: 3px; background: var(--chip); overflow: hidden; margin: 4px 0 5px; }
      .barra i { display: block; height: 100%; border-radius: 3px; background: linear-gradient(90deg, #ffc15a, #f29a1f); }
      .barra i.frio { background: #7fb7e6; } .barra i.calor { background: linear-gradient(90deg, #ffb18a, #ff7a59); }
      .en .gr b { font-size: 30px; font-weight: 500; }
      .en .gr span { display: block; color: var(--suave); font-size: 12.5px; }
      .horas { display: flex; gap: 3px; align-items: flex-end; height: 40px; margin: 10px 0 6px; }
      .horas .h { flex: 1; display: flex; flex-direction: column-reverse; height: 100%; }
      .horas .h i { display: block; } .horas .h i:last-child { border-radius: 3px 3px 0 0; }
      .horas .h i.f { background: repeating-linear-gradient(135deg, rgba(128,120,110,.45) 0 3px, rgba(128,120,110,.12) 3px 6px); }
      .horas .h i.m { background: linear-gradient(180deg, #f6b24a, #f29a1f); }
      .top3 div { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; padding: 4px 0; border-top: 1px solid var(--linea); }
      .top3 div span:last-child { color: var(--suave); white-space: nowrap; }
      .tv, .musica { display: flex; gap: 12px; align-items: center; }
      .tv .app, .musica .art { width: 60px; height: 60px; border-radius: 14px; flex: none; background: #1c1c1e center / cover no-repeat;
            display: grid; place-items: center; color: #fff; font-size: 24px; box-shadow: 0 6px 16px rgba(0,0,0,.22); overflow: hidden; }
      .musica .art { width: 52px; height: 52px; background-color: #a0482b; font-size: 20px; }
      .t { font-weight: 600; font-size: 16px; } .s { color: var(--suave); font-size: 12.5px; }
      .vivo { font-size: 11px; font-weight: 600; color: #d23b2a; margin-left: 6px; }
      .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
      .chip { border-radius: 999px; padding: 6px 11px; font-size: 12.5px; background: var(--chip); }
      .chip.on { background: var(--chip-on); box-shadow: inset 0 0 0 1.5px #f29a1f; color: var(--chip-on-txt); font-weight: 600; }
      .chips.apagado .chip { opacity: .45; }
      .sep { border-top: 1px solid var(--linea); margin: 12px 0; }
      .ctrl { display: flex; gap: 6px; justify-content: center; margin-top: 8px; }
      .ctrl span { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; background: var(--chip); font-size: 13px; }
      .ctrl span.p { background: linear-gradient(180deg, #ffc15a, #f29a1f); color: #2b1a05; box-shadow: 0 3px 10px rgba(242,154,31,.35); }
      .otros { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--linea); font-size: 12.5px; color: var(--suave); }
      .robot .top { display: flex; align-items: center; gap: 12px; margin-bottom: 4px; }
      .robot .ic { width: 58px; height: 58px; flex: none; }
      .robot .top b { display: block; font-size: 15px; }
      .robot .bat { display: inline-block; margin-top: 4px; background: var(--chip); border-radius: 999px; padding: 2px 8px; font-size: 11.5px; color: var(--suave); }
      .robot.espera .chips { opacity: .5; }
      .robot .opc { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
      .robot .opc div { background: var(--sub); border-radius: 14px; padding: 10px; box-shadow: var(--sombra); }
      .robot .opc div b { display: block; font-size: 13.5px; margin-top: 3px; } .robot .opc div span { font-size: 11.5px; color: var(--suave); }
      .robot .opc div.on { box-shadow: inset 0 0 0 2px #f29a1f; }
      .robot .modo { display: flex; gap: 4px; margin-top: 10px; background: var(--chip); border-radius: 12px; padding: 3px; }
      .robot .modo span { flex: 1; text-align: center; font-size: 12px; padding: 6px 0; border-radius: 9px; color: var(--suave); white-space: nowrap; }
      .robot .modo span.on { background: var(--sub); color: var(--txt); font-weight: 600; box-shadow: 0 1px 4px rgba(0,0,0,.08); }
      .robot .dato { display: flex; justify-content: space-between; font-size: 12px; color: var(--suave); }
      .botones span.d { background: #2b2723; color: #fff; font-weight: 600; } ha-card:not(.claro) .botones span.d { background: #f3f0ea; color: #1a1d24; }
      .botones span.no { opacity: .45; pointer-events: none; }
      .botones { display: flex; gap: 6px; margin-top: 10px; }
      .botones span { flex: 1; text-align: center; padding: 9px 0; border-radius: 12px; background: var(--chip); font-size: 13px; white-space: nowrap; }
      .botones span.p { background: linear-gradient(180deg, #ffc15a, #f29a1f); color: #2b1a05; font-weight: 600; }
      .lfila { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; font-size: 14px; padding: 5px 0; border-top: 1px solid var(--linea); }
      .lfila:first-of-type { border-top: 0; } .lfila em { font-style: normal; font-size: 12px; color: var(--suave); text-align: right; }
      .aviso { padding: 24px; color: var(--suave); }
    </style><ha-card><div class="aviso">Cargando el panel…</div></ha-card>`;
    this._card = this._root.querySelector('ha-card');
    this._card.addEventListener('click', (ev) => {
      const el = ev.composedPath().find((n) => n.dataset && n.dataset.acc);
      if (el) this._accion(el.dataset.acc, el.dataset);
    });
    new ResizeObserver(() => this._ajustar()).observe(this._card);
  }

  async _cargar() {
    try {
      const [ri, ra] = await Promise.all([fetch(`${this._path}indice.json?v=${VERSION}`, { cache: 'no-cache' }),
        fetch(`${this._path}aparatos.json?v=${VERSION}`, { cache: 'no-cache' })]);
      this._indice = await ri.json();
      const ja = ra.ok ? await ra.json() : {};
      this._listaAparatos = ja.aparatos || []; this._calibRobot = ja.robot || null;
    } catch (e) { this._card.innerHTML = `<div class="aviso">No encuentro ${esc(this._path)}indice.json</div>`; return; }
    const cab = this._config.header ?? 'var(--header-height, 56px)';
    this._card.style.setProperty('--cabecera', typeof cab === 'number' ? `${cab}px` : cab);
    const [W, H] = this._indice.resolucion, r = this._config.crop || [0.1125, 0.0333, 0.9875, 0.9833];  // la casa entera, sin bordes
    this._recorte = r;
    this._card.innerHTML = `<div class="pag">
      <div class="c0"><div class="cab"></div><div class="card dio"><div class="marco"><div class="lienzo"><img alt=""><canvas></canvas></div><div class="ets"></div></div></div></div>
      <div class="c1"><div class="card elec"></div><div class="card en"></div><div class="card luces"></div></div>
      <div class="c2"><div class="card ahora"></div><div class="card robot"></div></div></div>`;
    this._card.style.setProperty('--ar-dio', (((r[2] - r[0]) * W) / ((r[3] - r[1]) * H)).toFixed(4));
    const lz = this._card.querySelector('.lienzo');
    Object.assign(lz.style, { left: `${(-r[0] / (r[2] - r[0])) * 100}%`, top: `${(-r[1] / (r[3] - r[1])) * 100}%`,
      width: `${100 / (r[2] - r[0])}%`, height: `${100 / (r[3] - r[1])}%` });
    this._cv = lz.querySelector('canvas'); this._cv.width = 640; this._cv.height = Math.round((640 * H) / W);
    this._robotMapa = this._config.vacuum && this._calibRobot ? new RobotEnMapa(lz, this._calibRobot, { min: 7 }) : null;
    this._kioskoAplicado = undefined; this._firma = ''; this._html = {};
    if (this._hass) this.hass = this._hass;
  }

  _pintarEnergia() { this._pintar(); }  // lo llama _iniciarEnergia al cargar las estadísticas

  // Escala todo el panel para que quepa en la pantalla (diseñado a 720 px de ancho en vertical y 1200 en horizontal).
  _ajustar() {
    const pag = this._card && this._card.querySelector('.pag'); if (!pag) return;
    const w = this._card.clientWidth, h = this._card.clientHeight; if (!w || !h) return;
    const horiz = w > h * 1.15, bases = horiz ? [1200, 1120, 1040, 980] : [720, 680, 640, 600];
    this._card.classList.toggle('horizontal', horiz);
    let base = bases[0];
    for (const b of bases) {  // el ancho de diseño más estrecho que aún cabe en alto: si sobra sitio, todo más grande
      pag.style.setProperty('--ancho', `${b}px`);
      if (pag.scrollHeight * (w / b) <= h) base = b; else break;
    }
    pag.style.setProperty('--ancho', `${base}px`);
    let k = w / base;
    pag.style.transform = `scale(${k})`;
    const alto = pag.scrollHeight * k;
    if (alto > h) { k *= h / alto; pag.style.transform = `scale(${k})`; pag.style.marginLeft = `${(w - base * k) / 2}px`; } else pag.style.marginLeft = '0';
  }

  _poner(sel, html) {  // solo toca el DOM de una tarjeta si su contenido ha cambiado
    if (this._html[sel] === html) return;
    this._html[sel] = html;
    const el = this._card.querySelector(sel); if (el) el.innerHTML = html;
  }

  _estado(e) { return e && this._hass.states[e]; }
  _w(e) { const s = this._estado(e), v = s ? parseFloat(s.state) : NaN; return Number.isFinite(v) ? v : null; }

  _pintar() {
    if (!this._indice || !this._hass || !this._card.querySelector('.pag')) return;
    this._pintadoEn = Date.now();
    const sol = this._estado('sun.sun'), el = sol ? Number(sol.attributes.elevation) : 30;
    this._card.classList.toggle('claro', temaClaro(this._config, el));
    const M = this._energia && this._energia.cargadoEn ? this._energia : null;
    if (M) M.hass = this._hass;
    this._pintarCabecera(M);
    this._pintarDiorama();
    this._pintarElectro(M);
    this._pintarEnergiaHoy(M);
    this._pintarAhora();
    this._pintarRobot();
    this._pintarLuces();
    requestAnimationFrame(() => this._ajustar());
  }

  _nombreHab(k, h) { const n = (this._config.room_names || {})[k]; return n || (h ? h.nombre.replace(/^Dormitorio principal$/, 'Dormitorio') : k); }

  _lucesOn() { return this._indice.luces.filter((l) => l.entidad && (this._estado(l.entidad) || {}).state === 'on'); }

  _pintarCabecera(M) {
    const C = this._config, ahora = new Date(), h = ahora.getHours();
    const saludo = h < 6 ? 'Buenas noches' : h < 13 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches';
    const fecha = ahora.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    const t = this._estado(this._entidadTiempo()), a = t ? t.attributes : {};
    const dentro = this._w(C.inside);
    const clima = t ? `<div class="clima"><span style="font-size:26px">${ICONO_TIEMPO[t.state] || '🌡️'}</span><b>${a.temperature != null ? num(a.temperature) + '°' : ''}</b>
      <span>${dentro != null ? `dentro ${num(dentro)}°` : ''}${a.humidity != null ? ` · ${Math.round(a.humidity)} %` : ''}</span></div>` : '<div class="clima"></div>';
    const pills = [];
    pills.push(`<div class="pill">💡 <b>${this._lucesOn().length}</b> luces</div>`);
    if (M) {
      const r = M.resumen('hoy'), w = M.lista.reduce((s, x) => s + M.vatiosAhora(x), 0) + r.fondoW;
      pills.push(`<div class="pill" data-acc="energia">⚡ <b>${Math.round(w)} W</b> ahora</div>`,
        `<div class="pill" data-acc="energia">€ <b>${num(r.total, 2)}</b> hoy</div>`);
    }
    const pantallas = this._listaAparatos.filter((x) => x.tipo === 'pantalla');
    if (pantallas.some((x) => (x.potencia || []).reduce((s, e) => s + (this._w(e) || 0), 0) > (x.umbral ?? 5))) pills.push('<div class="pill ok">🖥️ <b>Trabajando</b></div>');
    const p = this._estado(C.person);
    if (p) pills.push(p.state === 'home' ? '<div class="pill ok">🏠 <b>En casa</b></div>' : '<div class="pill">🚶 <b>Fuera</b></div>');
    this._poner('.cab', `<small>${fecha.charAt(0).toUpperCase() + fecha.slice(1)}</small><h1>${saludo}${C.name ? `, ${esc(C.name)}` : ''}</h1>
      ${clima}<div class="pills">${pills.join('')}</div>`);
  }

  _pintarDiorama() {
    const fondo = this._imagenFondo(), sol = this._estado('sun.sun');
    const claro = temaClaro(this._config, sol ? Number(sol.attributes.elevation) : 30);
    let src = this._path + fondo;
    if (claro && fondo !== 'noche.jpg') {
      const ya = SueloCrema.ya(this._path, fondo);
      if (ya) src = ya; else SueloCrema.url(this._path, fondo).then(() => this._pintarDiorama());
    }
    const noche = fondo === 'noche.jpg';
    const luces = this._lucesOn().map((l) => { const a = this._estado(l.entidad).attributes;
      return { l, f: (0.2 + 0.8 * (a.brightness != null ? a.brightness / 255 : 1)) * (noche ? 1 : 0.6), filtro: Home3dCard._tono(a.color_temp_kelvin) }; });
    const k = src + '|' + luces.map((x) => `${x.l.entidad}:${x.f.toFixed(2)}`).join(',');
    if (k !== this._kDio) {
      this._kDio = k;
      const img = this._card.querySelector('.lienzo img'); if (img.getAttribute('src') !== src) img.src = src;
      img.classList.toggle('noche', noche);
      Promise.all(luces.map((x) => cargarImagen(this._path + x.l.archivo).catch(() => null))).then((imgs) => {
        if (this._kDio !== k) return;
        const c = this._cv.getContext('2d');
        c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.filter = 'none'; c.clearRect(0, 0, this._cv.width, this._cv.height);
        c.globalCompositeOperation = 'lighter';
        imgs.forEach((im, i) => { if (!im) return; c.globalAlpha = luces[i].f; c.filter = luces[i].filtro || 'none'; c.drawImage(im, 0, 0, this._cv.width, this._cv.height); });
        c.globalAlpha = 1; c.filter = 'none'; c.globalCompositeOperation = 'source-over';
      });
    }
    // etiquetas: temperatura de un sensor o vatios de los aparatos de una habitación
    const r = this._recorte;
    const ets = (this._config.labels || []).map((lb) => {
      const hab = lb.room && this._indice.habitaciones[lb.room];
      const [u, v] = lb.at || (hab ? hab.centro : [0.5, 0.5]);
      let txt = '';
      if (lb.power) {
        const ws = this._listaAparatos.filter((a) => a.habitacion === lb.room && a.tipo !== 'luces').flatMap((a) => a.potencia || []).map((e) => this._w(e)).filter((w) => w != null);
        if (!ws.length) return '';
        txt = `${lb.icon || '⚡'} <b>${Aparatos.vatios(ws.reduce((s, w) => s + w, 0))} W</b>`;
      } else {
        const s = this._estado(lb.entity), x = this._w(lb.entity); if (x == null) return '';
        const temp = s.attributes.device_class === 'temperature' || /°/.test(s.attributes.unit_of_measurement || '');
        txt = `${lb.icon || (temp ? '🌡️' : '')} <b>${temp ? num(x) + '°' : `${num(x, x < 10 ? 1 : 0)} ${esc(s.attributes.unit_of_measurement || '')}`}</b>`;
      }
      return `<div class="et" style="left:${((u - r[0]) / (r[2] - r[0])) * 100}%;top:${((v - r[1]) / (r[3] - r[1])) * 100}%">${txt}</div>`;
    }).join('');
    this._poner('.ets', ets);
  }

  _pintarElectro(M) {
    const hoy0 = new Date(); hoy0.setHours(0, 0, 0, 0);
    const tiles = (this._config.appliances || []).map((id) => {
      const a = this._listaAparatos.find((x) => x.id === id);
      const ic = TIPO_ICONO[a ? a.tipo : id] || '🔌';
      if (!a) return `<div class="ap gris"><div class="n">${ic} ${esc(id.charAt(0).toUpperCase() + id.slice(1))}</div><div class="e">Sin medidor</div>
        <div class="barra"></div><div class="d">falta su Shelly</div></div>`;
      const w = (a.potencia || []).reduce((s, e) => s + (this._w(e) || 0), 0), on = w > (a.umbral ?? 5);
      const kwh = M ? M.kwhAparato(a, +hoy0, Date.now()) : null;
      let estado = on ? 'En marcha' : 'En reposo', clase = on ? 'on' : '', barra = 0, color = '', det = `${Aparatos.vatios(w)} W`;
      if (a.ciclos) {
        const cs = M ? M.ciclos(a) : [], u = cs[cs.length - 1];
        if (u && u.enCurso) {
          const pas = cs.filter((x) => !x.enCurso).map((x) => x.fin - x.inicio).sort((x, y) => x - y);
          const tipico = pas.length ? pas[Math.floor(pas.length / 2)] : 120 * 60e3, hecho = Date.now() - u.inicio;
          const queda = tipico - hecho;
          estado = queda > 5 * 60e3 ? `Queda ~${duracion(queda)}` : 'Terminando'; clase = 'on'; barra = Math.min(1, hecho / tipico);
          det = `empezó ${hhmm(u.inicio)} · ${Energia.kwh(u.wh / 1000)}`;
        } else if (on) { estado = a.tipo === 'lavavajillas' || a.tipo === 'lavadora' ? 'Lavando' : 'En marcha'; }
        else if (u) det = `último ${hhmm(u.fin)}${+u.fin < +hoy0 ? (+u.fin >= +hoy0 - DIA ? ' (ayer)' : ' (' + new Date(u.fin).toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '') + ')') : ''} · ${duracion(u.fin - u.inicio)}`;
        else det = 'sin lavados en 7 días';
      } else if (a.motor) {
        const m = M ? M.motor(a) : null;
        if (a.tipo === 'nevera') {
          estado = m && m.horas >= 6 && m.parte < 0.03 ? '¡Revisar!' : 'Normal'; clase = estado === 'Normal' ? '' : 'mal'; color = 'frio';
        } else color = 'calor';
        barra = m ? (m.quemador ?? m.parte) : 0;
        det = [a.tipo === 'nevera' ? '' : `${Aparatos.vatios(w)} W`,
          !m ? '' : m.quemador != null ? `quemador ${Math.round(m.quemador * 100)} % · ${m.arranques}/día` : `${a.tipo === 'nevera' ? 'motor' : 'en marcha'} ${Math.round(m.parte * 100)} %`,
          kwh != null ? `hoy ${Energia.kwh(kwh)}` : ''].filter(Boolean).join(' · ') || '—';
        if (a.tipo !== 'nevera') estado = a.motor.quemador && w > a.motor.quemador ? 'Quemando' : on ? (a.motor.quemador ? 'Circulando' : 'En marcha') : 'En reposo';
      }
      return `<div class="ap" data-acc="info" data-e="${esc(a.info || (a.potencia || [])[0] || '')}"><div class="n">${ic} ${esc(a.nombre)}</div>
        <div class="e ${clase}">${estado}</div><div class="barra"><i class="${color}" style="width:${Math.round(barra * 100)}%"></i></div><div class="d">${det}</div></div>`;
    }).join('');
    this._poner('.elec', `<h2>Electrodomésticos</h2><div class="rej">${tiles}</div>`);
  }

  _pintarEnergiaHoy(M) {
    if (!M) { this._poner('.en', '<h2>Energía hoy</h2><div class="s">Cargando…</div>'); return; }
    const r = M.resumen('hoy'), bs = M.barras('hoy');
    const w = M.lista.reduce((s, x) => s + M.vatiosAhora(x), 0) + r.fondoW;
    const max = Math.max(0.05, ...bs.map((b) => Object.values(b.partes).reduce((s, x) => s + x, 0)));
    const barras = bs.map((b) => { const f = b.partes.fondo || 0, tot = Object.values(b.partes).reduce((s, x) => s + x, 0);
      return `<div class="h"><i class="f" style="height:${(f / max) * 100}%"></i><i class="m" style="height:${((tot - f) / max) * 100}%"></i></div>`; }).join('');
    const top = r.filas.filter((f) => f.kwh > 0).slice(0, 3).map((f) => `<div><span>${esc(f.nombre)}</span><span>${Energia.euros(f.eur, 2)}</span></div>`).join('');
    this._poner('.en', `<h2>Energía hoy</h2><div class="gr" data-acc="energia"><b>${Energia.euros(r.total, 2)}</b>
      <span>${Energia.kwh(r.kwh)} · ${Math.round(w)} W ahora · rayado = fondo sin medir</span></div>
      <div class="horas" data-acc="energia">${barras}</div><div class="top3">${top}</div>`);
  }

  _pintarAhora() {
    const C = this._config, tv = this._estado(C.tv), con = this._estado(C.console);
    const encendida = (s) => s && !['off', 'standby', 'unavailable', 'unknown'].includes(s.state);
    const tvAp = this._listaAparatos.find((a) => a.tipo === 'tele');
    const wTv = tvAp ? (tvAp.potencia || []).reduce((s, e) => s + (this._w(e) || 0), 0) : null;
    let bloqueTv = '';
    if (C.tv) {
      const on = encendida(tv), a = on ? tv.attributes : {}, fuente = a.source || '';
      const juego = encendida(con) && con.attributes.media_title && (!on || /playstation|ps5|hdmi/i.test(fuente));
      let pic, titulo, sub;
      if (juego) {
        pic = con.attributes.entity_picture; titulo = esc(con.attributes.media_title);
        sub = `PS5 · desde las ${hhmm(con.last_changed)}`;
      } else if (on) {
        pic = a.entity_picture; titulo = esc(fuente || 'Encendida');
        sub = `${/live tv|tdt/i.test(fuente) && a.media_title ? esc(a.media_title) + ' · ' : ''}desde las ${hhmm(tv.last_changed)}`;
      } else { titulo = 'Tele apagada'; sub = wTv != null ? `${Aparatos.vatios(wTv)} W en espera` : ''; }
      if ((on || juego) && wTv != null) sub += ` · ${Aparatos.vatios(wTv)} W`;
      const icono = pic ? `<div class="app" style="background-image:url('${esc(pic)}')"></div>` : `<div class="app">${on || juego ? esc((titulo || '?').charAt(0)) : '📺'}</div>`;
      const chips = (C.tv_apps || []).map((x) => { const n = typeof x === 'string' ? x : x.source, et = typeof x === 'string' ? x : (x.name || x.source);
        return `<span class="chip${on && fuente === n ? ' on' : ''}" ${on ? `data-acc="fuente" data-s="${esc(n)}"` : ''}>${esc({ 'Live TV': 'TDT', 'PlayStation 5': 'PS5' }[et] || et)}</span>`; }).join('');
      bloqueTv = `<div class="tv" data-acc="info" data-e="${esc(C.tv)}">${icono}<div><div class="t">${titulo}${on || juego ? '<span class="vivo">● en la tele</span>' : ''}</div><div class="s">${sub}</div></div></div>
        ${chips ? `<div class="chips${on ? '' : ' apagado'}">${chips}</div>` : ''}`;
    }
    // música: lo que suena (o lo último en pausa)
    const jug = (C.music || []).map((e) => { const s = this._estado(e); return s && { ...s, entity_id: e }; }).filter(Boolean);
    const m = jug.find((s) => s.state === 'playing') || jug.find((s) => s.state === 'paused' && s.attributes.media_title);
    let bloqueM;
    if (m) {
      const a = m.attributes, art = a.entity_picture;
      bloqueM = `<div class="musica"><div class="art"${art ? ` style="background-image:url('${esc(art)}')"` : ''}>${art ? '' : '♪'}</div>
        <div style="min-width:0"><div class="t">${esc(a.media_title || 'Sonando')}</div><div class="s">${esc([a.media_artist, a.friendly_name, m.state === 'paused' ? 'en pausa' : ''].filter(Boolean).join(' · '))}</div></div></div>
        <div class="ctrl"><span data-acc="mp" data-e="${m.entity_id}" data-s="media_previous_track">⏮</span>
        <span class="p" data-acc="mp" data-e="${m.entity_id}" data-s="media_play_pause">${m.state === 'playing' ? '⏸' : '▶'}</span>
        <span data-acc="mp" data-e="${m.entity_id}" data-s="media_next_track">⏭</span></div>`;
    } else bloqueM = '<div class="musica"><div class="art">♪</div><div><div class="t">Nada sonando</div><div class="s">Echo y Sonos libres</div></div></div>';
    const otros = [];
    if (con && !(encendida(con) && con.attributes.media_title)) otros.push(`🎮 PS5 ${encendida(con) ? 'encendida' : 'apagada'}`);
    for (const s of jug) if (s !== m) otros.push(`${/sonos|oficina/i.test(s.entity_id) ? '🔊' : '🔈'} ${esc((s.attributes.friendly_name || s.entity_id.split('.')[1].replace(/_/g, ' ')).replace(/ de jorge/i, ''))} ${s.state === 'playing' ? 'sonando' : 'libre'}`);
    this._poner('.ahora', `<h2>Ahora</h2>${bloqueTv}${bloqueTv ? '<div class="sep"></div>' : ''}${bloqueM}${otros.length ? `<div class="otros">${otros.map((o) => `<span>${o}</span>`).join('')}</div>` : ''}`);
  }

  // Entidad del mismo aparato que el robot (o su base) por su clave de traducción: current_room, clean_percent…
  _robotEnt(clave) {
    const C = this._config, E = this._hass && this._hass.entities; if (!C.vacuum || !E || !E[C.vacuum]) return null;
    this._robotCache = this._robotCache || {};
    if (!this._robotCache[clave]) {
      const dev = E[C.vacuum].device_id, disp = this._hass.devices || {};
      const mios = Object.values(E).filter((e) => e.device_id === dev || (disp[e.device_id] && disp[e.device_id].via_device_id === dev));
      const e = clave === 'battery' ? mios.find((x) => (this._hass.states[x.entity_id] || { attributes: {} }).attributes.device_class === 'battery')
        : mios.find((x) => x.translation_key === clave);
      this._robotCache[clave] = e ? e.entity_id : null;
    }
    return this._robotCache[clave];
  }

  _pintarRobot() {
    const C = this._config, v = this._estado(C.vacuum), card = this._card.querySelector('.robot');
    const habs = Object.entries(this._indice.habitaciones).filter(([k]) => !/bano|tendedero|distribuidor/.test(k));
    const nom = (k, h) => this._nombreHab(k, h);
    if (!v) {
      this._poner('.robot', `<h2>Robot</h2><div class="top">${ICONO_ROBOT}<div><b>Aún sin robot</b><span class="s">Cuando esté en Home Assistant, aquí eliges las habitaciones</span></div></div>
        <div class="chips">${habs.map(([k, h]) => `<span class="chip">${esc(nom(k, h))}</span>`).join('')}</div>`);
      card.classList.add('espera');
      return;
    }
    card.classList.remove('espera');
    const val = (k) => { const s = this._estado(this._robotEnt(k)); return s && !['unknown', 'unavailable'].includes(s.state) ? s.state : null; };
    const bat = val('battery') ?? v.attributes.battery_level;
    const batHtml = bat != null ? `<span class="bat">🔋 ${Math.round(bat)} %</span>` : '';
    const seg = C.vacuum_rooms || {}, nSeg = Object.keys(seg).length;
    const sala = (n) => { const e = n && Object.entries(this._indice.habitaciones).find(([, h]) => h.nombre === n); return e ? nom(...e) : n; };
    const top = (titulo, sub) => `<div class="top" data-acc="info" data-e="${esc(C.vacuum)}">${ICONO_ROBOT}<div><b>${titulo}</b><span class="s">${sub}</span>${batHtml}</div></div>`;
    // limpiando, en pausa o volviendo: dónde está y cuánto lleva
    if (ROBOT_ACTIVO.includes(v.state)) {
      this._robotElegir = false;
      const sala_ = sala(val('current_room')), pct = Number(val('clean_percent')) || 0, m2 = val('cleaning_area'), min = Number(val('cleaning_time'));
      const con = (n) => (Object.values(C.room_names || {}).includes(n) ? `el cuarto de ${n}` : `${/^cocina/i.test(n) ? 'la' : 'el'} ${n.charAt(0).toLowerCase()}${n.slice(1)}`);
      const tit = { cleaning: sala_ ? `Limpiando ${esc(con(sala_))}` : 'Limpiando',
        paused: 'En pausa', returning: 'Volviendo a la base', error: 'Con un error' }[v.state];
      const err = val('vacuum_error');
      const sub = v.state === 'error' ? esc(err && err !== 'none' ? err.replace(/_/g, ' ') : 'revísalo en la app') : sala_ && v.state !== 'cleaning' ? esc(sala_) : '';
      const queda = pct > 5 && pct < 100 && min > 0 ? `quedan ~${Math.max(1, Math.round((min * (100 - pct)) / pct))} min` : (min > 0 ? `${Math.round(min)} min` : '');
      this._poner('.robot', `<h2>Robot</h2>${top(tit, sub)}
        <div class="barra" style="margin-top:10px"><i style="width:${pct}%"></i></div>
        <div class="dato"><span>${pct} %${m2 ? ` · ${num(m2, 0)} m²` : ''}</span><span>${queda}</span></div>
        <div class="botones"><span data-acc="${v.state === 'paused' ? 'robot-seguir' : 'robot-pausa'}">${v.state === 'paused' ? 'Seguir' : 'Pausa'}</span><span data-acc="robot-base">A la base</span></div>`);
      return;
    }
    // eligiendo qué limpiar
    if (this._robotElegir) {
      const casa = this._robotOpc === 'casa', n = this._habsRobot.size;
      const chips = habs.filter(([k]) => !nSeg || seg[k] != null).map(([k, h]) =>
        `<span class="chip${this._habsRobot.has(k) ? ' on' : ''}" data-acc="robot-hab" data-h="${k}">${esc(nom(k, h))}</span>`).join('');
      const modoEnt = this._robotEnt('cleaning_mode'), modo = this._robotModo || val('cleaning_mode') || 'vac_and_mop';
      const opciones = (this._estado(modoEnt) || { attributes: {} }).attributes.options || [];
      const modos = modoEnt ? `<div class="modo">${MODOS_ROBOT.filter(([m]) => !opciones.length || opciones.includes(m)).map(([m, t]) =>
        `<span class="${m === modo ? 'on' : ''}" data-acc="robot-modo" data-m="${m}">${t}</span>`).join('')}</div>` : '';
      const ir = casa ? 'Limpiar toda la casa' : n ? `Limpiar ${n} ${n === 1 ? 'habitación' : 'habitaciones'}` : 'Elige habitaciones';
      this._poner('.robot', `<h2>Robot</h2>${top('¿Qué limpio?', 'elige una opción')}
        <div class="opc"><div class="${casa ? 'on' : ''}" data-acc="robot-opc" data-o="casa">🏠<b>Toda la casa</b><span>${nSeg ? `${nSeg} habitaciones` : 'todo el mapa'}</span></div>
          <div class="${casa ? '' : 'on'}" data-acc="robot-opc" data-o="habs">🚪<b>Habitaciones</b><span>tú eliges cuáles</span></div></div>
        ${casa ? '' : `<div class="chips">${chips}</div>`}${modos}
        <div class="botones"><span class="d${!casa && !n ? ' no' : ''}" data-acc="robot-ir">${ir}</span><span data-acc="robot-cancelar">Cancelar</span></div>`);
      return;
    }
    // en reposo: la última limpieza
    const fin = val('last_clean_end'), ini = val('last_clean_start'), min = Number(val('cleaning_time')), m2 = val('cleaning_area');
    const cuando = fin && Date.parse(fin) ? (() => { const d = new Date(fin), hoy = new Date(); hoy.setHours(0, 0, 0, 0);
      const dia = d >= hoy ? 'hoy' : d >= hoy - DIA ? 'ayer' : d.toLocaleDateString('es-ES', { weekday: 'long' }); return `${dia} a las ${hhmm(d)}`; })() : '';
    const ultima = [cuando, min > 0 ? `${Math.round(min)} min` : '', m2 ? `${num(m2, 0)} m²` : ''].filter(Boolean).join(' · ');
    const EST = { docked: v.attributes.status === 'charging' || val('status') === 'charging' ? 'En la base, cargando' : 'En la base', idle: 'Parado', returning: 'Volviendo' };
    this._poner('.robot', `<h2>Robot</h2>${top(EST[v.state] || esc(v.state), ultima ? `última limpieza: ${esc(ultima)}` : (ini ? '' : 'todavía no ha limpiado'))}
      <div class="botones" style="margin-top:12px"><span class="p" data-acc="robot-abrir">Limpiar…</span><span data-acc="robot-base">A la base</span></div>`);
  }

  _pintarLuces() {
    const on = this._lucesOn();
    const porHab = {};
    for (const l of on) (porHab[l.habitacion] || (porHab[l.habitacion] = [])).push(l);
    const filas = Object.entries(porHab).map(([h, ls]) => {
      const nombres = ls.map((l) => l.nombre);
      const txt = nombres.length > 2 ? `${nombres.slice(0, 2).join(', ')} y ${nombres.length - 2} más` : nombres.join(' y ');
      const hab = this._indice.habitaciones[h];
      return `<div class="lfila" data-acc="apagar" data-e="${ls.map((l) => l.entidad).join(',')}"><span>💡 ${esc(this._nombreHab(h, hab))}</span><em>${esc(txt)}</em></div>`;
    }).join('');
    this._poner('.luces', `<h2>Luces encendidas · ${on.length}</h2>${filas || '<div class="s">Todo apagado</div>'}
      ${on.length ? `<div class="botones"><span class="p" data-acc="apagar" data-e="${on.map((l) => l.entidad).join(',')}">Apagar ${on.length === 1 ? 'la luz' : 'todas'}</span></div>` : ''}`);
  }

  _accion(acc, d) {
    const C = this._config, h = this._hass;
    if (acc === 'energia' && C.energy) navegar(C.energy);
    else if (acc === 'info' && d.e) this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: d.e }, bubbles: true, composed: true }));
    else if (acc === 'apagar') h.callService('light', 'turn_off', { entity_id: d.e.split(',') });
    else if (acc === 'fuente') h.callService('media_player', 'select_source', { entity_id: C.tv, source: d.s });
    else if (acc === 'mp') h.callService('media_player', d.s, { entity_id: d.e });
    else if (acc === 'robot-hab') { if (this._habsRobot.has(d.h)) this._habsRobot.delete(d.h); else this._habsRobot.add(d.h); this._pintarRobot(); }
    else if (acc === 'robot-abrir') { this._robotElegir = true; this._robotOpc = this._robotOpc || 'habs'; this._robotModo = null; this._pintarRobot(); }
    else if (acc === 'robot-opc') { this._robotOpc = d.o; this._pintarRobot(); }
    else if (acc === 'robot-modo') { this._robotModo = d.m; this._pintarRobot(); }
    else if (acc === 'robot-cancelar') { this._robotElegir = false; this._habsRobot.clear(); this._pintarRobot(); }
    else if (acc === 'robot-base') h.callService('vacuum', 'return_to_base', { entity_id: C.vacuum });
    else if (acc === 'robot-pausa') h.callService('vacuum', 'pause', { entity_id: C.vacuum });
    else if (acc === 'robot-seguir') h.callService('vacuum', 'start', { entity_id: C.vacuum });
    else if (acc === 'robot-ir') this._limpiar();
  }

  async _limpiar() {
    const C = this._config, h = this._hass, seg = C.vacuum_rooms || {};
    const ids = this._robotOpc === 'casa' ? [] : [...this._habsRobot].map((k) => seg[k]).filter((x) => x != null);
    if (this._robotOpc !== 'casa' && !ids.length) return;
    const modoEnt = this._robotEnt('cleaning_mode'), actual = (this._estado(modoEnt) || {}).state;
    const modo = this._robotModo || (['vacuum', 'vac_and_mop', 'mop'].includes(actual) ? actual : 'vac_and_mop');  // el que se ve marcado
    this._robotElegir = false; this._habsRobot.clear(); this._pintarRobot();
    try {
      if (modoEnt && modo && modo !== (this._estado(modoEnt) || {}).state) await h.callService('select', 'select_option', { entity_id: modoEnt, option: modo });
    } catch (e) { /* sin cambiar el modo, limpia con el que tenga */ }
    if (ids.length) h.callService('vacuum', 'send_command', { entity_id: C.vacuum, command: 'app_segment_clean', params: [{ segments: ids, repeat: 1 }] });
    else h.callService('vacuum', 'start', { entity_id: C.vacuum });
  }
}
HomePanelCard.prototype._kioskoActivo = Home3dCard.prototype._kioskoActivo;
HomePanelCard.prototype._kiosko = Home3dCard.prototype._kiosko;
HomePanelCard.prototype._iniciarEnergia = Home3dCard.prototype._iniciarEnergia;
HomePanelCard.prototype._entidadTiempo = Home3dCard.prototype._entidadTiempo;
HomePanelCard.prototype._imagenFondo = HomeEnergyCard.prototype._imagenFondo;

customElements.define('home-3d-card', Home3dCard);
customElements.define('home-energy-card', HomeEnergyCard);
customElements.define('home-panel-card', HomePanelCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'home-panel-card', name: 'Panel de la casa', description: 'Resumen vertical: tiempo, electrodomésticos, energía, tele y música, robot y luces' });
window.customCards.push({ type: 'home-3d-card', name: 'Home 3D (diorama)', description: 'Diorama de la casa con el sol y las luces reales' });
window.customCards.push({ type: 'home-energy-card', name: 'Energía de la casa', description: 'Coste de cada aparato con la tarifa de la luz' });
console.info(`%c home-3d-card ${VERSION} `, 'background:#ffc46b;color:#222;border-radius:3px');
