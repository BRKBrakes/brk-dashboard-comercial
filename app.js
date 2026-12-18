const SUPABASE_URL = 'https://ytgziytuldsqhymqjyig.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl0Z3ppeXR1bGRzcWh5bXFqeWlnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIyMjA4ODAsImV4cCI6MjA5Nzc5Njg4MH0.z4KapPX5bGEXRmS-Ntky0XmYZz45s5j1DpBuPgE_PIU';

let TOKEN = sessionStorage.getItem('brk_token') || null;
let ROL = sessionStorage.getItem('brk_rol') || null;
// Año de consulta (selector global). Por defecto: año actual; no se persiste (al recargar vuelve al actual)
const ANIO_ACTUAL = new Date().getFullYear();
const ANIO_MIN = 2023;
let ANIO = ANIO_ACTUAL;
let ANIOS_DISPONIBLES = [ANIO_ACTUAL];
// Último mes visible del año seleccionado (12 si es un año cerrado)
const mesMaxAnio = () => ANIO < ANIO_ACTUAL ? 12 : new Date().getMonth() + 1;
let KAM_ASIGNADOS = JSON.parse(sessionStorage.getItem('brk_kam_asignados') || '[]');

// Solo se reintentan consultas de lectura (nunca cargas, guardados ni cambios)
const RPC_NO_REINTENTAR = /cargar|guardar|insert|crear|actualiz|elimin|borr|reset|login|logout|recategor|cambiar|upsert|set_/i;

async function rpc(fn, params = {}) {
  const llamar = () => fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
      'x-client-info': `brk-dashboard anio=${ANIO}`
    },
    body: JSON.stringify(params)
  });
  let res = await llamar();
  // Primera consulta en frío puede exceder el límite de tiempo (500): se reintenta una vez
  if (res.status >= 500 && !RPC_NO_REINTENTAR.test(fn)) {
    await new Promise(r => setTimeout(r, 400));
    res = await llamar();
  }
  const data = await res.json();
  if (data && data.ok === false && data.error === 'Sesión inválida') {
    sessionStorage.removeItem('brk_token');
    TOKEN = null;
    document.getElementById('app').classList.add('hidden');
    document.getElementById('login').classList.remove('hidden');
    const errEl = document.getElementById('loginErr');
    if (errEl) errEl.textContent = 'Tu sesión expiró. Vuelve a iniciar sesión.';
  }
  return data;
}

const money = n => '$' + Math.round(n||0).toLocaleString('es-CO');
const moneyShort = n => {
  n = n||0;
  if (Math.abs(n) >= 1e9) return '$' + (n/1e9).toFixed(2) + 'B';
  if (Math.abs(n) >= 1e6) return '$' + (n/1e6).toFixed(1) + 'M';
  if (Math.abs(n) >= 1e3) return '$' + (n/1e3).toFixed(0) + 'K';
  return '$' + Math.round(n);
};

let MIS_PERMISOS = null; // null = admin (todo permitido), objeto = mapa tab→bool

// ---- LOGIN ----
document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('email').value;
  const password = document.getElementById('password').value;
  const errEl = document.getElementById('loginErr');
  errEl.textContent = '';
  const r = await rpc('dash_login', { p_email: email, p_password: password });
  if (r.ok) {
    TOKEN = r.token;
    ROL = r.rol || 'admin';
    KAM_ASIGNADOS = r.kam_asignados || [];
    sessionStorage.setItem('brk_token', TOKEN);
    sessionStorage.setItem('brk_rol', ROL);
    sessionStorage.setItem('brk_kam_asignados', JSON.stringify(KAM_ASIGNADOS));
    // Cargar permisos desde BD antes de mostrar la app
    if (ROL !== 'admin') {
      const rPermisos = await rpc('dash_mis_permisos', { p_token: TOKEN });
      MIS_PERMISOS = (rPermisos.ok && !rPermisos.admin) ? (rPermisos.tabs || {}) : null;
    } else {
      MIS_PERMISOS = null;
    }
    showApp();
  } else {
    errEl.textContent = r.error || 'Error al iniciar sesión';
  }
});

document.getElementById('usuariosBtn').addEventListener('click', () => {
  document.querySelectorAll('#app > main > .tabs > .tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('main > div[id^="view-"]').forEach(v => v.classList.add('hidden'));
  document.getElementById('sub-oportunidades').classList.add('hidden');
  document.getElementById('oportunidades-filtro').classList.add('hidden');
  document.getElementById('view-usuarios').classList.remove('hidden');
  loadUsuarios();
});

document.getElementById('cargarVentasBtn').addEventListener('click', () => {
  document.querySelectorAll('#app > main > .tabs > .tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('main > div[id^="view-"]').forEach(v => v.classList.add('hidden'));
  document.getElementById('sub-oportunidades').classList.add('hidden');
  document.getElementById('oportunidades-filtro').classList.add('hidden');
  document.getElementById('view-cargar').classList.remove('hidden');
  loadTab('cargar');
});

document.getElementById('logoutBtn').addEventListener('click', () => {
  // Cierra la sesión también en el servidor (si falla, igual se limpia el navegador)
  if (TOKEN) { rpc('dash_logout', { p_token: TOKEN }).catch(() => {}); }
  sessionStorage.removeItem('brk_token');
  sessionStorage.removeItem('brk_rol');
  sessionStorage.removeItem('brk_kam_asignados');
  TOKEN = null; ROL = null; KAM_ASIGNADOS = [];
  document.getElementById('app').classList.add('hidden');
  document.getElementById('login').classList.remove('hidden');
});

// ---- TABS ----
document.querySelectorAll('#app > main > .tabs > .tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('#app > main > .tabs > .tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    document.querySelectorAll('main > div[id^="view-"]').forEach(v => v.classList.add('hidden'));
    const view = document.getElementById('view-' + tab.dataset.tab);
    view.classList.remove('hidden');
    document.getElementById('sub-oportunidades').classList.toggle('hidden', tab.dataset.tab !== 'oportunidades');
    document.getElementById('oportunidades-filtro').classList.toggle('hidden', tab.dataset.tab !== 'oportunidades' || ROL === 'colaborador');
    loadTab(tab.dataset.tab);
  });
});

document.querySelectorAll('#sub-oportunidades .tab').forEach(sub => {
  sub.addEventListener('click', () => {
    document.querySelectorAll('#sub-oportunidades .tab').forEach(t => t.classList.remove('active'));
    sub.classList.add('active');
    ['gapdiscos','gapliquidos','gapcilindros'].forEach(s => {
      document.getElementById('view-' + s).classList.toggle('hidden', s !== sub.dataset.subtab);
    });
    loadTab(sub.dataset.subtab);
  });
});

// ---- SELECTOR GLOBAL DE AÑO ----
function iniciarSelectorAnio() {
  const sel = document.getElementById('anioSel');
  if (!sel || sel.dataset.listo) return;
  sel.dataset.listo = '1';
  sel.innerHTML = '';
  for (let y = ANIO_ACTUAL; y >= ANIO_MIN; y--) sel.innerHTML += `<option value="${y}">${y}</option>`;
  sel.value = String(ANIO);
  sel.addEventListener('change', () => {
    ANIO = parseInt(sel.value, 10);
    document.getElementById('anioPill').classList.toggle('hidden', ANIO === ANIO_ACTUAL);
    // fuerza repoblar los selectores de mes (el último mes visible cambia en años cerrados)
    document.querySelectorAll('[data-poblado-hasta]').forEach(e => { delete e.dataset.pobladoHasta; });
    const tabAct = document.querySelector('#app > main > .tabs > .tab.active');
    if (!tabAct) return;
    let t = tabAct.dataset.tab;
    if (t === 'oportunidades') {
      const sub = document.querySelector('#sub-oportunidades .tab.active');
      if (sub) t = sub.dataset.subtab;
    }
    loadTab(t);
  });
}

async function showApp() {
  iniciarSelectorAnio();
  document.getElementById('login').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  if (!ROL) ROL = 'admin'; // sesiones antiguas antes de roles
  aplicarRestriccionesRol();
  loadTab('ejecutivo');
  setTimeout(ajustarStickyResponsive, 50);
}

const TABS_SIN_ACCESO_GERENCIA = ['okr','oportunidades','segmentacion','perdidos','planes'];
const TABS_LOGISTICA = ['ejecutivo','facilitadores'];

function aplicarRestriccionesRol() {
  const btnUsuarios = document.getElementById('usuariosBtn');
  const btnData = document.getElementById('cargarVentasBtn');
  if (btnUsuarios) btnUsuarios.classList.toggle('hidden', ROL !== 'admin');
  if (btnData) btnData.classList.toggle('hidden', ROL !== 'admin');

  document.querySelectorAll('#app > main > .tabs > .tab').forEach(tab => {
    let oculto = false;
    if (ROL === 'admin') {
      oculto = false; // admin ve todo siempre
    } else if (MIS_PERMISOS !== null) {
      // Usar permisos de BD
      oculto = !MIS_PERMISOS[tab.dataset.tab];
    } else {
      // Fallback hardcodeado si no hay permisos en BD
      if (ROL === 'gerencia') oculto = TABS_SIN_ACCESO_GERENCIA.includes(tab.dataset.tab);
      if (ROL === 'logistica') oculto = !TABS_LOGISTICA.includes(tab.dataset.tab);
      if (ROL === 'colaborador') oculto = tab.dataset.tab === 'ruta' || tab.dataset.tab === 'okr' || tab.dataset.tab === 'nps' || tab.dataset.tab === 'margen' || tab.dataset.tab === 'dso';
      if (ROL === 'gerencia' && tab.dataset.tab === 'okrkam') oculto = true;
      if (ROL === 'logistica' && tab.dataset.tab === 'okrkam') oculto = true;
    }
    tab.classList.toggle('hidden', oculto);
  });
}

function ocultarFiltroKamSiColaborador(idsSelectYBoton) {
  if (ROL !== 'colaborador') return;
  idsSelectYBoton.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });
}

const MESES = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];

async function loadTab(tab) {
  if (tab === 'okr') return loadOkr();
  if (tab === 'okrkam') return loadOkrKam();
  if (tab === 'kam') return loadKamVentas();
  if (tab === 'margen') return loadMargen();
  if (tab === 'dso') return loadDso();
  if (tab === 'ejecutivo') return loadEjecutivo();
  if (tab === 'oportunidades' || tab === 'gapdiscos') return loadGapDiscos();
  if (tab === 'gapliquidos') return loadGapLiquidos();
  if (tab === 'gapcilindros') return loadGapCilindros();
  if (tab === 'tipoa') return loadTipoA();
  if (tab === 'clientes') return loadClientes();
  if (tab === 'segmentacion') return loadSegmentacion();
  if (tab === 'ticket') return loadTicket();
  if (tab === 'portafolio') return loadPortafolio();
  if (tab === 'perdidos') return loadPerdidos();
  if (tab === 'planes') return loadPlanes();
  if (tab === 'remisiones') return loadRemisiones();
  if (tab === 'tablerocontrol') return loadTableroControl();
  if (tab === 'ruta') return loadRuta();
  if (tab === 'cartera') return loadCartera();
  if (tab === 'recaudo') return loadRecaudo();
  if (tab === 'nps') return loadNps();
  if (tab === 'facilitadores') return loadFacilitadores();
  if (tab === 'cargar') return loadCargarVentas();
}

function poblarSelectMeses() {
  const mesActual = mesMaxAnio(); // se actualiza solo cada mes
  const dSel = document.getElementById('mesDesde');
  const hSel = document.getElementById('mesHasta');
  if (dSel.dataset.pobladoHasta == mesActual) return; // ya poblado para el mes actual, no repetir
  dSel.innerHTML = '';
  hSel.innerHTML = '';
  MESES.slice(0, mesActual).forEach((m, i) => {
    dSel.innerHTML += `<option value="${i+1}" ${i===0?'selected':''}>${m}</option>`;
    hSel.innerHTML += `<option value="${i+1}" ${i+1===mesActual?'selected':''}>${m}</option>`;
  });
  dSel.dataset.pobladoHasta = mesActual;
  hSel.dataset.pobladoHasta = mesActual;
}

const ICONOS_TIPO = {
  kam_riesgo: { color: '#ff6b6b', label: 'KAM en riesgo' },
  gap_discos: { color: '#ff9f43', label: 'Oportunidad discos' },
  gap_liquidos: { color: '#ff9f43', label: 'Oportunidad líquidos' },
  riesgo_caida: { color: '#f1fe34', label: 'Cliente enfriándose' }
};

function itemAccion(i, nombre, tagLabel, tagColor, motivo, extra) {
  return `<div style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid #333630;">
    <div style="width:22px;height:22px;border-radius:50%;background:${tagColor};color:#111;font-weight:700;display:flex;align-items:center;justify-content:center;font-size:12px;flex-shrink:0;">${i+1}</div>
    <div style="flex:1;min-width:0;">
      <div style="font-size:13px;font-weight:700;">${titleCase(nombre)} <span style="font-size:10px;color:${tagColor};font-weight:400;text-transform:uppercase;margin-left:6px;">${tagLabel}</span></div>
      <div style="font-size:12px;color:var(--text-dim);margin-top:2px;">${motivo}${extra ? ' · ' + extra : ''}</div>
    </div>
  </div>`;
}

async function loadTopKam() {
  const el = document.getElementById('top-kam');
  el.innerHTML = '<div class="loading">Calculando...</div>';
  const r = await rpc('dash_top5_kam', { p_token: TOKEN });
  if (!r.ok || !r.data || !r.data.length) { el.innerHTML = ''; return; }

  // Una sola llamada trae todos los KAMs, luego se agrupa en frontend
  const detAll = await rpc('dash_recuperacion', { p_token: TOKEN, p_kam: null });
  const detalles = r.data.map(k => {
    if (!detAll.ok) return { ok: false };
    const nombreNorm = (k.nombre||'').toUpperCase().trim();
    return {
      ok: true,
      cayendo: (detAll.cayendo||[]).filter(c => (c.vendedor||'').toUpperCase().trim() === nombreNorm),
      sin_compra_60d: (detAll.sin_compra_60d||[]).filter(c => (c.vendedor||'').toUpperCase().trim() === nombreNorm)
    };
  });

  let html = '<div class="card" style="border:1px solid var(--neon);height:100%;"><h2 style="color:var(--neon);">Top 5 · KAM con más oportunidad por cumplimiento</h2>';
  r.data.forEach((k, i) => {
    let color = '#ff6b6b';
    if (k.pct >= 100) color = '#4ade80'; else if (k.pct >= 80) color = '#ff9f43';
    html += itemAccion(i, k.nombre, k.pct + '% cumpl.', color, `Facturado ${money(k.venta_real)} de ${money(k.presupuesto_periodo)}`);

    const det = detalles[i];
    let afectados = [];
    if (det.ok) {
      const cayendo = (det.cayendo || []).slice().sort((a,b) => b.caida_total - a.caida_total).slice(0,5);
      afectados = cayendo.length ? cayendo.map(c => c.sucursal_despacho || c.cliente)
        : (det.sin_compra_60d || []).slice(0,5).map(c => c.sucursal_despacho || c.cliente);
    }
    if (afectados.length) {
      html += `<div style="padding:6px 0 12px 34px;font-size:11px;color:var(--text-dim);">Clientes a trabajar: ${afectados.join(' / ')}</div>`;
    }
  });
  html += '</div>';
  el.innerHTML = html;
  habilitarOrdenTablas(el);
}

async function loadTopAliados() {
  const el = document.getElementById('top-aliados');
  el.innerHTML = '<div class="loading">Calculando...</div>';
  const r = await rpc('dash_top5_aliados', { p_token: TOKEN });
  if (!r.ok || !r.data || !r.data.length) { el.innerHTML = ''; return; }
  let html = '<div class="card" style="border:1px solid var(--neon);height:100%;"><h2 style="color:var(--neon);">Top 5 · Aliados con oportunidad</h2>';
  r.data.forEach((a, i) => {
    const tag = ICONOS_TIPO[a.tipo] || { color: '#9A979F', label: a.tipo };
    html += itemAccion(i, a.cliente + ' — ' + titleCase(a.sucursal_despacho), tag.label, tag.color, a.motivo, a.ciudad);
  });
  html += '</div>';
  el.innerHTML = html;
  habilitarOrdenTablas(el);
}

// ============================================================
// OKR KAM — admin y colaborador
// ============================================================
let OKRKAM_MES = [];
let OKRKAM_KAM = null; // null = todos (solo admin)

const OKR_META_CLIENTES_NUEVOS_DEFAULT = 125000000;

function okrkamGaugeSimple(val, max, label, invertido) {
  const pct = Math.max(0, Math.min(val / max, 1));
  const bueno = invertido ? val <= max : val >= max;
  const color = bueno ? '#4ade80' : (invertido ? (val <= max*1.3 ? '#ff9f43' : '#ff6b6b') : (val >= max*0.7 ? '#ff9f43' : '#ff6b6b'));
  return `<div style="text-align:center;min-width:150px;">
    <svg viewBox="0 0 120 70" width="150" height="90">
      <path d="M10,65 A50,50 0 0,1 110,65" fill="none" stroke="#333" stroke-width="10" stroke-linecap="round"/>
      <path d="M10,65 A50,50 0 0,1 110,65" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${pct*157} 157"/>
      <text x="60" y="55" text-anchor="middle" fill="${color}" font-size="15" font-weight="bold" font-family="monospace">${label.valor}</text>
      <text x="60" y="68" text-anchor="middle" fill="#888" font-size="7" font-family="monospace">${label.titulo}</text>
    </svg>
  </div>`;
}

function colorCumplimientoBarra(pct) {
  if (pct === null || pct === undefined) return 'var(--text-dim)';
  if (pct > 100) return 'var(--neon)';
  if (pct >= 80) return '#ff9f43';
  return '#ff6b6b';
}

function renderGraficaKamVentasMes(kam, datosMeses) {
  if (!datosMeses.length) return '<div style="padding:20px;color:var(--text-dim);font-size:12px;">Sin datos.</div>';

  const anchoBarra = 46;
  const gapBarra = 26;
  const altoMax = 190;
  const margenIzq = 10;
  const margenDer = 10;
  const margenSup = 26;
  const altoTotal = altoMax + margenSup + 44;
  const anchoTotal = margenIzq + datosMeses.length * (anchoBarra + gapBarra) - gapBarra + margenDer;
  const colorLinea = '#1e3a8a';

  const maxFacturado = Math.max(...datosMeses.map(d => d.facturado || 0), 1);
  const maxPct = Math.max(...datosMeses.map(d => d.pct || 0), 100) * 1.15;

  let barras = '';
  let puntosLinea = [];
  datosMeses.forEach((d, i) => {
    const x = margenIzq + i * (anchoBarra + gapBarra);
    const alto = Math.round(((d.facturado || 0) / maxFacturado) * altoMax);
    const y = margenSup + altoMax - alto;
    const color = colorCumplimientoBarra(d.pct);
    const yLinea = margenSup + altoMax - Math.round(((d.pct || 0) / maxPct) * altoMax);
    puntosLinea.push({ x: x + anchoBarra / 2, y: yLinea });
    barras += `
      <g>
        <rect x="${x}" y="${y}" width="${anchoBarra}" height="${alto}" fill="${color}" rx="3"></rect>
        <text x="${x + anchoBarra / 2}" y="${y - 7}" text-anchor="middle" font-size="13" fill="var(--text)" font-family="Geist Mono, monospace">${moneyShort(d.facturado)}</text>
        <text x="${x + anchoBarra / 2}" y="${margenSup + altoMax + 20}" text-anchor="middle" font-size="14" fill="var(--text)" font-weight="700" font-family="Geist Mono, monospace">${MESES[d.mes - 1]}</text>
      </g>`;
  });

  const puntosPath = puntosLinea.map(p => `${p.x},${p.y}`).join(' ');
  let etiquetasLinea = '';
  datosMeses.forEach((d, i) => {
    const p = puntosLinea[i];
    etiquetasLinea += `<text x="${p.x}" y="${p.y - 10}" text-anchor="middle" font-size="12" fill="${colorLinea}" font-weight="700" font-family="Geist Mono, monospace">${d.pct}%</text>`;
  });

  return `<div style="width:100%;overflow-x:auto;">
    <svg width="100%" height="${altoTotal}" viewBox="0 0 ${anchoTotal} ${altoTotal}" preserveAspectRatio="xMidYMid meet" style="min-width:${Math.min(anchoTotal, 420)}px;">
      <line x1="${margenIzq}" y1="${margenSup + altoMax}" x2="${anchoTotal - margenDer}" y2="${margenSup + altoMax}" stroke="var(--text-dim)" stroke-width="1"></line>
      ${barras}
      <polyline points="${puntosPath}" fill="none" stroke="${colorLinea}" stroke-width="2.5"></polyline>
      ${puntosLinea.map(p => `<circle cx="${p.x}" cy="${p.y}" r="4" fill="${colorLinea}"></circle>`).join('')}
      ${etiquetasLinea}
    </svg>
  </div>`;
}

let KAM_VENTAS_MES_DESDE = null;
let KAM_VENTAS_MES_HASTA = null;
const ORDEN_KAM_TAB = [
  'PEREZ RAMIREZ JHONATAN ALEXANDER',
  'FRANCO ARBOLEDA MARIA ISABEL',
  'PEREZ SUATERNA DAYAN ESTEFANY',
  'BEDOYA VELASQUEZ JORGE ESTEBAN',
  'LONDOÑO MEJIA JOSE GLEISON',
  'GOMEZ RODRIGUEZ CARLOS ANDRES'
];

function poblarSelectMesesKam() {
  const mesActual = mesMaxAnio();
  const dSel = document.getElementById('kamMesDesde');
  const hSel = document.getElementById('kamMesHasta');
  if (!dSel || !hSel) return;
  if (dSel.dataset.pobladoHasta == mesActual) return;
  dSel.innerHTML = '';
  hSel.innerHTML = '';
  MESES.slice(0, mesActual).forEach((m, i) => {
    dSel.innerHTML += `<option value="${i+1}" ${i===0?'selected':''}>${m}</option>`;
    hSel.innerHTML += `<option value="${i+1}" ${i===mesActual-1?'selected':''}>${m}</option>`;
  });
  dSel.dataset.pobladoHasta = mesActual;
  hSel.dataset.pobladoHasta = mesActual;
}

async function loadKamVentas() {
  const el = document.getElementById('view-kam');
  el.innerHTML = '<div class="loading">Cargando ventas por KAM...</div>';

  const mesActual = mesMaxAnio();
  const mesDesde = KAM_VENTAS_MES_DESDE || 1;
  const mesHasta = KAM_VENTAS_MES_HASTA || mesActual;

  const r = await rpc('dash_kam_ventas_mensual', { p_token: TOKEN, p_mes_desde: mesDesde, p_mes_hasta: mesHasta, p_anio: ANIO });
  if (!r.ok) { el.innerHTML = `<div class="loading">${r.error || 'Error al cargar'}</div>`; return; }

  const datos = r.ventas_por_mes || [];
  const resumenes = r.resumen_kam || [];
  const kamsPresentes = new Set(datos.map(d => d.kam));
  const kamsOrdenados = ORDEN_KAM_TAB.filter(k => kamsPresentes.has(k))
    .concat([...kamsPresentes].filter(k => !ORDEN_KAM_TAB.includes(k)).sort());

  let html = `<div class="card" style="padding:12px 20px;margin-bottom:16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
    <span style="font-size:12px;color:var(--text-dim);">Periodo:</span>
    <select id="kamMesDesde" class="estado"></select>
    <span style="color:var(--text-dim);font-size:12px;">a</span>
    <select id="kamMesHasta" class="estado"></select>
    <button id="kamBtnFiltrar" style="width:auto;padding:6px 14px;font-size:12px;">Aplicar</button>
  </div>`;

  kamsOrdenados.forEach(kam => {
    const datosMeses = datos.filter(d => d.kam === kam)
      .map(d => ({ mes: d.mes, facturado: d.facturado, presupuesto: d.presupuesto,
        pct: d.presupuesto ? Math.round((d.facturado / d.presupuesto) * 1000) / 10 : 0 }))
      .sort((a, b) => a.mes - b.mes);

    const res = resumenes.find(x => x.kam === kam) || {};
    const pctPresup = res.presupuesto_total ? Math.round((res.venta_total / res.presupuesto_total) * 1000) / 10 : 0;
    const pctCrecimiento = res.venta_2025 ? Math.round(((res.venta_total - res.venta_2025) / res.venta_2025) * 1000) / 10 : null;
    const pctVencida = res.cartera_total ? Math.round((res.cartera_vencida / res.cartera_total) * 1000) / 10 : 0;
    const colorPresup = colorCumplimientoBarra(pctPresup);
    const colorCrec = pctCrecimiento === null ? 'var(--text-dim)' : (pctCrecimiento >= 0 ? 'var(--neon)' : '#ff6b6b');
    const colorKpiCart = colorKpiCartera(res.kpi_cartera);

    html += `<div class="card"><h2>${esc(titleCase(kam))} — Ventas mensuales vs. % Cumplimiento</h2>
      <div style="display:flex;gap:20px;flex-wrap:wrap;align-items:flex-start;">
        <div style="flex:3 1 500px;min-width:320px;">
          ${renderGraficaKamVentasMes(kam, datosMeses)}
          <div style="display:flex;gap:14px;justify-content:center;font-size:10px;color:var(--text-dim);margin-top:6px;flex-wrap:wrap;">
            <span><span style="display:inline-block;width:9px;height:9px;background:var(--neon);border-radius:2px;"></span> &gt;100%</span>
            <span><span style="display:inline-block;width:9px;height:9px;background:#ff9f43;border-radius:2px;"></span> 80%-99.9%</span>
            <span><span style="display:inline-block;width:9px;height:9px;background:#ff6b6b;border-radius:2px;"></span> &lt;80%</span>
            <span><span style="display:inline-block;width:9px;height:2px;background:#1e3a8a;"></span> % Cumplimiento</span>
          </div>
        </div>
        <div style="flex:1 1 240px;min-width:220px;display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <div class="kpi" style="padding:10px;"><div class="label" style="font-size:9px;">Venta Total</div><div class="value" style="font-size:15px;">${money(res.venta_total)}</div></div>
          <div class="kpi" style="padding:10px;"><div class="label" style="font-size:9px;">% Cumpl. Presupuesto</div><div class="value" style="font-size:15px;color:${colorPresup};">${pctPresup}%</div></div>
          <div class="kpi" style="padding:10px;"><div class="label" style="font-size:9px;">% Crecim. vs ${ANIO-1}</div><div class="value" style="font-size:15px;color:${colorCrec};">${pctCrecimiento === null ? 'N/A' : pctCrecimiento + '%'}</div></div>
          <div class="kpi" style="padding:10px;"><div class="label" style="font-size:9px;">Cartera Total</div><div class="value" style="font-size:15px;">${money(res.cartera_total)}</div></div>
          <div class="kpi" style="padding:10px;"><div class="label" style="font-size:9px;">Cartera Vencida</div><div class="value" style="font-size:15px;">${money(res.cartera_vencida)} <span style="font-size:10px;color:var(--text-dim);">(${pctVencida}%)</span></div></div>
          <div class="kpi" style="padding:10px;"><div class="label" style="font-size:9px;">KPI Cartera</div><div class="value" style="font-size:15px;color:${colorKpiCart};">${res.kpi_cartera}%</div></div>
        </div>
      </div>
    </div>`;
  });

  if (!kamsOrdenados.length) html += '<div class="card"><h2>Sin datos para el periodo seleccionado</h2></div>';

  el.innerHTML = html;
  poblarSelectMesesKam();
  document.getElementById('kamMesDesde').value = mesDesde;
  document.getElementById('kamMesHasta').value = mesHasta;

  document.getElementById('kamBtnFiltrar').addEventListener('click', () => {
    KAM_VENTAS_MES_DESDE = parseInt(document.getElementById('kamMesDesde').value);
    KAM_VENTAS_MES_HASTA = parseInt(document.getElementById('kamMesHasta').value);
    loadKamVentas();
  });
}

let MARGEN_MES_DESDE = null;
let MARGEN_MES_HASTA = null;

function poblarSelectMesesGenerico(idDesde, idHasta) {
  const mesActual = mesMaxAnio();
  const dSel = document.getElementById(idDesde);
  const hSel = document.getElementById(idHasta);
  if (!dSel || !hSel) return;
  if (dSel.dataset.pobladoHasta == mesActual) return;
  dSel.innerHTML = ''; hSel.innerHTML = '';
  MESES.slice(0, mesActual).forEach((m, i) => {
    dSel.innerHTML += `<option value="${i+1}" ${i===0?'selected':''}>${m}</option>`;
    hSel.innerHTML += `<option value="${i+1}" ${i===mesActual-1?'selected':''}>${m}</option>`;
  });
  dSel.dataset.pobladoHasta = mesActual; hSel.dataset.pobladoHasta = mesActual;
}

function colorMargenPct(pct) {
  if (pct === null || pct === undefined) return 'var(--text-dim)';
  if (pct >= 55) return '#4ade80';
  if (pct >= 40) return '#ff9f43';
  return '#ff6b6b';
}

let MARGEN_KAM_SEL = [];
let MARGEN_CLIENTE_SEL = [];
let MARGEN_SUCURSAL_SEL = [];

async function loadMargen() {
  const el = document.getElementById('view-margen');
  el.innerHTML = '<div class="loading">Cargando margen...</div>';
  const mesActual = mesMaxAnio();
  const mesDesde = MARGEN_MES_DESDE || 1;
  const mesHasta = MARGEN_MES_HASTA || mesActual;

  const r = await rpc('dash_margen', {
    p_token: TOKEN, p_mes_desde: mesDesde, p_mes_hasta: mesHasta, p_anio: ANIO,
    p_kam: MARGEN_KAM_SEL.length ? MARGEN_KAM_SEL : null,
    p_cliente: MARGEN_CLIENTE_SEL.length ? MARGEN_CLIENTE_SEL : null,
    p_sucursal: MARGEN_SUCURSAL_SEL.length ? MARGEN_SUCURSAL_SEL : null
  });
  if (!r.ok) { el.innerHTML = `<div class="loading">${r.error || 'Error al cargar'}</div>`; return; }

  const g = r.general || {};
  const porKam = r.por_kam || [];
  const porFamilia = r.por_familia || [];
  const menoresMargen = r.top_clientes_menor_margen || [];
  const f = r.filtros || {};

  const opcionesKam = (f.kams||[]).map(k => ({ value: k, label: titleCase(k) }));
  const opcionesCliente = (f.clientes||[]).map(c => ({ value: c, label: c }));
  const opcionesSucursal = (f.sucursales||[]).map(s => ({ value: s, label: s }));

  let html = `<div class="card" style="padding:12px 20px;margin-bottom:16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
    <span style="font-size:12px;color:var(--text-dim);">Periodo:</span>
    <select id="margenMesDesde" class="estado"></select>
    <span style="color:var(--text-dim);font-size:12px;">a</span>
    <select id="margenMesHasta" class="estado"></select>
    <button id="margenBtnFiltrar" style="width:auto;padding:6px 14px;font-size:12px;">Aplicar</button>
  </div>`;

  html += `<div class="card card-filtros" style="padding:12px 20px;margin-bottom:16px;display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
    ${renderMultiSelect('margenKam', opcionesKam, MARGEN_KAM_SEL, 'Todos los KAM')}
    ${renderMultiSelect('margenCliente', opcionesCliente, MARGEN_CLIENTE_SEL, 'Todas las razones sociales')}
    ${renderMultiSelect('margenSucursal', opcionesSucursal, MARGEN_SUCURSAL_SEL, 'Todas las sucursales')}
  </div>`;

  html += renderBarraFiltros([
    { id: 'kam', label: 'KAM', valor: MARGEN_KAM_SEL, etiquetaDe: v => titleCase(v) },
    { id: 'cliente', label: 'Razón Social', valor: MARGEN_CLIENTE_SEL },
    { id: 'sucursal', label: 'Sucursal', valor: MARGEN_SUCURSAL_SEL }
  ]);

  html += `<div class="kpis">
    <div class="kpi"><div class="label">Venta Total</div><div class="value">${money(g.venta_total)}</div></div>
    <div class="kpi"><div class="label">Costo Total</div><div class="value">${money(g.costo_total)}</div></div>
    <div class="kpi"><div class="label">Utilidad</div><div class="value" style="color:${colorMargenPct(g.margen_pct)};">${money(g.margen_total)}</div></div>
    <div class="kpi"><div class="label">% Margen</div><div class="value" style="color:${colorMargenPct(g.margen_pct)};">${g.margen_pct}%</div></div>
  </div>`;

  html += `<div class="card"><h2>Margen por KAM</h2><table><tr><th>KAM</th><th class="num">Venta</th><th class="num">Costo</th><th class="num">Utilidad $</th><th class="num">Margen %</th></tr>
    ${porKam.map(k => `<tr><td>${esc(titleCase(k.kam))}</td><td class="num money">${money(k.venta_total)}</td><td class="num money">${money(k.costo_total)}</td><td class="num money" data-val="${k.margen_total}">${money(k.margen_total)}</td><td class="num" data-val="${k.margen_pct}" style="color:${colorMargenPct(k.margen_pct)};font-weight:700;">${k.margen_pct}%</td></tr>`).join('')}
  </table></div>`;

  html += `<div class="card"><h2>Margen por Familia (top 15 por venta)</h2><table><tr><th>Familia</th><th class="num">Venta</th><th class="num">Utilidad $</th><th class="num">Margen %</th></tr>
    ${porFamilia.map(fam => `<tr><td>${esc(fam.familia)}</td><td class="num money">${money(fam.venta_total)}</td><td class="num money" data-val="${fam.margen_total}">${money(fam.margen_total)}</td><td class="num" data-val="${fam.margen_pct}" style="color:${colorMargenPct(fam.margen_pct)};font-weight:700;">${fam.margen_pct}%</td></tr>`).join('')}
  </table></div>`;

  html += `<div class="card"><h2>Clientes con menor % de margen (venta &gt; $500K, alerta de descuento agresivo)</h2><table><tr><th>KAM</th><th>Cliente</th><th class="num">Venta</th><th class="num">Margen %</th></tr>
    ${menoresMargen.map(c => `<tr><td>${esc(titleCase(c.kam))}</td><td>${esc(c.cliente)}</td><td class="num money">${money(c.venta_total)}</td><td class="num" data-val="${c.margen_pct}" style="color:${colorMargenPct(c.margen_pct)};font-weight:700;">${c.margen_pct}%</td></tr>`).join('')}
  </table></div>`;

  el.innerHTML = html;
  habilitarOrdenTablas(el);
  poblarSelectMesesGenerico('margenMesDesde', 'margenMesHasta');
  document.getElementById('margenMesDesde').value = mesDesde;
  document.getElementById('margenMesHasta').value = mesHasta;
  document.getElementById('margenBtnFiltrar').addEventListener('click', () => {
    MARGEN_MES_DESDE = parseInt(document.getElementById('margenMesDesde').value);
    MARGEN_MES_HASTA = parseInt(document.getElementById('margenMesHasta').value);
    loadMargen();
  });

  activarMultiSelect('margenKam', (vals) => { MARGEN_KAM_SEL = vals; loadMargen(); });
  activarMultiSelect('margenCliente', (vals) => { MARGEN_CLIENTE_SEL = vals; loadMargen(); });
  activarMultiSelect('margenSucursal', (vals) => { MARGEN_SUCURSAL_SEL = vals; loadMargen(); });
  activarBarraFiltros(el, {
    kam: (v) => { MARGEN_KAM_SEL = MARGEN_KAM_SEL.filter(x=>x!==v); loadMargen(); },
    cliente: (v) => { MARGEN_CLIENTE_SEL = MARGEN_CLIENTE_SEL.filter(x=>x!==v); loadMargen(); },
    sucursal: (v) => { MARGEN_SUCURSAL_SEL = MARGEN_SUCURSAL_SEL.filter(x=>x!==v); loadMargen(); }
  }, () => { MARGEN_KAM_SEL = []; MARGEN_CLIENTE_SEL = []; MARGEN_SUCURSAL_SEL = []; loadMargen(); });
}

let DSO_MES_DESDE = null;
let DSO_MES_HASTA = null;

function colorDsoValor(dso) {
  if (dso === null || dso === undefined) return 'var(--text-dim)';
  if (dso <= 45) return '#4ade80';
  if (dso <= 60) return '#ff9f43';
  return '#ff6b6b';
}

async function loadDso() {
  const el = document.getElementById('view-dso');
  el.innerHTML = '<div class="loading">Cargando DSO...</div>';
  const mesActual = mesMaxAnio();
  const mesDesde = DSO_MES_DESDE || mesActual;
  const mesHasta = DSO_MES_HASTA || mesActual;

  const r = await rpc('dash_dso', { p_token: TOKEN, p_mes_desde: mesDesde, p_mes_hasta: mesHasta, p_anio: ANIO });
  if (!r.ok) { el.innerHTML = `<div class="loading">${r.error || 'Error al cargar'}</div>`; return; }

  const g = r.general || {};
  const porKam = r.por_kam || [];

  let html = `<div class="card" style="padding:12px 20px;margin-bottom:16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
    <span style="font-size:12px;color:var(--text-dim);">Periodo (para calcular venta diaria promedio):</span>
    <select id="dsoMesDesde" class="estado"></select>
    <span style="color:var(--text-dim);font-size:12px;">a</span>
    <select id="dsoMesHasta" class="estado"></select>
    <button id="dsoBtnFiltrar" style="width:auto;padding:6px 14px;font-size:12px;">Aplicar</button>
  </div>`;

  html += `<div class="kpis">
    <div class="kpi"><div class="label">Cartera Total (hoy)</div><div class="value">${money(g.cartera_total)}</div></div>
    <div class="kpi"><div class="label">Venta del Periodo</div><div class="value">${money(g.venta_periodo)}</div></div>
    <div class="kpi"><div class="label">DSO (días)</div><div class="value" style="color:${colorDsoValor(g.dso)};">${g.dso ?? '—'}</div></div>
  </div>`;

  html += `<div class="card"><p style="font-size:11px;color:var(--text-dim);text-align:center;">DSO = (Cartera Total ÷ Venta del periodo) × días del periodo. Verde ≤45 días, naranja 46-60, rojo &gt;60.</p></div>`;

  html += `<div class="card"><h2>DSO por KAM</h2><table><tr><th>KAM</th><th class="num">Cartera</th><th class="num">Venta Periodo</th><th class="num">DSO (días)</th></tr>
    ${porKam.map(k => `<tr><td>${esc(titleCase(k.kam))}</td><td class="num money">${money(k.cartera_total)}</td><td class="num money">${money(k.venta_periodo)}</td><td class="num" data-val="${k.dso??0}" style="color:${colorDsoValor(k.dso)};font-weight:700;">${k.dso ?? '—'}</td></tr>`).join('')}
  </table></div>`;

  el.innerHTML = html;
  habilitarOrdenTablas(el);
  poblarSelectMesesGenerico('dsoMesDesde', 'dsoMesHasta');
  document.getElementById('dsoMesDesde').value = mesDesde;
  document.getElementById('dsoMesHasta').value = mesHasta;
  document.getElementById('dsoBtnFiltrar').addEventListener('click', () => {
    DSO_MES_DESDE = parseInt(document.getElementById('dsoMesDesde').value);
    DSO_MES_HASTA = parseInt(document.getElementById('dsoMesHasta').value);
    loadDso();
  });
}

async function loadOkrKam() {
  const el = document.getElementById('view-okrkam');
  el.innerHTML = '<div class="loading">Cargando OKR KAM...</div>';
  const mesActual = mesMaxAnio();
  const opcionesMeses = MESES.slice(0, mesActual).map((m, i) => ({ value: String(i + 1), label: m }));
  // Colaborador con un solo KAM asignado: fijar vista individual directamente (misma visual que Admin ve al entrar a un KAM específico).
  // Colaborador con varios KAM asignados (ej. auxiliares): se queda en la vista resumen, pero acotada a los suyos (ver kams_disponibles más abajo).
  if (ROL === 'colaborador' && KAM_ASIGNADOS.length === 1) {
    OKRKAM_KAM = KAM_ASIGNADOS[0];
  }
  await renderOkrKam(el, opcionesMeses, mesActual);
}

async function renderOkrKam(el, opcionesMeses, mesActual) {
  const mesFiltro = OKRKAM_MES.length ? OKRKAM_MES.map(m => parseInt(m)).sort((a,b)=>a-b) : null;
  const mesesAct = mesFiltro || Array.from({ length: mesActual }, (_, i) => i + 1);
  const mesDesde = mesesAct[0];
  const mesHasta = mesesAct[mesesAct.length - 1];
  const label = mesesAct.map(m => MESES[m-1]).join(', ');

  const r = await rpc('dash_okr_kam', { p_token: TOKEN, p_mes_desde: mesDesde, p_mes_hasta: mesHasta, p_anio: ANIO, p_kam: OKRKAM_KAM });
  if (!r.ok) { el.innerHTML = `<div class="loading">${r.error || 'Sin acceso.'}</div>`; return; }

  const presupuesto = r.presupuesto || [];
  const tipoA = r.tipo_a || [];
  const clientesNuevos = r.clientes_nuevos || [];
  const metasCN = r.metas_clientes_nuevos || [];
  const cierres = r.cierres_mensuales || [];
  const carteraActual = r.cartera_actual || [];
  const kamsDisponibles = r.kams_disponibles || [];
  const esColaborador = ROL === 'colaborador';

  let html = `<div class="card card-filtros" style="padding:12px 20px;margin-bottom:16px;display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
    <span style="font-size:12px;color:var(--text-dim);">Periodo:</span>
    ${renderMultiSelect('okrkamMes', opcionesMeses, OKRKAM_MES, 'Todos los meses')}`;

  if (!esColaborador) {
    html += `<span style="font-size:12px;color:var(--text-dim);margin-left:8px;">KAM:</span>
    <select id="okrkamSelKam" style="width:auto;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;padding:6px 10px;font-family:inherit;font-size:12px;">
      <option value="">Todos los KAM</option>
      ${kamsDisponibles.map(k => `<option value="${esc(k)}" ${OKRKAM_KAM===k?'selected':''}>${titleCase(k)}</option>`).join('')}
    </select>`;
  }
  html += `</div>`;

  // ── Vista TODOS los KAM: tabla resumen ──────────────────────
  if (!OKRKAM_KAM) {
    // ── Gauges de KR cumplidos por KAM ──────────────────────────
    function gaugeKrKam(kam, cumplidos, total) {
      const pct = total ? cumplidos/total : 0;
      const color = cumplidos === total ? '#4ade80' : cumplidos === 0 ? '#ff6b6b' : '#ff9f43';
      return `<div style="text-align:center;min-width:170px;padding:0 12px;">
        <svg viewBox="0 0 120 70" width="160" height="96">
          <path d="M10,65 A50,50 0 0,1 110,65" fill="none" stroke="#333" stroke-width="10" stroke-linecap="round"/>
          <path d="M10,65 A50,50 0 0,1 110,65" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${pct*157} 157"/>
          <text x="60" y="55" text-anchor="middle" fill="${color}" font-size="17" font-weight="bold" font-family="monospace">${cumplidos}/${total}</text>
          <text x="60" y="68" text-anchor="middle" fill="#888" font-size="7" font-family="monospace">KR CUMPLIDOS</text>
        </svg>
        <div style="font-size:11px;color:var(--text-dim);margin-top:2px;">${esc(titleCase(kam))}</div>
      </div>`;
    }

    html += `<div class="card">
      <h2>Cumplimiento de KR por KAM (${label})</h2>
      <div style="display:flex;gap:32px;flex-wrap:wrap;justify-content:center;padding:8px 0;">
        ${kamsDisponibles.filter(kam => kam !== 'GOMEZ RODRIGUEZ CARLOS ANDRES').map(kam => {
          const p = presupuesto.find(x => x.kam === kam) || {};
          const t = tipoA.find(x => x.kam === kam) || {};
          const cnKam = clientesNuevos.filter(x => x.kam === kam);
          const cnTotalK = cnKam.reduce((s,c) => s + (c.venta_periodo||0), 0);
          const metaCNK = (metasCN.find(x => x.kam === kam) || {}).meta_clientes_nuevos;
          const ca = carteraActual.find(x => x.kam === kam) || {};
          const cierresKam = cierres.filter(x => x.kam === kam).sort((a,b) => b.mes - a.mes);
          const ultDsoK = cierresKam.length ? cierresKam[0].dso : null;

          let total = 0, cumplidos = 0;
          // KR1 Presupuesto
          total++; if (p.presupuesto && (p.facturado/p.presupuesto) >= 1) cumplidos++;
          // KR2 Tipo A
          total++; if (t.venta2025 && ((t.venta2026-t.venta2025)/t.venta2025) >= 0.10) cumplidos++;
          // KR3 Clientes Nuevos
          total++; if (metaCNK && cnTotalK >= metaCNK) cumplidos++;
          // O2-KR1 Cartera <= 2.5%
          total++; if (ca.pct_60 !== undefined && ca.pct_60 <= 2.5) cumplidos++;
          // O2-KR2 DSO <= 60
          total++; if (ultDsoK !== null && ultDsoK <= 60) cumplidos++;

          return { kam, cumplidos, total };
        }).sort((a, b) => b.cumplidos - a.cumplidos).map(x => gaugeKrKam(x.kam, x.cumplidos, x.total)).join('')}
      </div>
    </div>`;

    html += `<div class="card">
      <h2>Resumen OKR por KAM (${label})</h2>
      <table>
        <tr><th>KAM</th><th class="num">% Presupuesto</th><th class="num">Crec. Tipo A</th>
        <th class="num">Clientes Nuevos $</th><th class="num">Cartera >60% Hoy</th><th class="num">DSO Últ. Cierre</th></tr>
        ${kamsDisponibles.map(kam => {
          const p = presupuesto.find(x => x.kam === kam) || {};
          const t = tipoA.find(x => x.kam === kam) || {};
          const cnKam = clientesNuevos.filter(x => x.kam === kam);
          const cnTotal = cnKam.reduce((s,c) => s + (c.venta_periodo||0), 0);
          const ca = carteraActual.find(x => x.kam === kam) || {};
          const cierresKam = cierres.filter(x => x.kam === kam).sort((a,b) => b.mes - a.mes);
          const ultDso = cierresKam.length ? cierresKam[0].dso : null;

          const pctPres = p.presupuesto ? Math.round((p.facturado / p.presupuesto) * 100) : null;
          const colorPres = pctPres === null ? 'var(--text-dim)' : pctPres >= 100 ? '#4ade80' : pctPres >= 80 ? '#ff9f43' : '#ff6b6b';
          const crecTipoA = t.venta2025 ? Math.round(((t.venta2026 - t.venta2025)/t.venta2025)*100) : null;
          const colorTipoA = crecTipoA === null ? 'var(--text-dim)' : crecTipoA >= 10 ? '#4ade80' : crecTipoA >= 0 ? '#ff9f43' : '#ff6b6b';
          const colorCartera = ca.pct_60 === undefined ? 'var(--text-dim)' : ca.pct_60 <= 2.5 ? '#4ade80' : ca.pct_60 <= 5 ? '#ff9f43' : '#ff6b6b';
          const colorDso = ultDso === null ? 'var(--text-dim)' : ultDso <= 60 ? '#4ade80' : ultDso <= 75 ? '#ff9f43' : '#ff6b6b';

          return `<tr class="fila-okrkam" data-kam="${esc(kam)}" style="cursor:pointer;">
            <td>${esc(titleCase(kam))}</td>
            <td class="num" data-val="${pctPres||0}" style="color:${colorPres};font-weight:700;">${pctPres!==null?pctPres+'%':'—'}</td>
            <td class="num" data-val="${crecTipoA||0}" style="color:${colorTipoA};font-weight:700;">${crecTipoA!==null?(crecTipoA>=0?'+':'')+crecTipoA+'%':'—'}</td>
            <td class="num money" data-val="${cnTotal}">${money(cnTotal)}</td>
            <td class="num" data-val="${ca.pct_60||0}" style="color:${colorCartera};font-weight:700;">${ca.pct_60!==undefined?ca.pct_60+'%':'—'}</td>
            <td class="num" data-val="${ultDso||0}" style="color:${colorDso};font-weight:700;">${ultDso!==null?ultDso+'d':'—'}</td>
          </tr>`;
        }).join('')}
        ${(() => {
          const totCn = clientesNuevos.reduce((s,c) => s + (c.venta_periodo||0), 0);
          const totFact = presupuesto.reduce((s,p) => s + (p.facturado||0), 0);
          const totPres = presupuesto.reduce((s,p) => s + (p.presupuesto||0), 0);
          const pctPresT = totPres ? Math.round((totFact/totPres)*100) : null;
          const colorT = pctPresT === null ? 'var(--text-dim)' : pctPresT >= 100 ? '#4ade80' : pctPresT >= 80 ? '#ff9f43' : '#ff6b6b';

          // Crec. Tipo A total (excluye Carlos Gómez, que no tiene Tipo A asignado)
          const tipoASinCarlos = tipoA.filter(x => x.kam !== 'GOMEZ RODRIGUEZ CARLOS ANDRES');
          const totV26TA = tipoASinCarlos.reduce((s,t) => s + (t.venta2026||0), 0);
          const totV25TA = tipoASinCarlos.reduce((s,t) => s + (t.venta2025||0), 0);
          const crecTipoAT = totV25TA ? Math.round(((totV26TA-totV25TA)/totV25TA)*100) : null;
          const colorTipoAT = crecTipoAT === null ? 'var(--text-dim)' : crecTipoAT >= 10 ? '#4ade80' : crecTipoAT >= 0 ? '#ff9f43' : '#ff6b6b';

          // Cartera >60% total (ponderada)
          const totCarteraGen = carteraActual.reduce((s,c) => s + (c.total||0), 0);
          const tot60Gen = carteraActual.reduce((s,c) => s + (c.vencido_60||0), 0);
          const pctCarteraT = totCarteraGen ? Math.round((tot60Gen/totCarteraGen)*100*100)/100 : null;
          const colorCarteraT = pctCarteraT === null ? 'var(--text-dim)' : pctCarteraT <= 2.5 ? '#4ade80' : pctCarteraT <= 5 ? '#ff9f43' : '#ff6b6b';

          // DSO total (promedio del último cierre de cada KAM)
          const ultimosCierresPorKam = kamsDisponibles.map(kam => {
            const ck = cierres.filter(x => x.kam === kam).sort((a,b) => b.mes - a.mes);
            return ck.length ? ck[0].dso : null;
          }).filter(v => v !== null);
          const dsoT = ultimosCierresPorKam.length ? Math.round((ultimosCierresPorKam.reduce((s,v) => s+v, 0)/ultimosCierresPorKam.length)*10)/10 : null;
          const colorDsoT = dsoT === null ? 'var(--text-dim)' : dsoT <= 60 ? '#4ade80' : dsoT <= 75 ? '#ff9f43' : '#ff6b6b';

          return `<tr class="fila-total">
            <td>TOTAL</td>
            <td class="num" data-val="${pctPresT??0}" style="color:${colorT};">${pctPresT!==null?pctPresT+'%':'—'}</td>
            <td class="num" data-val="${crecTipoAT??0}" style="color:${colorTipoAT};">${crecTipoAT!==null?(crecTipoAT>=0?'+':'')+crecTipoAT+'%':'—'}</td>
            <td class="num money" data-val="${totCn}">${money(totCn)}</td>
            <td class="num" data-val="${pctCarteraT??0}" style="color:${colorCarteraT};">${pctCarteraT!==null?pctCarteraT+'%':'—'}</td>
            <td class="num" style="color:${colorDsoT};">${dsoT!==null?dsoT+'d':'—'}</td>
          </tr>`;
        })()}
      </table>
      <p style="font-size:11px;color:var(--text-dim);margin-top:10px;">Clic en una fila para ver el detalle del KAM.</p>
    </div>`;

    // ── 6 tablas mensuales detalladas ──────────────────────────
    const ventasPorMes = r.ventas_por_mes || [];
    const tipoAPorMes = r.tipo_a_por_mes || [];
    const cnPorMes = r.clientes_nuevos_por_mes || [];

    function tablaMensualPorKam(titulo, datosPorKamMes, campoValor, esMoneda, esPorcentaje) {
      let h = `<div class="card" style="margin-top:16px;"><h2>${titulo}</h2><div style="overflow-x:auto;"><table><tr><th>KAM</th>`;
      mesesAct.forEach(m => h += `<th class="num">${MESES[m-1]}</th>`);
      h += `<th class="num" style="color:var(--neon);">Promedio</th><th class="num">Total</th></tr>`;
      let sumaMeses = {}; mesesAct.forEach(m => sumaMeses[m] = 0);
      let sumaTotalGeneral = 0;
      kamsDisponibles.forEach(kam => {
        const filaKam = datosPorKamMes.filter(x => x.kam === kam);
        let total = 0, conDato = 0;
        h += `<tr><td>${esc(titleCase(kam))}</td>`;
        mesesAct.forEach(m => {
          const reg = filaKam.find(x => x.mes === m);
          const val = reg ? (reg[campoValor]||0) : null;
          if (val !== null) { total += val; conDato++; sumaMeses[m] += val; }
          h += `<td class="num ${esMoneda?'money':''}" data-val="${val??0}">${val!==null?(esMoneda?money(val):esPorcentaje?val+'%':Math.round(val).toLocaleString('es-CO')):''}</td>`;
        });
        const prom = conDato ? total/conDato : 0;
        h += `<td class="num" data-val="${prom}" style="color:var(--neon);">${esMoneda?money(prom):esPorcentaje?prom.toFixed(1)+'%':Math.round(prom).toLocaleString('es-CO')}</td>`;
        h += `<td class="num ${esMoneda?'money':''}" data-val="${total}">${esMoneda?money(total):esPorcentaje?'—':Math.round(total).toLocaleString('es-CO')}</td>`;
        h += `</tr>`;
        sumaTotalGeneral += total;
      });
      h += `<tr class="fila-total"><td>TOTAL</td>`;
      mesesAct.forEach(m => h += `<td class="num ${esMoneda?'money':''}">${esMoneda?money(sumaMeses[m]):esPorcentaje?'—':Math.round(sumaMeses[m]).toLocaleString('es-CO')}</td>`);
      const promTotalGeneral = mesesAct.length ? sumaTotalGeneral/mesesAct.length : 0;
      h += `<td class="num" style="color:var(--neon);">${esMoneda?money(promTotalGeneral):esPorcentaje?'—':Math.round(promTotalGeneral).toLocaleString('es-CO')}</td><td class="num ${esMoneda?'money':''}" data-val="${sumaTotalGeneral}">${esMoneda?money(sumaTotalGeneral):esPorcentaje?'—':Math.round(sumaTotalGeneral).toLocaleString('es-CO')}</td></tr>`;
      h += `</table></div></div>`;
      return h;
    }

    // 1. Ventas por KAM por mes
    html += tablaMensualPorKam('Ventas por KAM (facturado, por mes)', ventasPorMes, 'facturado', true, false);

    // 2. Crecimiento de cada KAM por mes (vs ${ANIO-1} usando dash_historico vía tipo_a no aplica aquí; usamos % cumplimiento presupuesto como proxy de crecimiento mensual real)
    html += `<div class="card" style="margin-top:16px;"><h2>1 · % Cumplimiento de Presupuesto por KAM (por mes)</h2><div style="overflow-x:auto;"><table><tr><th>KAM</th>`;
    mesesAct.forEach(m => html += `<th class="num">${MESES[m-1]}</th>`);
    html += `<th class="num" style="color:var(--neon);">Promedio</th></tr>`;
    kamsDisponibles.forEach(kam => {
      const filaKam = ventasPorMes.filter(x => x.kam === kam);
      let sumaPct = 0, n = 0;
      html += `<tr><td>${esc(titleCase(kam))}</td>`;
      mesesAct.forEach(m => {
        const reg = filaKam.find(x => x.mes === m);
        const pct = reg && reg.presupuesto ? Math.round((reg.facturado/reg.presupuesto)*100) : null;
        const color = pct === null ? 'var(--text-dim)' : pct >= 100 ? '#4ade80' : pct >= 80 ? '#ff9f43' : '#ff6b6b';
        if (pct !== null) { sumaPct += pct; n++; }
        html += `<td class="num" data-val="${pct??0}" style="color:${color};font-weight:700;">${pct!==null?pct+'%':'—'}</td>`;
      });
      const prom = n ? Math.round(sumaPct/n) : null;
      const colorProm = prom === null ? 'var(--text-dim)' : prom >= 100 ? '#4ade80' : prom >= 80 ? '#ff9f43' : '#ff6b6b';
      html += `<td class="num" data-val="${prom??0}" style="color:${colorProm};font-weight:700;">${prom!==null?prom+'%':'—'}</td></tr>`;
    });
    html += `<tr class="fila-total"><td>TOTAL</td>`;
    let sumaPctTotalFilaT2 = 0, nTotalT2 = 0;
    mesesAct.forEach(m => {
      const regsMes = ventasPorMes.filter(x => x.mes === m);
      const totFactM = regsMes.reduce((s,r) => s + (r.facturado||0), 0);
      const totPresM = regsMes.reduce((s,r) => s + (r.presupuesto||0), 0);
      const pctM = totPresM ? Math.round((totFactM/totPresM)*100) : null;
      const colorM = pctM === null ? 'var(--text-dim)' : pctM >= 100 ? '#4ade80' : pctM >= 80 ? '#ff9f43' : '#ff6b6b';
      if (pctM !== null) { sumaPctTotalFilaT2 += pctM; nTotalT2++; }
      html += `<td class="num" data-val="${pctM??0}" style="color:${colorM};">${pctM!==null?pctM+'%':'—'}</td>`;
    });
    const totFactGen = ventasPorMes.reduce((s,r) => s + (r.facturado||0), 0);
    const totPresGen = ventasPorMes.reduce((s,r) => s + (r.presupuesto||0), 0);
    const promTotalT2 = totPresGen ? Math.round((totFactGen/totPresGen)*100) : null;
    const colorPromT2 = promTotalT2 === null ? 'var(--text-dim)' : promTotalT2 >= 100 ? '#4ade80' : promTotalT2 >= 80 ? '#ff9f43' : '#ff6b6b';
    html += `<td class="num" data-val="${promTotalT2??0}" style="color:${colorPromT2};">${promTotalT2!==null?promTotalT2+'%':'—'}</td></tr>`;
    html += `</table></div></div>`;

    // 3. Crecimiento Tipo A por KAM por mes (Carlos Gómez no tiene clientes Tipo A asignados)
    const kamsTipoA = kamsDisponibles.filter(k => k !== 'GOMEZ RODRIGUEZ CARLOS ANDRES');
    html += `<div class="card" style="margin-top:16px;"><h2>2 · Crecimiento Clientes Tipo A por KAM (% vs ${ANIO-1}, por mes)</h2><div style="overflow-x:auto;"><table><tr><th>KAM</th>`;
    mesesAct.forEach(m => html += `<th class="num">${MESES[m-1]}</th>`);
    html += `<th class="num" style="color:var(--neon);">Promedio</th></tr>`;
    let totV26TipoA = {}, totV25TipoA = {}; mesesAct.forEach(m => { totV26TipoA[m]=0; totV25TipoA[m]=0; });
    kamsTipoA.forEach(kam => {
      const filaKam = tipoAPorMes.filter(x => x.kam === kam);
      let sumaPct = 0, n = 0;
      html += `<tr><td>${esc(titleCase(kam))}</td>`;
      mesesAct.forEach(m => {
        const reg = filaKam.find(x => x.mes === m);
        const pct = reg && reg.venta2025 ? Math.round(((reg.venta2026-reg.venta2025)/reg.venta2025)*100) : null;
        const color = pct === null ? 'var(--text-dim)' : pct >= 10 ? '#4ade80' : pct >= 0 ? '#ff9f43' : '#ff6b6b';
        if (pct !== null) { sumaPct += pct; n++; }
        if (reg) { totV26TipoA[m] += (reg.venta2026||0); totV25TipoA[m] += (reg.venta2025||0); }
        html += `<td class="num" data-val="${pct??0}" style="color:${color};font-weight:700;">${pct!==null?(pct>=0?'+':'')+pct+'%':'—'}</td>`;
      });
      const prom = n ? Math.round(sumaPct/n) : null;
      const colorProm2 = prom === null ? 'var(--text-dim)' : prom >= 10 ? '#4ade80' : prom >= 0 ? '#ff9f43' : '#ff6b6b';
      html += `<td class="num" data-val="${prom??0}" style="color:${colorProm2};font-weight:700;">${prom!==null?(prom>=0?'+':'')+prom+'%':'—'}</td></tr>`;
    });
    html += `<tr class="fila-total"><td>TOTAL</td>`;
    let sumaPctTotalT3 = 0, nTotalT3 = 0;
    mesesAct.forEach(m => {
      const pctT = totV25TipoA[m] ? Math.round(((totV26TipoA[m]-totV25TipoA[m])/totV25TipoA[m])*100) : null;
      const colorT = pctT === null ? 'var(--text-dim)' : pctT >= 10 ? '#4ade80' : pctT >= 0 ? '#ff9f43' : '#ff6b6b';
      if (pctT !== null) { sumaPctTotalT3 += pctT; nTotalT3++; }
      html += `<td class="num" data-val="${pctT??0}" style="color:${colorT};">${pctT!==null?(pctT>=0?'+':'')+pctT+'%':'—'}</td>`;
    });
    const promTotalT3 = nTotalT3 ? Math.round(sumaPctTotalT3/nTotalT3) : null;
    const colorPromT3 = promTotalT3 === null ? 'var(--text-dim)' : promTotalT3 >= 10 ? '#4ade80' : promTotalT3 >= 0 ? '#ff9f43' : '#ff6b6b';
    html += `<td class="num" data-val="${promTotalT3??0}" style="color:${colorPromT3};">${promTotalT3!==null?(promTotalT3>=0?'+':'')+promTotalT3+'%':'—'}</td></tr>`;
    html += `</table></div></div>`;

    // 4. Ventas de clientes nuevos por KAM por mes (Carlos Gómez no tiene clientes nuevos registrados)
    html += tablaMensualPorKam('3 · Ventas de Clientes Nuevos por KAM (por mes)', cnPorMes.map(x => ({kam:x.kam, mes:x.mes, venta:x.venta})), 'venta', true, false);

    // 5. Cartera >60 días por mes (de cierres guardados)
    html += `<div class="card" style="margin-top:16px;"><h2>4 · Cartera >60 días % por KAM (cierres guardados, por mes)</h2><div style="overflow-x:auto;"><table><tr><th>KAM</th>`;
    mesesAct.forEach(m => html += `<th class="num">${MESES[m-1]}</th>`);
    html += `</tr>`;
    kamsDisponibles.forEach(kam => {
      const filaKam = cierres.filter(x => x.kam === kam);
      html += `<tr><td>${esc(titleCase(kam))}</td>`;
      mesesAct.forEach(m => {
        const reg = filaKam.find(x => x.mes === m);
        const val = reg ? reg.cartera_60_pct : null;
        const color = val === null ? 'var(--text-dim)' : val <= 2.5 ? '#4ade80' : val <= 5 ? '#ff9f43' : '#ff6b6b';
        html += `<td class="num" data-val="${val??0}" style="color:${color};font-weight:700;">${val!==null?val+'%':'Sin cerrar'}</td>`;
      });
      html += `</tr>`;
    });
    html += `<tr class="fila-total"><td>TOTAL</td>`;
    mesesAct.forEach(m => {
      const cierresMes = cierres.filter(x => x.mes === m);
      const totCarteraM = cierresMes.reduce((s,c) => s + (c.cartera_total||0), 0);
      const total60M = cierresMes.reduce((s,c) => s + (c.cartera_60||0), 0);
      const pctM = cierresMes.length ? Math.round((total60M/totCarteraM)*100*100)/100 : null;
      const colorM = pctM === null ? 'var(--text-dim)' : pctM <= 2.5 ? '#4ade80' : pctM <= 5 ? '#ff9f43' : '#ff6b6b';
      html += `<td class="num" data-val="${pctM??0}" style="color:${colorM};">${pctM!==null?pctM+'%':'Sin cerrar'}</td>`;
    });
    html += `</tr></table></div></div>`;

    // 6. DSO por mes
    html += `<div class="card" style="margin-top:16px;"><h2>5 · DSO por KAM (cierres guardados, por mes)</h2><div style="overflow-x:auto;"><table><tr><th>KAM</th>`;
    mesesAct.forEach(m => html += `<th class="num">${MESES[m-1]}</th>`);
    html += `</tr>`;
    kamsDisponibles.forEach(kam => {
      const filaKam = cierres.filter(x => x.kam === kam);
      html += `<tr><td>${esc(titleCase(kam))}</td>`;
      mesesAct.forEach(m => {
        const reg = filaKam.find(x => x.mes === m);
        const val = reg ? reg.dso : null;
        const color = val === null ? 'var(--text-dim)' : val <= 60 ? '#4ade80' : val <= 75 ? '#ff9f43' : '#ff6b6b';
        html += `<td class="num" style="color:${color};font-weight:700;">${val!==null?val+'d':'Sin cerrar'}</td>`;
      });
      html += `</tr>`;
    });
    html += `<tr class="fila-total"><td>TOTAL</td>`;
    mesesAct.forEach(m => {
      const cierresMes = cierres.filter(x => x.mes === m);
      const promDso = cierresMes.length ? Math.round((cierresMes.reduce((s,c) => s+(c.dso||0),0)/cierresMes.length)*10)/10 : null;
      const colorM = promDso === null ? 'var(--text-dim)' : promDso <= 60 ? '#4ade80' : promDso <= 75 ? '#ff9f43' : '#ff6b6b';
      html += `<td class="num" style="color:${colorM};">${promDso!==null?promDso+'d':'Sin cerrar'}</td>`;
    });
    html += `</tr></table></div></div>`;

    el.innerHTML = html;
    activarMultiSelect('okrkamMes', async (vals) => { OKRKAM_MES = vals; el.innerHTML = '<div class="loading">Actualizando...</div>'; await renderOkrKam(el, opcionesMeses, mesActual); });
    const selKam = document.getElementById('okrkamSelKam');
    if (selKam) selKam.addEventListener('change', async () => { OKRKAM_KAM = selKam.value || null; el.innerHTML = '<div class="loading">Actualizando...</div>'; await renderOkrKam(el, opcionesMeses, mesActual); });
    el.querySelectorAll('.fila-okrkam').forEach(fila => {
      fila.addEventListener('click', async () => { OKRKAM_KAM = fila.dataset.kam; el.innerHTML = '<div class="loading">Actualizando...</div>'; await renderOkrKam(el, opcionesMeses, mesActual); });
    });
    habilitarOrdenTablas(el);
    return;
  }

  // ── Vista KAM individual: detalle O1 y O2 ───────────────────
  const kamNombre = OKRKAM_KAM;
  const p = presupuesto.find(x => x.kam === kamNombre) || {};
  const t = tipoA.find(x => x.kam === kamNombre) || {};
  const cnKam = clientesNuevos.filter(x => x.kam === kamNombre);
  const cnTotal = cnKam.reduce((s,c) => s + (c.venta_periodo||0), 0);
  const metaCN = (metasCN.find(x => x.kam === kamNombre) || {}).meta_clientes_nuevos || OKR_META_CLIENTES_NUEVOS_DEFAULT;
  const ca = carteraActual.find(x => x.kam === kamNombre) || {};
  const cierresKam = cierres.filter(x => x.kam === kamNombre).sort((a,b) => a.mes - b.mes);
  const ultimoCierre = cierresKam.length ? cierresKam[cierresKam.length-1] : null;

  const pctPres = p.presupuesto ? Math.round((p.facturado / p.presupuesto) * 100) : null;
  const crecTipoA = t.venta2025 ? Math.round(((t.venta2026 - t.venta2025)/t.venta2025)*100) : null;
  const pctCN = metaCN ? Math.round((cnTotal / metaCN) * 100) : null;

  if (!esColaborador) {
    html += `<div style="margin-bottom:12px;">
      <button id="btnVolverOkrKam" style="width:auto;padding:6px 14px;font-size:12px;">← Volver al resumen</button>
    </div>`;
  }

  html += `<div class="card" style="margin-bottom:16px;">
    <h2 style="color:var(--neon);">O1 · Crecimiento — ${esc(titleCase(kamNombre))} (${label})</h2>
    <div style="display:flex;gap:16px;flex-wrap:wrap;justify-content:center;margin:16px 0;">
      ${okrkamGaugeSimple(p.facturado||0, p.presupuesto||1, {titulo:'% PRESUPUESTO', valor:(pctPres!==null?pctPres+'%':'—')}, false)}
      ${okrkamGaugeSimple(t.venta2026||0, (t.venta2025||1)*1.1, {titulo:'CREC. TIPO A', valor:(crecTipoA!==null?(crecTipoA>=0?'+':'')+crecTipoA+'%':'—')}, false)}
      ${okrkamGaugeSimple(cnTotal, metaCN, {titulo:'CLIENTES NUEVOS', valor:(pctCN!==null?pctCN+'%':'—')}, false)}
    </div>
    <div class="kpis">
      <div class="kpi"><div class="label">Facturado / Presupuesto</div><div class="value" style="font-size:16px;">${money(p.facturado||0)} / ${money(p.presupuesto||0)}</div></div>
      <div class="kpi"><div class="label">Tipo A: ${label} ${ANIO} vs ${ANIO-1}</div><div class="value" style="font-size:16px;">${money(t.venta2026||0)} / ${money(t.venta2025||0)}</div></div>
      <div class="kpi"><div class="label">Clientes Nuevos vs Meta</div><div class="value" style="font-size:16px;">${money(cnTotal)} / ${money(metaCN)}</div></div>
    </div>
  </div>`;

  // Tabla de clientes nuevos
  if (cnKam.length) {
    html += `<div class="card" style="margin-bottom:16px;">
      <h2>Detalle Clientes Nuevos</h2>
      <table><tr><th>Cliente</th><th>Fecha ingreso</th><th class="num">Venta ${label}</th></tr>
      ${cnKam.map(c => `<tr><td>${esc(c.cliente)}</td><td>${c.fecha_ingreso ? new Date(c.fecha_ingreso).toLocaleDateString('es-CO') : '—'}</td><td class="num money" data-val="${c.venta_periodo}">${money(c.venta_periodo)}</td></tr>`).join('')}
      </table>
    </div>`;
  }

  // O2 Cartera y DSO
  const colorCarteraHoy = ca.pct_60 === undefined ? 'var(--text-dim)' : ca.pct_60 <= 2.5 ? '#4ade80' : ca.pct_60 <= 5 ? '#ff9f43' : '#ff6b6b';
  const colorDsoUlt = !ultimoCierre ? 'var(--text-dim)' : ultimoCierre.dso <= 60 ? '#4ade80' : ultimoCierre.dso <= 75 ? '#ff9f43' : '#ff6b6b';

  html += `<div class="card" style="margin-bottom:16px;">
    <h2 style="color:var(--neon);">O2 · Cartera</h2>
    <div class="kpis" style="margin-bottom:16px;">
      <div class="kpi"><div class="label">Cartera >60 días (hoy en vivo)</div><div class="value" style="color:${colorCarteraHoy};">${ca.pct_60!==undefined?ca.pct_60+'%':'—'}</div></div>
      <div class="kpi"><div class="label">DSO (último cierre guardado)</div><div class="value" style="color:${colorDsoUlt};">${ultimoCierre?ultimoCierre.dso+' días':'Sin cerrar aún'}</div></div>
    </div>
    ${cierresKam.length ? `<table><tr><th>Mes</th><th class="num">Cartera Total</th><th class="num">Cartera >60</th><th class="num">% >60</th><th class="num">DSO</th></tr>
      ${cierresKam.map(c => {
        const cp = c.cartera_60_pct <= 2.5 ? '#4ade80' : c.cartera_60_pct <= 5 ? '#ff9f43' : '#ff6b6b';
        const dp = c.dso <= 60 ? '#4ade80' : c.dso <= 75 ? '#ff9f43' : '#ff6b6b';
        return `<tr><td>${MESES[c.mes-1]}</td><td class="num money">${money(c.cartera_total)}</td><td class="num money">${money(c.cartera_60)}</td><td class="num" data-val="${c.cartera_60_pct}" style="color:${cp};font-weight:700;">${c.cartera_60_pct}%</td><td class="num" data-val="${c.dso}" style="color:${dp};font-weight:700;">${c.dso}d</td></tr>`;
      }).join('')}
    </table>` : `<p style="font-size:12px;color:var(--text-dim);">Aún no hay cierres guardados para este periodo.</p>`}
  </div>`;

  // Botón guardar cierre — solo admin
  if (!esColaborador) {
    html += `<div class="card">
      <h2>📌 Guardar cierre de mes</h2>
      <p style="font-size:12px;color:var(--text-dim);margin-bottom:12px;">Captura el estado actual de cartera (todos los KAM) y calcula el DSO del mes seleccionado. Se guarda de forma permanente y no se pierde aunque cargues cartera nueva después.</p>
      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
        <select id="okrkamCierreMes" style="width:auto;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;padding:8px 12px;font-family:inherit;font-size:12px;">
          ${MESES.slice(0, mesActual).map((m,i) => `<option value="${i+1}" ${i+1===mesActual?'selected':''}>${m}</option>`).join('')}
        </select>
        <button id="btnGuardarCierre" style="width:auto;padding:8px 16px;">Guardar cierre de mes (todos los KAM)</button>
        <span id="okrkamCierreEstado" style="font-size:12px;"></span>
      </div>
    </div>`;
  }

  el.innerHTML = html;

  activarMultiSelect('okrkamMes', async (vals) => { OKRKAM_MES = vals; el.innerHTML = '<div class="loading">Actualizando...</div>'; await renderOkrKam(el, opcionesMeses, mesActual); });
  const selKam = document.getElementById('okrkamSelKam');
  if (selKam) selKam.addEventListener('change', async () => { OKRKAM_KAM = selKam.value || null; el.innerHTML = '<div class="loading">Actualizando...</div>'; await renderOkrKam(el, opcionesMeses, mesActual); });
  const btnVolver = document.getElementById('btnVolverOkrKam');
  if (btnVolver) btnVolver.addEventListener('click', async () => { OKRKAM_KAM = null; el.innerHTML = '<div class="loading">Actualizando...</div>'; await renderOkrKam(el, opcionesMeses, mesActual); });

  const btnGuardar = document.getElementById('btnGuardarCierre');
  if (btnGuardar) {
    btnGuardar.addEventListener('click', async () => {
      const mesSel = parseInt(document.getElementById('okrkamCierreMes').value);
      const estadoEl = document.getElementById('okrkamCierreEstado');
      btnGuardar.disabled = true; btnGuardar.textContent = 'Guardando...';
      const res = await rpc('dash_okr_kam_guardar_cierre', { p_token: TOKEN, p_anio: ANIO, p_mes: mesSel });
      if (res.ok) {
        estadoEl.textContent = `✅ Cierre guardado (${res.filas} KAM)`;
        estadoEl.style.color = '#4ade80';
        setTimeout(async () => { el.innerHTML = '<div class="loading">Actualizando...</div>'; await renderOkrKam(el, opcionesMeses, mesActual); }, 1200);
      } else {
        estadoEl.textContent = `Error: ${res.error}`;
        estadoEl.style.color = '#ff6b6b';
        btnGuardar.disabled = false; btnGuardar.textContent = 'Guardar cierre de mes (todos los KAM)';
      }
    });
  }

  habilitarOrdenTablas(el);
}

// ============================================================
// OKR — solo admin
// ============================================================
let OKR_MES = [];

async function loadOkr() {
  const el = document.getElementById('view-okr');
  el.innerHTML = '<div class="loading">Cargando OKR...</div>';
  const mesActual = mesMaxAnio();
  const opcionesMeses = MESES.slice(0, mesActual).map((m, i) => ({ value: String(i + 1), label: m }));
  await renderOkr(el, opcionesMeses, mesActual);
}

async function renderOkr(el, opcionesMeses, mesActual) {
  const mesFiltro = OKR_MES.length ? OKR_MES.map(m => parseInt(m)).sort((a,b)=>a-b) : null;
  const mesesAct = mesFiltro || Array.from({ length: mesActual }, (_, i) => i + 1);
  const mesDesde = mesesAct[0];
  const mesHasta = mesesAct[mesesAct.length - 1];
  const label = mesesAct.map(m => MESES[m-1]).join(', ');

  // Recargar RPCs con rango correcto
  const [rOkr, rPres, rCrec, rCristian] = await Promise.all([
    rpc('dash_okr_leer', { p_token: TOKEN }),
    rpc('dash_okr_presupuesto_rango', { p_token: TOKEN, p_mes_desde: mesDesde, p_mes_hasta: mesHasta, p_anio: ANIO }),
    rpc('dash_crecimiento_anual', { p_token: TOKEN, p_mes_desde: mesDesde, p_mes_hasta: mesHasta }),
    rpc('dash_okr_cristian', { p_token: TOKEN, p_mes_desde: mesDesde, p_mes_hasta: mesHasta, p_anio: ANIO })
  ]);

  const kpis = rOkr.ok ? (rOkr.kpis || []) : [];
  const obj = rOkr.ok ? (rOkr.objetivos || {}) : {};
  const kpisFiltro = kpis.filter(k => mesesAct.includes(k.mes));
  const porKam = rCrec.ok ? (rCrec.por_kam || []) : [];
  const cristian = porKam.find(k => k.kam_norm && k.kam_norm.toUpperCase().includes('PEREZ SUATERNA')) || {};
  const porKamPres = rPres.ok ? (rPres.por_kam || []) : [];
  const porMesPres = rPres.ok ? (rPres.por_mes || []) : [];
  const totalFacturado = rPres.ok ? (rPres.total_facturado || 0) : 0;
  const totalPresupuesto = rPres.ok ? (rPres.total_presupuesto || 0) : 0;

  let html = `
  <div class="card card-filtros" style="padding:12px 20px;margin-bottom:16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
    <span style="font-size:12px;color:var(--text-dim);">Periodo:</span>
    ${renderMultiSelect('okrMes', opcionesMeses, OKR_MES, 'Todos los meses')}
  </div>`;

  html += renderBarraFiltros([{ id: 'mes', label: 'Mes', valor: OKR_MES, etiquetaDe: v => MESES[parseInt(v)-1] }]);

  // ── GAME CHANGER ─────────────────────────────────────────
  const v2025c = rCristian.ok ? (rCristian.venta2025 || 0) : 0;
  const v2026c = rCristian.ok ? (rCristian.venta2026 || 0) : 0;
  const porMesCristian = rCristian.ok ? (rCristian.por_mes || []) : [];
  const deltaC = v2026c - v2025c;
  const pctC = v2025c ? Math.round((deltaC / v2025c) * 100) : 0;
  const colorC = deltaC >= 0 ? '#4ade80' : '#ff6b6b';
  const presC = porKamPres.find(k => k.vendedor && k.vendedor.includes('PEREZ SUATERNA'));
  const presupC = presC ? (presC.presupuesto || 0) : 0;
  const cumplPctC = presupC ? Math.round((v2026c / presupC) * 100) : null;
  const colorCumplC = cumplPctC === null ? 'var(--neon)' : cumplPctC >= 100 ? '#4ade80' : cumplPctC >= 80 ? '#ff9f43' : '#ff6b6b';

  // Variables compartidas
  const anios = rCrec.ok ? (rCrec.por_anio || []) : [];
  const a2026 = anios.find(a => a.anio === ANIO) || {};
  const a2025 = anios.find(a => a.anio === ANIO - 1) || {};
  const ventaEq = totalFacturado || a2026.venta || 0;
  const venta25Eq = a2025.venta || 0;
  const deltaEq = ventaEq - venta25Eq;
  const pctEq = venta25Eq ? Math.round((deltaEq / venta25Eq) * 100) : 0;
  const colorEq = deltaEq >= 0 ? '#4ade80' : '#ff6b6b';
  const presupEq = totalPresupuesto;
  const cumplEq = presupEq ? Math.round((ventaEq / presupEq) * 100) : null;
  const faltanteEq = presupEq - ventaEq;
  const colorCumplEq = cumplEq === null ? 'var(--neon)' : cumplEq >= 100 ? '#4ade80' : cumplEq >= 80 ? '#ff9f43' : '#ff6b6b';

  html += `<div class="card" style="margin-bottom:16px;">
    <h2 style="color:var(--neon);">Game Changer · Estefany Perez — zona Cristian Arismendy (${label})</h2>
    <div class="kpis" style="margin-bottom:16px;">
      <div class="kpi"><div class="label">Ventas ${label} ${ANIO}</div><div class="value">${money(v2026c)}</div></div>
      <div class="kpi"><div class="label">% Cumplimiento ${ANIO}</div><div class="value" style="color:${colorCumplC};">${cumplPctC !== null ? cumplPctC+'%' : '—'}</div></div>
      <div class="kpi"><div class="label">Crecimiento vs ${ANIO-1} $</div><div class="value" style="color:${colorC};">${deltaC>=0?'+':''}${money(deltaC)}</div></div>
      <div class="kpi"><div class="label">Crecimiento vs ${ANIO-1} %</div><div class="value" style="color:${colorC};">${pctC>=0?'+':''}${pctC}%</div></div>
    </div>
    ${okrGraficaBarrasCristian(`Ventas Estefany Perez (zona) ${ANIO-1} vs ${ANIO}`, porMesCristian, mesesAct)}
  </div>`;

  // ── FACTURADO POR AÑO ─────────────────────────────────────
  html += `<div class="card" style="margin-bottom:16px;">
    ${okrGraficaAnual(`Facturado por año · 2023–${ANIO}`, anios)}
  </div>`;

  // ── COMERCIAL ─────────────────────────────────────────────
  html += `<div class="card" style="margin-bottom:16px;">
    <h2 style="color:var(--neon);">Comercial · Equipo BRK (${label})</h2>
    <div class="kpis" style="margin-bottom:16px;">
      <div class="kpi"><div class="label">Ventas ${label} ${ANIO}</div><div class="value">${money(ventaEq)}</div></div>
      <div class="kpi"><div class="label">% Cumplimiento</div><div class="value" style="color:${colorCumplEq};">${cumplEq !== null ? cumplEq+'%' : '—'}</div></div>
      <div class="kpi"><div class="label">Crecimiento vs ${ANIO-1} $</div><div class="value" style="color:${colorEq};">${deltaEq>=0?'+':''}${money(deltaEq)}</div></div>
      <div class="kpi"><div class="label">Crecimiento vs ${ANIO-1} %</div><div class="value" style="color:${colorEq};">${pctEq>=0?'+':''}${pctEq}%</div></div>
      <div class="kpi"><div class="label">${faltanteEq<=0?'Sobre-cumplimiento':'Faltante'}</div><div class="value" style="color:${faltanteEq<=0?'#4ade80':'#ff6b6b'};">${faltanteEq<=0?'+':''}${money(Math.abs(faltanteEq))}</div></div>
    </div>
    ${okrGraficaVentasVsPresupuesto('Ventas vs Presupuesto por mes', rCrec, rPres, mesesAct)}
    ${okrTablaKam(rCrec, rPres)}
  </div>`;

  // ── EBITDA ────────────────────────────────────────────────
  html += `<div class="card" style="margin-bottom:16px;">
    ${okrGraficaEbitda('EBITDA Directo', kpisFiltro, 'directo')}
    ${okrGraficaEbitda('EBITDA Neto', kpisFiltro, 'neto')}
  </div>`;

  // ── FINANCIERO ────────────────────────────────────────────
  html += `<div class="card" style="margin-bottom:16px;">
    <h2 style="color:var(--neon);">Financiero (${label})</h2>
    ${okrGraficaCxc('CXC · Cartera >60 días', kpisFiltro, obj)}
    ${okrGraficaDso('DSO · Días de cartera', kpisFiltro, obj)}
  </div>`;

  // ── TABLA EDITABLE ────────────────────────────────────────
  html += okrTablaEditable(kpis, mesActual);

  el.innerHTML = html;

  activarMultiSelect('okrMes', async (vals) => {
    OKR_MES = vals;
    el.innerHTML = '<div class="loading">Actualizando...</div>';
    await renderOkr(el, opcionesMeses, mesActual);
  });
  activarBarraFiltros(el, {
    mes: async (v) => { OKR_MES = OKR_MES.filter(x => String(x) !== String(v)); el.innerHTML = '<div class="loading">Actualizando...</div>'; await renderOkr(el, opcionesMeses, mesActual); }
  }, async () => { OKR_MES = []; el.innerHTML = '<div class="loading">Actualizando...</div>'; await renderOkr(el, opcionesMeses, mesActual); });

  el.querySelectorAll('.btn-okr-guardar').forEach(btn => {
    btn.addEventListener('click', async () => {
      const mes = parseInt(btn.dataset.mes);
      const row = el.querySelector(`.okr-row[data-mes="${mes}"]`);
      const val = (id) => { const i = row.querySelector(`[data-field="${id}"]`); return i && i.value !== '' ? parseFloat(i.value.replace(/[^0-9.\-]/g,'')) : null; };
      const valI = (id) => { const i = row.querySelector(`[data-field="${id}"]`); return i && i.value !== '' ? parseInt(i.value) : null; };
      btn.textContent = '...';
      const r = await rpc('dash_okr_guardar_kpi', {
        p_token: TOKEN, p_anio: ANIO, p_mes: mes,
        p_ebitda_directo_real: val('ebitda_directo_real'),
        p_ebitda_directo_obj_pesos: val('ebitda_directo_obj_pesos'),
        p_ebitda_neto_real: val('ebitda_neto_real'),
        p_ebitda_neto_obj_pesos: val('ebitda_neto_obj_pesos'),
        p_cxc_real_pct: val('cxc_real_pct'),
        p_dso_real_dias: valI('dso_real_dias')
      });
      btn.textContent = r.ok ? '✅' : '❌';
      if (r.ok) { el.innerHTML = '<div class="loading">Actualizando...</div>'; await renderOkr(el, opcionesMeses, mesActual); }
    });
  });

  habilitarOrdenTablas(el);
}

function okrBarra(label, real, obj2026, colorReal, showLabel) {
  // Barra vertical con valor dentro si cabe, fuera si no
  const maxH = 130;
  const maxV = Math.max(real, obj2026 || 0, 1);
  const hR = Math.max(4, Math.round((real / maxV) * maxH));
  const hO = obj2026 ? Math.max(4, Math.round((obj2026 / maxV) * maxH)) : 0;
  const valFmt = real >= 1000000 ? `$${Math.round(real/1000000)}M` : real >= 1000 ? `$${Math.round(real/1000)}K` : `$${Math.round(real)}`;
  const valStyle = hR > 22 ? `position:absolute;bottom:4px;left:0;right:0;text-align:center;font-size:9px;color:#1a1a1a;font-weight:700;` : `position:absolute;bottom:${hR+3}px;left:0;right:0;text-align:center;font-size:9px;color:var(--neon);font-weight:700;`;
  return `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;min-width:52px;">
    <div style="display:flex;align-items:flex-end;gap:2px;height:${maxH}px;position:relative;">
      ${hO ? `<div style="width:20px;height:${hO}px;background:#596B63;border-radius:3px 3px 0 0;" title="Presup: ${money(obj2026)}"></div>` : ''}
      <div style="width:20px;height:${hR}px;background:${colorReal};border-radius:3px 3px 0 0;position:relative;" title="Real: ${money(real)}">
        <span style="${valStyle}">${valFmt}</span>
      </div>
    </div>
    <span style="font-size:10px;color:var(--text-dim);">${label}</span>
  </div>`;
}

function okrGraficaBarrasCristian(titulo, porMes, meses) {
  const datos = meses.map(m => {
    const f = porMes.find(x => (x.mes_num || x.mes) === m) || {};
    return { mes: m, v2025: f.v2025 || 0, v2026: f.v2026 || 0 };
  });
  const maxV = Math.max(...datos.flatMap(d => [d.v2025, d.v2026]), 1);
  const maxH = 180;
  const fmt = v => '$' + Math.round(v).toLocaleString('es-CO');
  let bars = datos.map(d => {
    const h25 = Math.max(30, Math.round((d.v2025 / maxV) * maxH));
    const h26 = Math.max(30, Math.round((d.v2026 / maxV) * maxH));
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:4px;min-width:90px;">
      <div style="display:flex;align-items:flex-end;gap:6px;height:${maxH}px;">
        <div style="width:38px;height:${h25}px;background:#596B63;border-radius:3px 3px 0 0;position:relative;display:flex;align-items:flex-start;justify-content:center;overflow:hidden;" title="${ANIO-1}: ${fmt(d.v2025)}">
          <span style="writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;color:#fff;font-weight:700;padding:3px 0;white-space:nowrap;">${fmt(d.v2025)}</span>
        </div>
        <div style="width:38px;height:${h26}px;background:var(--neon);border-radius:3px 3px 0 0;position:relative;display:flex;align-items:flex-start;justify-content:center;overflow:hidden;" title="${ANIO}: ${fmt(d.v2026)}">
          <span style="writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;color:#1a1a1a;font-weight:700;padding:3px 0;white-space:nowrap;">${fmt(d.v2026)}</span>
        </div>
      </div>
      <span style="font-size:11px;color:var(--text-dim);">${MESES[d.mes-1]}</span>
    </div>`;
  }).join('');
  return `<div style="margin-bottom:16px;">
    <div style="font-size:12px;color:var(--silver);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">${titulo}</div>
    <div style="display:flex;gap:16px;margin-bottom:6px;font-size:11px;">
      <span style="display:flex;align-items:center;gap:4px;"><span style="width:12px;height:12px;background:#596B63;border-radius:2px;display:inline-block;"></span>${ANIO-1}</span>
      <span style="display:flex;align-items:center;gap:4px;"><span style="width:12px;height:12px;background:var(--neon);border-radius:2px;display:inline-block;"></span>${ANIO}</span>
    </div>
    <div style="display:flex;gap:8px;align-items:flex-end;overflow-x:auto;padding-bottom:4px;">${bars}</div>
  </div>`;
}

function okrGraficaBarras(titulo, crec, meses, conEquipo) {
  const porMesAnio = crec.por_mes_anio || [];
  const datos = meses.map(m => {
    const f = porMesAnio.find(x => x.mes_num === m) || {};
    return { mes: m, v2025: f.v2025 || 0, v2026: f.v2026 || 0 };
  });
  const maxV = Math.max(...datos.flatMap(d => [d.v2025, d.v2026]), 1);
  const maxH = 130;
  let bars = datos.map(d => {
    const h25 = Math.max(4, Math.round((d.v2025 / maxV) * maxH));
    const h26 = Math.max(4, Math.round((d.v2026 / maxV) * maxH));
    const fmt = v => v >= 1000000 ? `$${Math.round(v/1000000)}M` : `$${Math.round(v/1000)}K`;
    const s25 = h25 > 22 ? `bottom:4px;color:#1a1a1a;` : `bottom:${h25+3}px;color:#9A979F;`;
    const s26 = h26 > 22 ? `bottom:4px;color:#1a1a1a;` : `bottom:${h26+3}px;color:var(--neon);`;
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;min-width:52px;">
      <div style="display:flex;align-items:flex-end;gap:2px;height:${maxH}px;">
        <div style="width:20px;height:${h25}px;background:#596B63;border-radius:3px 3px 0 0;position:relative;">
          <span style="position:absolute;${s25}left:0;right:0;text-align:center;font-size:8px;font-weight:700;">${fmt(d.v2025)}</span>
        </div>
        <div style="width:20px;height:${h26}px;background:var(--neon);border-radius:3px 3px 0 0;position:relative;">
          <span style="position:absolute;${s26}left:0;right:0;text-align:center;font-size:8px;font-weight:700;">${fmt(d.v2026)}</span>
        </div>
      </div>
      <span style="font-size:10px;color:var(--text-dim);">${MESES[d.mes-1]}</span>
    </div>`;
  }).join('');
  return `<div style="margin-bottom:16px;">
    <div style="font-size:12px;color:var(--silver);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">${titulo}</div>
    <div style="display:flex;gap:16px;margin-bottom:6px;font-size:11px;">
      <span style="display:flex;align-items:center;gap:4px;"><span style="width:12px;height:12px;background:#596B63;border-radius:2px;display:inline-block;"></span>${ANIO-1}</span>
      <span style="display:flex;align-items:center;gap:4px;"><span style="width:12px;height:12px;background:var(--neon);border-radius:2px;display:inline-block;"></span>${ANIO}</span>
    </div>
    <div style="display:flex;gap:6px;align-items:flex-end;overflow-x:auto;padding-bottom:4px;">${bars}</div>
  </div>`;
}

function okrGraficaAnual(titulo, anios) {
  if (!anios.length) return '';
  const a2026 = anios.find(a => a.anio === ANIO) || {};
  const maxV = Math.max(...anios.map(a => a.venta || 0), 1);
  const maxH = 180;
  const fmt = v => '$' + Math.round(v).toLocaleString('es-CO');
  const colores = { [ANIO]: 'var(--neon)' };
  const colorAnio = y => colores[y] || '#596B63';
  let bars = anios.map(a => {
    const h = Math.max(30, Math.round((a.venta / maxV) * maxH));
    const vs2026 = (a2026.venta && a.anio !== ANIO)
      ? Math.round(((a2026.venta - a.venta) / a.venta) * 100) : null;
    const colorVs = vs2026 === null ? 'var(--neon)' : vs2026 >= 0 ? '#4ade80' : '#ff6b6b';
    const txtColor = a.anio === ANIO ? '#1a1a1a' : '#fff';
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:4px;min-width:80px;">
      ${vs2026 !== null ? `<span style="font-size:10px;color:${colorVs};font-weight:700;">${vs2026>=0?'+':''}${vs2026}% vs ${ANIO}</span>` : `<span style="font-size:10px;color:var(--neon);font-weight:700;">${ANIO}</span>`}
      <div style="width:60px;height:${h}px;background:${colores[a.anio]||'#596B63'};border-radius:3px 3px 0 0;display:flex;align-items:flex-start;justify-content:center;overflow:hidden;" title="${a.anio}: ${fmt(a.venta)}">
        <span style="writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;color:${txtColor};font-weight:700;padding:3px 0;white-space:nowrap;">${fmt(a.venta)}</span>
      </div>
      <span style="font-size:11px;color:var(--text-dim);">${a.anio}</span>
    </div>`;
  }).join('');
  return `<div style="margin-bottom:16px;">
    <div style="font-size:12px;color:var(--silver);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">${titulo}</div>
    <div style="display:flex;gap:12px;align-items:flex-end;overflow-x:auto;padding-bottom:4px;">${bars}</div>
  </div>`;
}

function okrGraficaVentasVsPresupuesto(titulo, crec, pres, meses) {
  const porMes = crec.por_mes_anio || [];
  const porMesPres = pres.ok ? (pres.por_mes || []) : [];
  const datos = meses.map(m => {
    const f = porMes.find(x => x.mes_num === m) || {};
    const km = porMesPres.find(x => x.mes === m) || {};
    return { mes: m, real: f.v2026 || 0, presup: km.presupuesto || 0 };
  });
  const maxV = Math.max(...datos.flatMap(d => [d.real, d.presup]), 1);
  const maxH = 180;
  const fmt = v => '$' + Math.round(v).toLocaleString('es-CO');
  let bars = datos.map(d => {
    const hR = Math.max(30, Math.round((d.real / maxV) * maxH));
    const hP = d.presup ? Math.max(30, Math.round((d.presup / maxV) * maxH)) : 0;
    const pct = d.presup ? Math.round((d.real / d.presup) * 100) : null;
    const color = pct === null ? 'var(--neon)' : pct >= 100 ? '#4ade80' : pct >= 80 ? '#ff9f43' : '#ff6b6b';
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;min-width:90px;">
      ${pct !== null ? `<span style="font-size:10px;color:${color};font-weight:700;">${pct}%</span>` : ''}
      <div style="display:flex;align-items:flex-end;gap:4px;height:${maxH}px;">
        ${hP ? `<div style="width:38px;height:${hP}px;background:#596B63;border-radius:3px 3px 0 0;display:flex;align-items:flex-start;justify-content:center;overflow:hidden;" title="Presup: ${fmt(d.presup)}">
          <span style="writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;color:#fff;font-weight:700;padding:3px 0;white-space:nowrap;">${fmt(d.presup)}</span>
        </div>` : ''}
        <div style="width:38px;height:${hR}px;background:${color};border-radius:3px 3px 0 0;display:flex;align-items:flex-start;justify-content:center;overflow:hidden;" title="Real: ${fmt(d.real)}">
          <span style="writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;color:#fff;font-weight:700;padding:3px 0;white-space:nowrap;">${fmt(d.real)}</span>
        </div>
      </div>
      <span style="font-size:10px;color:var(--text-dim);">${MESES[d.mes-1]}</span>
    </div>`;
  }).join('');
  return `<div style="margin-bottom:16px;">
    <div style="font-size:12px;color:var(--silver);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">${titulo}</div>
    <div style="display:flex;gap:16px;margin-bottom:6px;font-size:11px;">
      <span style="display:flex;align-items:center;gap:4px;"><span style="width:12px;height:12px;background:#596B63;border-radius:2px;display:inline-block;"></span>Presupuesto</span>
      <span style="display:flex;align-items:center;gap:4px;"><span style="width:12px;height:12px;background:var(--neon);border-radius:2px;display:inline-block;"></span>Real</span>
    </div>
    <div style="display:flex;gap:8px;align-items:flex-end;overflow-x:auto;padding-bottom:4px;">${bars}</div>
  </div>`;
}

function okrGraficaEbitda(titulo, kpis, tipo) {
  const datos = kpis.filter(k => k[`ebitda_${tipo}_real`] !== null && k[`ebitda_${tipo}_real`] !== undefined);
  if (!datos.length) return `<div style="color:var(--text-dim);font-size:12px;margin-bottom:12px;">${titulo}: sin datos ingresados aún.</div>`;
  const totalReal = datos.reduce((s,k) => s+(k[`ebitda_${tipo}_real`]||0), 0);
  const totalObjP = datos.reduce((s,k) => s+(k[`ebitda_${tipo}_obj_pesos`]||0), 0);
  const cumplPct = totalObjP ? Math.round((totalReal/totalObjP)*100) : null;
  const color = cumplPct === null ? 'var(--neon)' : cumplPct >= 100 ? '#4ade80' : '#ff9f43';
  const maxV = Math.max(...datos.flatMap(d => [d[`ebitda_${tipo}_real`]||0, d[`ebitda_${tipo}_obj_pesos`]||0]), 1);
  const maxH = 180;
  const fmt = v => '$' + Math.round(v).toLocaleString('es-CO');
  let bars = datos.map(d => {
    const real = d[`ebitda_${tipo}_real`]||0;
    const objP = d[`ebitda_${tipo}_obj_pesos`]||0;
    const hR = Math.max(30, Math.round((real/maxV)*maxH));
    const hO = objP ? Math.max(30, Math.round((objP/maxV)*maxH)) : 0;
    const pct = objP ? Math.round((real/objP)*100) : null;
    const col = pct === null ? 'var(--neon)' : pct >= 100 ? '#4ade80' : '#ff9f43';
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;min-width:90px;">
      ${pct !== null ? `<span style="font-size:10px;color:${col};font-weight:700;">${pct}%</span>` : ''}
      <div style="display:flex;align-items:flex-end;gap:4px;height:${maxH}px;">
        ${hO ? `<div style="width:38px;height:${hO}px;background:#596B63;border-radius:3px 3px 0 0;display:flex;align-items:flex-start;justify-content:center;overflow:hidden;" title="Obj: ${fmt(objP)}">
          <span style="writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;color:#fff;font-weight:700;padding:3px 0;white-space:nowrap;">${fmt(objP)}</span>
        </div>` : ''}
        <div style="width:38px;height:${hR}px;background:${col};border-radius:3px 3px 0 0;display:flex;align-items:flex-start;justify-content:center;overflow:hidden;" title="Real: ${fmt(real)}">
          <span style="writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;color:#fff;font-weight:700;padding:3px 0;white-space:nowrap;">${fmt(real)}</span>
        </div>
      </div>
      <span style="font-size:10px;color:var(--text-dim);">${MESES[d.mes-1]}</span>
    </div>`;
  }).join('');
  return `<div style="margin-bottom:16px;">
    <div class="kpis" style="margin-bottom:10px;">
      <div class="kpi"><div class="label">${titulo} $</div><div class="value" style="font-size:18px;">${money(totalReal)}</div></div>
      <div class="kpi"><div class="label">${titulo} % Cumpl</div><div class="value" style="color:${color};">${cumplPct !== null ? cumplPct+'%' : '—'}</div></div>
    </div>
    <div style="font-size:12px;color:var(--silver);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">${titulo} por mes</div>
    <div style="display:flex;gap:8px;align-items:flex-end;overflow-x:auto;padding-bottom:4px;">${bars}</div>
  </div>`;
}

function okrGraficaCxc(titulo, kpis, obj) {
  const cxcObj = obj.cxc_obj_pct || 2.8;
  const datos = kpis.filter(k => k.cxc_real_pct !== null && k.cxc_real_pct !== undefined);
  if (!datos.length) return `<div style="color:var(--text-dim);font-size:12px;margin-bottom:12px;">${titulo}: sin datos ingresados aún.</div>`;
  const maxV = Math.max(...datos.map(d => d.cxc_real_pct), cxcObj, 1);
  const maxH = 180;
  let bars = datos.map(d => {
    const real = d.cxc_real_pct;
    const hR = Math.max(30, Math.round((real/maxV)*maxH));
    const hO = Math.max(30, Math.round((cxcObj/maxV)*maxH));
    const color = real <= cxcObj ? '#4ade80' : '#ff6b6b';
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;min-width:90px;">
      <div style="display:flex;align-items:flex-end;gap:4px;height:${maxH}px;">
        <div style="width:38px;height:${hO}px;background:#596B63;border-radius:3px 3px 0 0;display:flex;align-items:flex-start;justify-content:center;overflow:hidden;" title="Obj: ${cxcObj}%">
          <span style="writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;color:#fff;font-weight:700;padding:3px 0;white-space:nowrap;">${cxcObj}%</span>
        </div>
        <div style="width:38px;height:${hR}px;background:${color};border-radius:3px 3px 0 0;display:flex;align-items:flex-start;justify-content:center;overflow:hidden;" title="Real: ${real}%">
          <span style="writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;color:#fff;font-weight:700;padding:3px 0;white-space:nowrap;">${real}%</span>
        </div>
      </div>
      <span style="font-size:10px;color:var(--text-dim);">${MESES[d.mes-1]}</span>
    </div>`;
  }).join('');
  return `<div style="margin-bottom:16px;">
    <div style="font-size:12px;color:var(--silver);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">${titulo} · Objetivo ${cxcObj}%</div>
    <div style="display:flex;gap:16px;margin-bottom:6px;font-size:11px;">
      <span style="display:flex;align-items:center;gap:4px;"><span style="width:12px;height:12px;background:#596B63;border-radius:2px;display:inline-block;"></span>Objetivo</span>
      <span style="display:flex;align-items:center;gap:4px;"><span style="width:12px;height:12px;background:var(--neon);border-radius:2px;display:inline-block;"></span>Real</span>
    </div>
    <div style="display:flex;gap:8px;align-items:flex-end;overflow-x:auto;padding-bottom:4px;">${bars}</div>
  </div>`;
}

function okrGraficaDso(titulo, kpis, obj) {
  const dsoObj = obj.dso_obj_dias || 60;
  const datos = kpis.filter(k => k.dso_real_dias !== null && k.dso_real_dias !== undefined);
  if (!datos.length) return `<div style="color:var(--text-dim);font-size:12px;margin-bottom:12px;">${titulo}: sin datos ingresados aún.</div>`;
  const maxV = Math.max(...datos.map(d => d.dso_real_dias), dsoObj, 1);
  const maxH = 180;
  let bars = datos.map(d => {
    const real = d.dso_real_dias;
    const hR = Math.max(30, Math.round((real/maxV)*maxH));
    const hO = Math.max(30, Math.round((dsoObj/maxV)*maxH));
    const color = real <= dsoObj ? '#4ade80' : '#ff6b6b';
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;min-width:90px;">
      <div style="display:flex;align-items:flex-end;gap:4px;height:${maxH}px;">
        <div style="width:38px;height:${hO}px;background:#596B63;border-radius:3px 3px 0 0;display:flex;align-items:flex-start;justify-content:center;overflow:hidden;" title="Obj: ${dsoObj}d">
          <span style="writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;color:#fff;font-weight:700;padding:3px 0;white-space:nowrap;">${dsoObj}d</span>
        </div>
        <div style="width:38px;height:${hR}px;background:${color};border-radius:3px 3px 0 0;display:flex;align-items:flex-start;justify-content:center;overflow:hidden;" title="Real: ${real}d">
          <span style="writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;color:#fff;font-weight:700;padding:3px 0;white-space:nowrap;">${real}d</span>
        </div>
      </div>
      <span style="font-size:10px;color:var(--text-dim);">${MESES[d.mes-1]}</span>
    </div>`;
  }).join('');
  return `<div style="margin-bottom:16px;">
    <div style="font-size:12px;color:var(--silver);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">${titulo} · Objetivo ${dsoObj} días</div>
    <div style="display:flex;gap:8px;align-items:flex-end;overflow-x:auto;padding-bottom:4px;">${bars}</div>
  </div>`;
}

function okrTablaKam(crec, pres) {
  const porKam = crec.ok ? (crec.por_kam || []) : [];
  const porKamPres = pres.ok ? (pres.por_kam || []) : [];
  let html = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px;margin-top:16px;">`;
  html += `<div><h3 style="font-size:12px;color:var(--silver);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">Cumplimiento por KAM</h3><table data-no-sort><tr><th>KAM</th><th class="num">Facturado</th><th class="num">Presupuesto</th><th class="num">% Cumpl</th></tr>`;
  porKamPres.forEach(k => {
    const pct = k.presupuesto ? Math.round(((k.facturado||0)/k.presupuesto)*100) : null;
    const color = pct===null?'var(--text-dim)':pct>=100?'#4ade80':pct>=80?'#ff9f43':'#ff6b6b';
    html += `<tr><td>${esc(titleCase(k.vendedor))}</td><td class="num money" data-val="${k.facturado||0}">${money(k.facturado||0)}</td><td class="num money" data-val="${k.presupuesto||0}">${money(k.presupuesto||0)}</td><td class="num" data-val="${pct||0}" style="color:${color};font-weight:700;">${pct!==null?pct+'%':'—'}</td></tr>`;
  });
  html += `</table></div>`;
  html += `<div><h3 style="font-size:12px;color:var(--silver);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;">Crecimiento por KAM</h3><table data-no-sort><tr><th>KAM</th><th class="num">${ANIO-1}</th><th class="num">${ANIO}</th><th class="num">Δ%</th></tr>`;
  porKam.sort((a,b)=>b.crecimiento_pesos-a.crecimiento_pesos).forEach(k => {
    const color = k.crecimiento_pct>=0?'#4ade80':'#ff6b6b';
    const pct = Math.round(Number(k.crecimiento_pct));
    html += `<tr><td>${esc(titleCase(k.kam_norm))}</td><td class="num money" data-val="${k.v2025}">${money(k.v2025)}</td><td class="num money" data-val="${k.v2026}">${money(k.v2026)}</td><td class="num" data-val="${pct}" style="color:${color};font-weight:700;">${pct>=0?'+':''}${pct}%</td></tr>`;
  });
  html += `</table></div></div>`;
  return html;
}

function okrTablaEditable(kpis, mesActual) {
  const mesesDisp = Array.from({ length: mesActual }, (_, i) => i + 1);
  const kpiMap = {};
  kpis.forEach(k => { kpiMap[k.mes] = k; });
  let html = `<div class="card"><h2>📝 Ingresar / Editar KPIs mensuales</h2>
  <p style="font-size:12px;color:var(--text-dim);margin-bottom:12px;">Completa los datos reales de cada mes. Los campos vacíos no sobreescriben valores existentes.</p>
  <div style="overflow-x:auto;"><table data-no-sort style="min-width:700px;">
    <tr><th>Mes</th><th class="num">EBITDA Dir Real $</th><th class="num">EBITDA Dir Obj $</th><th class="num">EBITDA Neto Real $</th><th class="num">EBITDA Neto Obj $</th><th class="num">CXC %</th><th class="num">DSO días</th><th></th></tr>`;
  mesesDisp.forEach(m => {
    const k = kpiMap[m] || {};
    const inp = (field, val, placeholder) =>
      `<input type="number" data-field="${field}" value="${val!==null&&val!==undefined?val:''}" placeholder="${placeholder}" style="width:90px;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;padding:3px 5px;font-family:inherit;font-size:11px;">`;
    html += `<tr class="okr-row" data-mes="${m}">
      <td><b>${MESES[m-1]}</b></td>
      <td class="num">${inp('ebitda_directo_real', k.ebitda_directo_real, 'Real $')}</td>
      <td class="num">${inp('ebitda_directo_obj_pesos', k.ebitda_directo_obj_pesos, 'Obj $')}</td>
      <td class="num">${inp('ebitda_neto_real', k.ebitda_neto_real, 'Real $')}</td>
      <td class="num">${inp('ebitda_neto_obj_pesos', k.ebitda_neto_obj_pesos, 'Obj $')}</td>
      <td class="num">${inp('cxc_real_pct', k.cxc_real_pct, 'Ej: 5.43')}</td>
      <td class="num">${inp('dso_real_dias', k.dso_real_dias, 'Días')}</td>
      <td><button class="btn-okr-guardar" data-mes="${m}" style="width:auto;padding:5px 10px;font-size:11px;">Guardar</button></td>
    </tr>`;
  });
  html += `</table></div></div>`;
  return html;
}


async function loadEjecutivo() {
  poblarSelectMeses();
  loadTopKam();
  loadTopAliados();
  const el = document.getElementById('ejecutivo-contenido');
  el.innerHTML = '<div class="loading">Cargando KPI...</div>';

  const mesDesde = parseInt(document.getElementById('mesDesde').value) || 1;
  const mesHasta = parseInt(document.getElementById('mesHasta').value) || 7;

  const [kpi, resumen, cumplPeriodo] = await Promise.all([
    rpc('dash_kpi_ejecutivo', { p_token: TOKEN }),
    rpc('dash_resumen_cartera', { p_token: TOKEN, p_mes_desde: mesDesde, p_mes_hasta: mesHasta }),
    rpc('dash_cumplimiento_periodo', { p_token: TOKEN, p_mes_desde: mesDesde, p_mes_hasta: mesHasta })
  ]);
  if (!kpi.ok) { el.innerHTML = '<div class="loading">Sesión expirada, vuelve a entrar.</div>'; return; }

  // Totales de las tarjetas se recalculan sobre el periodo filtrado (mesDesde-mesHasta),
  // no sobre el año completo — usando el desglose mensual que ya trae dash_kpi_ejecutivo.
  const porMesKpi = kpi.por_mes || [];
  const totalReal = porMesKpi.filter(m => m.mes >= mesDesde && m.mes <= mesHasta).reduce((s,m) => s + (m.venta_real||0), 0);
  const totalPpto = porMesKpi.filter(m => m.mes >= mesDesde && m.mes <= mesHasta).reduce((s,m) => s + (m.presupuesto||0), 0);
  const cumplPct = totalPpto ? Math.round((totalReal/totalPpto)*100) : 0;

  let html = `<div class="kpis">
    <div class="kpi"><div class="label">Presupuesto anual AFL</div><div class="value">${money(totalPpto)}</div></div>
    <div class="kpi"><div class="label">Venta acumulada ${ANIO}</div><div class="value">${money(totalReal)}</div></div>
    <div class="kpi"><div class="label">Cumplimiento</div><div class="value">${cumplPct}%</div></div>
    <div class="kpi"><div class="label">% Crecimiento vs ${ANIO-1}</div><div class="value" style="color:${(resumen.pct_crecimiento_2025||0)>=0?'#4ade80':'#ff6b6b'};">${resumen.pct_crecimiento_2025>=0?'+':''}${resumen.pct_crecimiento_2025||0}%</div></div>

    <div class="kpi"><div class="label">% Aliados Tipo A</div><div class="value">${resumen.pct_aliados_tipo_a||0}%</div></div>
    <div class="kpi"><div class="label">Clientes activos 90d</div><div class="value">${resumen.clientes_activos_90d||0} / ${resumen.clientes_totales_2026||0}</div></div>
  </div>`;

  // Cuadro de cumplimiento por KAM en el periodo seleccionado, semaforizado
  html += `<div class="card"><h2>Cumplimiento por KAM · ${MESES[mesDesde-1]} a ${MESES[mesHasta-1]} ${ANIO}</h2>
    <table><tr><th>KAM</th><th class="num">Facturado</th><th class="num">Debería llevar</th><th class="num">Faltante</th><th class="num">% Cumplimiento</th></tr>`;
  (cumplPeriodo.data || []).forEach(k => {
    const pct = k.presupuesto_periodo ? Math.round((k.venta_real / k.presupuesto_periodo) * 100) : 0;
    const faltante = (k.venta_real || 0) - (k.presupuesto_periodo || 0);
    let color = '#ff6b6b';
    if (pct >= 100) color = '#4ade80';
    else if (pct >= 80) color = '#ff9f43';
    const colorFalt = faltante >= 0 ? '#4ade80' : '#ff6b6b';
    html += `<tr><td>${esc(titleCase(k.vendedor))}</td><td class="num money">${money(k.venta_real)}</td><td class="num money">${money(k.presupuesto_periodo)}</td><td class="num money" data-val="${faltante}" style="color:${colorFalt};font-weight:700;">${faltante>=0?'+':''}${money(faltante)}</td><td class="num" data-val="${pct}" style="color:${color};font-weight:700;">${pct}%</td></tr>`;
  });
  {
    const totReal = (cumplPeriodo.data||[]).reduce((s,k)=>s+(k.venta_real||0),0);
    const totPpto = (cumplPeriodo.data||[]).reduce((s,k)=>s+(k.presupuesto_periodo||0),0);
    const totPct = totPpto ? Math.round((totReal/totPpto)*100) : 0;
    const totFalt = totReal - totPpto;
    const colorF = totFalt>=0?'#4ade80':'#ff6b6b';
    let color = totPct>=100?'#4ade80':(totPct>=80?'#ff9f43':'#ff6b6b');
    html += `<tr class="fila-total"><td>TOTAL</td><td class="num money">${money(totReal)}</td><td class="num money">${money(totPpto)}</td><td class="num money" data-val="${totFalt}" style="color:${colorF};">${totFalt>=0?'+':''}${money(totFalt)}</td><td class="num" data-val="${totPct}" style="color:${color};">${totPct}%</td></tr>`;
  }
  html += '</table></div>';

  html += '<div class="card"><h2>Venta real vs presupuesto por mes</h2><table><tr><th>Mes</th><th class="num">Real</th><th class="num">Presupuesto</th><th class="num">Faltante</th><th class="num">%</th></tr>';
  (kpi.por_mes || []).forEach(m => {
    const pct = m.presupuesto ? Math.round((m.venta_real/m.presupuesto)*100) : 0;
    const faltante = (m.venta_real||0) - (m.presupuesto||0);
    const colorFalt = faltante >= 0 ? '#4ade80' : '#ff6b6b';
    let colorPct = '#ff6b6b';
    if (pct >= 100) colorPct = '#4ade80';
    else if (pct >= 80) colorPct = '#ff9f43';
    html += `<tr><td>${MESES[m.mes-1]}</td><td class="num money">${money(m.venta_real)}</td><td class="num money">${money(m.presupuesto)}</td><td class="num money" data-val="${faltante}" style="color:${colorFalt};font-weight:700;">${faltante>=0?'+':''}${money(faltante)}</td><td class="num" data-val="${pct}" style="color:${colorPct};font-weight:700;">${pct}%</td></tr>`;
  });
  {
    const totReal = (kpi.por_mes||[]).reduce((s,m)=>s+(m.venta_real||0),0);
    const totPpto = (kpi.por_mes||[]).reduce((s,m)=>s+(m.presupuesto||0),0);
    const totPct = totPpto ? Math.round((totReal/totPpto)*100) : 0;
    const totFalt = totReal - totPpto;
    const colorF = totFalt>=0?'#4ade80':'#ff6b6b';
    let colorPct = totPct>=100?'#4ade80':(totPct>=80?'#ff9f43':'#ff6b6b');
    html += `<tr class="fila-total"><td>TOTAL</td><td class="num money">${money(totReal)}</td><td class="num money">${money(totPpto)}</td><td class="num money" data-val="${totFalt}" style="color:${colorF};">${totFalt>=0?'+':''}${money(totFalt)}</td><td class="num" data-val="${totPct}" style="color:${colorPct};">${totPct}%</td></tr>`;
  }
  html += '</table></div>';

  // Crecimiento año contra año — con filtro de mes
  const crec = await rpc('dash_crecimiento_anual', { p_token: TOKEN, p_mes_desde: mesDesde, p_mes_hasta: mesHasta });
  if (crec.ok) {
    const anios = crec.por_anio || [];
    const anio2026 = anios.find(a => a.anio === ANIO);

    // 1. Crecimiento por KAM
    html += `<div class="card"><h2>Crecimiento por KAM (${MESES[mesDesde-1]}-${MESES[mesHasta-1]} ${ANIO-1} vs ${ANIO})</h2><table><tr><th>KAM</th><th class="num">${ANIO-1}</th><th class="num">${ANIO}</th><th class="num">Δ $</th><th class="num">Δ %</th></tr>`;
    (crec.por_kam || []).sort((a,b) => b.crecimiento_pesos - a.crecimiento_pesos).forEach(k => {
      const color = k.crecimiento_pct >= 0 ? '#4ade80' : '#ff6b6b';
      const pct = Math.round(Number(k.crecimiento_pct));
      html += `<tr><td>${titleCase(k.kam_norm)}</td><td class="num money" data-val="${k.v2025}">${money(k.v2025)}</td><td class="num money" data-val="${k.v2026}">${money(k.v2026)}</td><td class="num money" data-val="${k.crecimiento_pesos}" style="color:${color};">${k.crecimiento_pesos>=0?'+':''}${money(k.crecimiento_pesos)}</td><td class="num" data-val="${pct}" style="color:${color};font-weight:700;">${pct>=0?'+':''}${pct}%</td></tr>`;
    });
    {
      const totV25 = (crec.por_kam||[]).reduce((s,k)=>s+(k.v2025||0),0);
      const totV26 = (crec.por_kam||[]).reduce((s,k)=>s+(k.v2026||0),0);
      const totPesos = totV26 - totV25;
      const totPct = totV25 ? Math.round((totPesos/totV25)*100) : 0;
      const color = totPct>=0?'#4ade80':'#ff6b6b';
      html += `<tr class="fila-total"><td>TOTAL</td><td class="num money">${money(totV25)}</td><td class="num money">${money(totV26)}</td><td class="num money" data-val="${totPesos}" style="color:${color};">${totPesos>=0?'+':''}${money(totPesos)}</td><td class="num" data-val="${totPct}" style="color:${color};">${totPct>=0?'+':''}${totPct}%</td></tr>`;
    }
    html += '</table></div>';

    // 2. Venta acumulada por año
    html += `<div class="card"><h2>Facturado acumulado ${MESES[mesDesde-1]}-${MESES[mesHasta-1]} por año</h2><table><tr><th>Año</th><th class="num">Facturado</th><th class="num">% vs. año anterior</th><th class="num">% vs. ${ANIO}</th></tr>`;
    anios.forEach((a, i) => {
      const prev = anios[i-1];
      const vsAnterior = prev ? Math.round(((a.venta - prev.venta) / prev.venta) * 100) : null;
      const vs2026 = (anio2026 && a.anio !== ANIO) ? Math.round(((anio2026.venta - a.venta) / a.venta) * 100) : null;
      const colorAnterior = vsAnterior === null ? 'var(--text-dim)' : (vsAnterior >= 0 ? '#4ade80' : '#ff6b6b');
      const colorVs2026 = vs2026 === null ? 'var(--text-dim)' : (vs2026 >= 0 ? '#4ade80' : '#ff6b6b');
      html += `<tr><td>${a.anio}</td><td class="num money">${money(a.venta)}</td>
        <td class="num" data-val="${vsAnterior??0}" style="color:${colorAnterior};font-weight:700;">${vsAnterior===null?'—':(vsAnterior>=0?'+':'')+vsAnterior+'%'}</td>
        <td class="num" data-val="${vs2026??0}" style="color:${colorVs2026};font-weight:700;">${vs2026===null?'—':(vs2026>=0?'+':'')+vs2026+'%'}</td></tr>`;
    });
    html += '</table></div>';

    // 3. Facturado por mes 2023-2026
    const porMesAnio = crec.por_mes_anio || [];
    if (porMesAnio.length) {
      const ys = []; for (let y = 2023; y <= ANIO; y++) ys.push(y);
      html += `<div class="card"><h2>Facturado por mes · 2023 – ${ANIO}</h2><table data-no-sort><tr><th>Mes</th>${ys.map(y => `<th class="num">${y}</th>`).join('')}</tr>`;
      const MESES_TODOS = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
      const tots = {}; ys.forEach(y => tots[y] = 0);
      porMesAnio.forEach(m => {
        ys.forEach(y => { tots[y] += m['v' + y] || 0; });
        html += `<tr><td>${MESES_TODOS[(m.mes_num||m.mes)-1]}</td>${ys.map(y => `<td class="num money">${m['v' + y] ? money(m['v' + y]) : '—'}</td>`).join('')}</tr>`;
      });
      html += `<tr class="fila-total"><td>TOTAL</td>${ys.map(y => `<td class="num money">${money(tots[y])}</td>`).join('')}</tr>`;
      html += '</table></div>';
    }
  }

  el.innerHTML = html;
  habilitarOrdenTablas(el);
  autoFitKpis();
}

document.getElementById('btnFiltrar').addEventListener('click', loadEjecutivo);

let OP_KAM = [];
let OP_FILTRO_INICIALIZADO = false;

async function poblarFiltroOportunidades() {
  const r = await rpc('dash_ticket_promedio', { p_token: TOKEN }); // reutiliza lista de KAM
  const kams = (r.filtros && r.filtros.kams || []).sort();
  const opciones = kams.map(k => ({ value: k, label: titleCase(k) }));
  document.getElementById('opKam-holder').innerHTML = renderMultiSelect('opKam', opciones, OP_KAM, 'Todos los KAM');
  activarMultiSelect('opKam', (vals) => {
    OP_KAM = vals;
    loadTab(document.querySelector('#sub-oportunidades .tab.active').dataset.subtab);
  });
  if (ROL === 'colaborador') {
    const wrap = document.getElementById('ms-wrap-opKam');
    if (wrap) wrap.style.display = 'none';
  }
  OP_FILTRO_INICIALIZADO = true;
}

async function loadGapDiscos() {
  await poblarFiltroOportunidades();
  const el = document.getElementById('view-gapdiscos');
  el.innerHTML = '<div class="loading">Cargando gap de discos...</div>';
  const r = await rpc('dash_gap_discos', { p_token: TOKEN, p_kam: (OP_KAM&&OP_KAM.length)?OP_KAM:null });
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }
  let html = renderBarraFiltros([{ id: 'opkam', label: 'KAM', valor: OP_KAM, etiquetaDe: v => titleCase(v) }]);
  html += '<div class="card"><h2>Clientes con gap de discos (últimos 90 días, por sucursal) — meta: 3 juegos pastas : 1 juego discos</h2><table><tr><th>Cliente</th><th>Sucursal</th><th>Vendedor</th><th>Ciudad</th><th class="num">Pastas (unid.)</th><th class="num">Discos (unid.)</th><th class="num">Ratio</th><th class="num">Potencial/mes</th></tr>';
  (r.data || []).forEach(c => {
    html += `<tr><td>${esc(c.cliente)}</td><td>${esc(c.sucursal_despacho||'')}</td><td>${esc(titleCase(c.vendedor))}</td><td>${esc(c.ciudad||'')}</td><td class="num">${Math.round(c.pastas_unidades)}</td><td class="num">${Math.round(c.discos_unidades)}</td><td class="num" data-val="${Math.round((c.ratio_discos_pastas||0)*100)}">${Math.round((c.ratio_discos_pastas||0)*100)}%</td><td class="num money">${money(c.potencial_mes)}</td></tr>`;
  });
  html += '</table></div>';
  el.innerHTML = html;
  habilitarOrdenTablas(el);
  activarBarraFiltros(el, { opkam: (v) => { OP_KAM = (OP_KAM||[]).filter(x=>x!==v); poblarFiltroOportunidades(); loadTab(document.querySelector('#sub-oportunidades .tab.active').dataset.subtab); } });
}

async function loadGapLiquidos() {
  await poblarFiltroOportunidades();
  const el = document.getElementById('view-gapliquidos');
  el.innerHTML = '<div class="loading">Cargando gap de líquidos...</div>';
  const r = await rpc('dash_gap_liquidos', { p_token: TOKEN, p_kam: (OP_KAM&&OP_KAM.length)?OP_KAM:null });
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }
  let html = renderBarraFiltros([{ id: 'opkam', label: 'KAM', valor: OP_KAM, etiquetaDe: v => titleCase(v) }]);
  html += '<div class="card"><h2>Clientes con gap de líquido de frenos (últimos 90 días, por sucursal) — meta: 1 juego pastas : 0.5 unid. líquido</h2><table><tr><th>Cliente</th><th>Sucursal</th><th>Vendedor</th><th>Ciudad</th><th class="num">Pastas (unid.)</th><th class="num">Líquidos (unid.)</th><th class="num">Ratio</th><th class="num">Potencial/mes</th></tr>';
  (r.data || []).forEach(c => {
    html += `<tr><td>${esc(c.cliente)}</td><td>${esc(c.sucursal_despacho||'')}</td><td>${esc(titleCase(c.vendedor))}</td><td>${esc(c.ciudad||'')}</td><td class="num">${Math.round(c.pastas_unidades)}</td><td class="num">${Math.round(c.unidades_liquido)}</td><td class="num" data-val="${Math.round((c.ratio||0)*100)}">${Math.round((c.ratio||0)*100)}%</td><td class="num money">${money(c.potencial_mes)}</td></tr>`;
  });
  html += '</table></div>';
  el.innerHTML = html;
  habilitarOrdenTablas(el);
  activarBarraFiltros(el, { opkam: (v) => { OP_KAM = (OP_KAM||[]).filter(x=>x!==v); poblarFiltroOportunidades(); loadTab(document.querySelector('#sub-oportunidades .tab.active').dataset.subtab); } });
}

async function loadGapCilindros() {
  await poblarFiltroOportunidades();
  const el = document.getElementById('view-gapcilindros');
  el.innerHTML = '<div class="loading">Cargando gap de cilindros...</div>';
  const r = await rpc('dash_gap_cilindros', { p_token: TOKEN, p_kam: (OP_KAM&&OP_KAM.length)?OP_KAM:null });
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }
  let html = renderBarraFiltros([{ id: 'opkam', label: 'KAM', valor: OP_KAM, etiquetaDe: v => titleCase(v) }]);
  html += '<div class="card"><h2>Clientes con gap de cilindros (últimos 180 días, por sucursal) — meta: 1 juego zapatas : 0.3 unid. cilindros</h2><table><tr><th>Cliente</th><th>Sucursal</th><th>Vendedor</th><th>Ciudad</th><th class="num">Zapatas (unid.)</th><th class="num">Cilindros (unid.)</th><th class="num">Ratio</th><th class="num">Potencial/mes</th></tr>';
  (r.data || []).forEach(c => {
    html += `<tr><td>${esc(c.cliente)}</td><td>${esc(c.sucursal_despacho||'')}</td><td>${esc(titleCase(c.vendedor))}</td><td>${esc(c.ciudad||'')}</td><td class="num">${Math.round(c.zapatas_unidades)}</td><td class="num">${Math.round(c.unidades_cilindros)}</td><td class="num" data-val="${Math.round((c.ratio||0)*100)}">${Math.round((c.ratio||0)*100)}%</td><td class="num money">${money(c.potencial_mes)}</td></tr>`;
  });
  html += '</table></div>';
  el.innerHTML = html;
  habilitarOrdenTablas(el);
  activarBarraFiltros(el, { opkam: (v) => { OP_KAM = (OP_KAM||[]).filter(x=>x!==v); poblarFiltroOportunidades(); loadTab(document.querySelector('#sub-oportunidades .tab.active').dataset.subtab); } });
}

let TIPOA_FILTROS_HTML_LISTO = false;
let TA_KAM = [];
let TA_CLIENTE = [];
let TA_SUCURSAL = [];
let TA_MES = [];
let TIPOA_CLIENTE_SEL = [];

function barrasHorizontales(items, labelKey, valueKey, colorHex, claseClick, seleccionActual) {
  const maxV = Math.max(...items.map(i => i[valueKey]), 1);
  const totalGrupo = items.reduce((s,i) => s + (i[valueKey]||0), 0);
  const filaAltura = 26;
  let filas = '';
  items.forEach((it) => {
    const anchoBarra = Math.max(2, (it[valueKey] / maxV) * 62);
    const pct = totalGrupo ? Math.round((it[valueKey]/totalGrupo)*1000)/10 : 0;
    const activo = Array.isArray(seleccionActual) ? seleccionActual.includes(it[labelKey]) : seleccionActual === it[labelKey];
    filas += `<div class="${claseClick}" data-key="${esc(it[labelKey]||'')}" style="display:flex;align-items:center;gap:6px;height:${filaAltura}px;cursor:pointer;padding:0 4px;border-radius:4px;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}">
      <div style="width:130px;font-size:11px;color:${activo?'var(--neon)':'var(--text)'};font-weight:${activo?'700':'400'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex-shrink:0;" title="${esc(it[labelKey]||'')}">${esc(it[labelKey]||'')}</div>
      <div style="flex:1;background:#333630;border-radius:3px;height:14px;position:relative;">
        <div style="width:${anchoBarra}%;height:100%;background:${colorHex};border-radius:3px;"></div>
      </div>
      <div style="width:130px;font-size:11px;color:var(--text-dim);text-align:right;flex-shrink:0;">${money(it[valueKey])} <span style="color:var(--neon);">(${pct}%)</span></div>
    </div>`;
  });
  return `<div>${filas}</div>`;
}

async function cargarTipoAExtra(data, kam, cliente, sucursal) {
  const el = document.getElementById('tipoa-graficas');
  el.innerHTML = '<div class="loading">Cargando gráficas...</div>';
  TIPOA_CLIENTE_SEL = [];

  renderTipoAGraficas(data);

  const paramsBase = { p_token: TOKEN, p_kam: (kam&&kam.length)?kam:null, p_cliente: (cliente&&cliente.length)?cliente:null, p_sucursal: (sucursal&&sucursal.length)?sucursal:null };
  const [r, rCliente] = await Promise.all([
    rpc('dash_top_tipo_a_comparativo', paramsBase),
    rpc('dash_top_tipo_a_comparativo_cliente', paramsBase)
  ]);

  const tablaCard = document.getElementById('tipoa-tabla-comparativa');
  if (r.ok && tablaCard) {
    const rows = r.data || [];
    const totalGrupo2026 = rows.reduce((s,c) => s + (c.venta2026||0), 0);
    let html = `<h2>Comparativo Ene-${MESES[r.mes_corte-1]} ${ANIO-1} vs ${ANIO} por sucursal</h2><table><tr><th>Sucursal</th><th class="num">Venta ${ANIO-1}</th><th class="num">Venta ${ANIO}</th><th class="num">% del total ${ANIO}</th><th class="num">Diferencia $</th><th class="num">Crecimiento %</th></tr>`;
    rows.forEach(c => {
      const color = (c.crecimiento_pct===null) ? 'var(--text-dim)' : (c.crecimiento_pct>=0 ? '#4ade80' : '#ff6b6b');
      const pctTxt = c.crecimiento_pct===null ? 'Nuevo' : (c.crecimiento_pct>=0?'+':'') + c.crecimiento_pct + '%';
      const pctGrupo = totalGrupo2026 ? Math.round(((c.venta2026||0)/totalGrupo2026)*1000)/10 : 0;
      html += `<tr><td>${esc(c.sucursal_despacho)}</td><td class="num money">${money(c.venta2025)}</td><td class="num money">${money(c.venta2026)}</td><td class="num" data-val="${pctGrupo}">${pctGrupo}%</td><td class="num money" style="color:${color};">${c.diferencia>=0?'+':''}${money(c.diferencia)}</td><td class="num" data-val="${c.crecimiento_pct??0}" style="color:${color};font-weight:700;">${pctTxt}</td></tr>`;
    });
    html += '</table>';
    tablaCard.innerHTML = html;
    habilitarOrdenTablas(tablaCard);
  } else if (tablaCard) {
    tablaCard.innerHTML = `<h2>Comparativo ${ANIO-1} vs ${ANIO} por sucursal</h2><p style="color:var(--text-dim);font-size:12px;">No se pudo cargar la comparación.</p>`;
  }

  const tablaClienteCard = document.getElementById('tipoa-tabla-comparativa-cliente');
  if (rCliente.ok && tablaClienteCard) {
    const rows = rCliente.data || [];
    const totalGrupo2026 = rows.reduce((s,c) => s + (c.venta2026||0), 0);
    let html = `<h2>Comparativo Ene-${MESES[rCliente.mes_corte-1]} ${ANIO-1} vs ${ANIO} por razón social</h2><table><tr><th>Cliente</th><th class="num">Venta ${ANIO-1}</th><th class="num">Venta ${ANIO}</th><th class="num">% del total ${ANIO}</th><th class="num">Diferencia $</th><th class="num">Crecimiento %</th></tr>`;
    rows.forEach(c => {
      const color = (c.crecimiento_pct===null) ? 'var(--text-dim)' : (c.crecimiento_pct>=0 ? '#4ade80' : '#ff6b6b');
      const pctTxt = c.crecimiento_pct===null ? 'Nuevo' : (c.crecimiento_pct>=0?'+':'') + c.crecimiento_pct + '%';
      const pctGrupo = totalGrupo2026 ? Math.round(((c.venta2026||0)/totalGrupo2026)*1000)/10 : 0;
      html += `<tr><td>${esc(c.cliente)}</td><td class="num money">${money(c.venta2025)}</td><td class="num money">${money(c.venta2026)}</td><td class="num" data-val="${pctGrupo}">${pctGrupo}%</td><td class="num money" style="color:${color};">${c.diferencia>=0?'+':''}${money(c.diferencia)}</td><td class="num" data-val="${c.crecimiento_pct??0}" style="color:${color};font-weight:700;">${pctTxt}</td></tr>`;
    });
    html += '</table>';
    tablaClienteCard.innerHTML = html;
    habilitarOrdenTablas(tablaClienteCard);
  } else if (tablaClienteCard) {
    tablaClienteCard.innerHTML = `<h2>Comparativo ${ANIO-1} vs ${ANIO} por razón social</h2><p style="color:var(--text-dim);font-size:12px;">No se pudo cargar la comparación.</p>`;
  }
}

function renderTipoAGraficas(data) {
  const el = document.getElementById('tipoa-graficas');

  const porCliente = {};
  data.forEach(c => { porCliente[c.cliente] = (porCliente[c.cliente]||0) + (c.total||0); });
  const clientesOrdenados = Object.keys(porCliente).map(k => ({ cliente: k, total: porCliente[k] })).sort((a,b) => b.total - a.total);

  const dataSucursales = (TIPOA_CLIENTE_SEL && TIPOA_CLIENTE_SEL.length) ? data.filter(c => TIPOA_CLIENTE_SEL.includes(c.cliente)) : data;
  const sucursalesOrdenadas = dataSucursales.slice().sort((a,b) => (b.total||0) - (a.total||0));

  const html = renderBarraFiltros([{ id: 'cliente', label: 'Cliente', valor: TIPOA_CLIENTE_SEL }]) +
  `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px;margin-bottom:16px;">
    <div class="card"><h2>Razón Social vs Total ${ANIO} (clic para filtrar, varios a la vez)</h2>${barrasHorizontales(clientesOrdenados, 'cliente', 'total', '#F1FE34', 'ta-bar-cliente', TIPOA_CLIENTE_SEL)}</div>
    <div class="card"><h2>Sucursal vs Total ${ANIO} ${(TIPOA_CLIENTE_SEL&&TIPOA_CLIENTE_SEL.length) ? '— ' + TIPOA_CLIENTE_SEL.map(c=>esc(c)).join(', ') : ''}</h2>${barrasHorizontales(sucursalesOrdenadas, 'sucursal_despacho', 'total', '#ff9f43', '')}</div>
  </div>
  <div class="card" id="tipoa-tabla-comparativa"><div class="loading">Cargando comparativo...</div></div>
  <div class="card" id="tipoa-tabla-comparativa-cliente"><div class="loading">Cargando comparativo...</div></div>`;

  el.innerHTML = html;

  el.querySelectorAll('.ta-bar-cliente').forEach(row => {
    row.addEventListener('click', () => {
      const actuales = TIPOA_CLIENTE_SEL || [];
      TIPOA_CLIENTE_SEL = actuales.includes(row.dataset.key) ? actuales.filter(v=>v!==row.dataset.key) : [...actuales, row.dataset.key];
      renderTipoAGraficas(data);
    });
  });
  activarBarraFiltros(el, { cliente: (v) => { TIPOA_CLIENTE_SEL = (TIPOA_CLIENTE_SEL||[]).filter(x=>x!==v); renderTipoAGraficas(data); } }, () => { TIPOA_CLIENTE_SEL = []; renderTipoAGraficas(data); });
}

async function loadTipoA(kam, cliente, sucursal, mes) {
  const el = document.getElementById('view-tipoa');
  if (!TIPOA_FILTROS_HTML_LISTO) el.innerHTML = '<div class="loading">Cargando aliados tipo A...</div>';
  TA_KAM = kam !== undefined ? kam : TA_KAM;
  TA_CLIENTE = cliente !== undefined ? cliente : TA_CLIENTE;
  TA_SUCURSAL = sucursal !== undefined ? sucursal : TA_SUCURSAL;
  TA_MES = mes !== undefined ? mes : TA_MES;

  const r = await rpc('dash_top_tipo_a', {
    p_token: TOKEN,
    p_kam: (TA_KAM && TA_KAM.length) ? TA_KAM : null,
    p_cliente: (TA_CLIENTE && TA_CLIENTE.length) ? TA_CLIENTE : null,
    p_sucursal: (TA_SUCURSAL && TA_SUCURSAL.length) ? TA_SUCURSAL : null,
    p_mes: (TA_MES && TA_MES.length) ? TA_MES.map(m=>parseInt(m)) : null
  });
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }

  const data = r.data || [];
  const total = data.reduce((s,c) => s + (c.total||0), 0);

  const fFiltros = r.filtros || {};
  const opcionesMeses = MESES.slice(0, mesMaxAnio()).map((m,i) => ({ value: String(i+1), label: m }));
  const opcionesKam = (fFiltros.kams||[]).slice().sort().map(k => ({ value: k, label: titleCase(k) }));
  const opcionesCliente = (fFiltros.clientes||[]).slice().sort().map(c => ({ value: c, label: titleCase(c) }));
  const opcionesSucursal = (fFiltros.sucursales||[]).slice().sort().map(s => ({ value: s, label: s }));

  TIPOA_FILTROS_HTML_LISTO = true;
  let html = `<div class="card card-filtros" style="padding:12px 20px;margin-bottom:16px;display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
    ${renderMultiSelect('taMes', opcionesMeses, TA_MES, 'Todos los meses')}
    <div id="ms-wrap-taKam-holder">${renderMultiSelect('taKam', opcionesKam, TA_KAM, 'Todos los KAM')}</div>
    ${renderMultiSelect('taCliente', opcionesCliente, TA_CLIENTE, 'Todos los clientes')}
    ${renderMultiSelect('taSucursal', opcionesSucursal, TA_SUCURSAL, 'Todas las sucursales')}
  </div>`;

  html += renderBarraFiltros([
    { id: 'mes', label: 'Mes', valor: TA_MES, etiquetaDe: v => MESES[parseInt(v)-1] },
    { id: 'kam', label: 'KAM', valor: TA_KAM, etiquetaDe: v => titleCase(v) },
    { id: 'cliente', label: 'Cliente', valor: TA_CLIENTE, etiquetaDe: v => titleCase(v) },
    { id: 'sucursal', label: 'Sucursal', valor: TA_SUCURSAL }
  ]);

  const tot = r.totales || {};
  const pctTotal = tot.facturacion_total ? Math.round((tot.facturacion_tipo_a/tot.facturacion_total)*1000)/10 : 0;
  html += `<div class="kpis">
    <div class="kpi"><div class="label">Facturación Total</div><div class="value">${money(tot.facturacion_total)}</div></div>
    <div class="kpi"><div class="label">Facturación Aliados Tipo A</div><div class="value">${money(tot.facturacion_tipo_a)}</div></div>
    <div class="kpi"><div class="label">% del Total</div><div class="value" style="color:var(--neon);">${pctTotal}%</div></div>
  </div>`;

  const porCliente = r.por_cliente || [];
  const porClienteMes = r.por_cliente_mes || [];
  const mesesTxList = [...new Set(porClienteMes.map(x => x.mes))];
  const promedioClienteMap = {};
  porCliente.forEach(c => {
    const mesesCliente = {};
    porClienteMes.filter(x => x.cliente === c.cliente).forEach(x => { mesesCliente[x.mes] = x.valor; });
    const conVenta = mesesTxList.filter(m => mesesCliente[m] && mesesCliente[m] > 0);
    promedioClienteMap[c.cliente] = conVenta.length ? conVenta.reduce((s,m)=>s+mesesCliente[m],0)/conVenta.length : 0;
  });
  html += '<div class="card"><h2>Aliados Tipo A por Razón Social (clic para filtrar)</h2><table><tr><th>Razón Social</th><th class="num">Facturado</th><th class="num">Promedio</th><th class="num">Cartera Vencida Total</th><th class="num">% del Total</th></tr>';
  porCliente.forEach(c => {
    // % sobre la facturación TOTAL de la empresa (no sobre el total Tipo A) — así
    // la suma de esta columna da ~57.7%, no 100%.
    const pctC = tot.facturacion_total ? Math.round(((c.total||0)/tot.facturacion_total)*1000)/10 : 0;
    const activo = (TA_CLIENTE||[]).includes(c.cliente);
    html += `<tr class="fila-tipoa-cliente" data-cliente="${(c.cliente||'').replace(/"/g,'&quot;')}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${esc(c.cliente)}</td><td class="num money">${money(c.total)}</td><td class="num money">${money(promedioClienteMap[c.cliente])}</td><td class="num money">${money(c.cartera_vencida)}</td><td class="num" data-val="${pctC}">${pctC}%</td></tr>`;
  });
  const promTotalCliente = Object.values(promedioClienteMap).length ? Object.values(promedioClienteMap).reduce((a,b)=>a+b,0) : 0;
  html += `<tr class="fila-total"><td>TOTAL</td><td class="num money">${money(porCliente.reduce((s,c)=>s+(c.total||0),0))}</td><td class="num money">${money(promTotalCliente)}</td><td class="num money">${money(porCliente.reduce((s,c)=>s+(c.cartera_vencida||0),0))}</td><td class="num" data-val="${pctTotal}">${pctTotal}%</td></tr>`;
  html += '</table></div>';

  const sucMes = r.sucursales_por_mes || [];
  const mesesSucList = [...new Set(sucMes.map(x => x.mes))];
  const promedioSucMap = {};
  data.forEach(d => {
    const mesesSuc = {};
    sucMes.filter(x => x.cliente===d.cliente && x.sucursal_despacho===d.sucursal_despacho && x.vendedor===d.vendedor).forEach(x => { mesesSuc[x.mes] = x.valor; });
    const conVenta = mesesSucList.filter(m => mesesSuc[m] && mesesSuc[m] > 0);
    const clave = d.cliente+'|||'+d.sucursal_despacho+'|||'+d.vendedor;
    promedioSucMap[clave] = conVenta.length ? conVenta.reduce((s,m)=>s+mesesSuc[m],0)/conVenta.length : 0;
  });
  html += '<div class="card"><h2>Aliados Tipo A (lista fija de 9 clientes) — ' + data.length + ' sucursales</h2><table><tr><th>Cliente</th><th>Sucursal</th><th>Vendedor</th><th class="num">Total ' + ANIO + '</th><th class="num">Promedio</th><th class="num">% del total</th></tr>';
  data.forEach(c => {
    const pctFila = total ? Math.round(((c.total||0)/total)*1000)/10 : 0;
    const clave = c.cliente+'|||'+c.sucursal_despacho+'|||'+c.vendedor;
    html += `<tr><td>${esc(c.cliente)}</td><td>${esc(c.sucursal_despacho||'')}</td><td>${esc(titleCase(c.vendedor))}</td><td class="num money">${money(c.total)}</td><td class="num money">${money(promedioSucMap[clave])}</td><td class="num" data-val="${pctFila}">${pctFila}%</td></tr>`;
  });
  html += `<tr class="fila-total"><td colspan="3">TOTAL</td><td class="num money">${money(total)}</td><td class="num money">${money(Object.values(promedioSucMap).reduce((a,b)=>a+b,0))}</td><td class="num">100%</td></tr>`;
  html += '</table></div>';
  html += '<div id="tipoa-graficas"></div>';
  el.innerHTML = html;
  habilitarOrdenTablas(el);
  cargarTipoAExtra(data, TA_KAM, TA_CLIENTE, TA_SUCURSAL);

  activarMultiSelect('taMes', (vals) => loadTipoA(TA_KAM, TA_CLIENTE, TA_SUCURSAL, vals));
  activarMultiSelect('taKam', (vals) => loadTipoA(vals, TA_CLIENTE, TA_SUCURSAL, TA_MES));
  activarMultiSelect('taCliente', (vals) => loadTipoA(TA_KAM, vals, TA_SUCURSAL, TA_MES));
  activarMultiSelect('taSucursal', (vals) => loadTipoA(TA_KAM, TA_CLIENTE, vals, TA_MES));

  el.querySelectorAll('.fila-tipoa-cliente').forEach(fila => {
    fila.addEventListener('click', () => {
      const cli = fila.dataset.cliente;
      const yaSel = (TA_CLIENTE||[]).includes(cli);
      const nuevo = yaSel ? TA_CLIENTE.filter(x=>x!==cli) : [...(TA_CLIENTE||[]), cli];
      loadTipoA(TA_KAM, nuevo, TA_SUCURSAL, TA_MES);
    });
  });

  if (ROL === 'colaborador') {
    const wrap = document.getElementById('ms-wrap-taKam');
    if (wrap) wrap.style.display = 'none';
  }

  activarBarraFiltros(el, {
    mes: (v) => loadTipoA(TA_KAM, TA_CLIENTE, TA_SUCURSAL, (TA_MES||[]).filter(x=>String(x)!==String(v))),
    kam: (v) => loadTipoA((TA_KAM||[]).filter(x=>x!==v), TA_CLIENTE, TA_SUCURSAL, TA_MES),
    cliente: (v) => loadTipoA(TA_KAM, (TA_CLIENTE||[]).filter(x=>x!==v), TA_SUCURSAL, TA_MES),
    sucursal: (v) => loadTipoA(TA_KAM, TA_CLIENTE, (TA_SUCURSAL||[]).filter(x=>x!==v), TA_MES)
  }, () => loadTipoA([], [], [], []));
}
let SEGMENTACION_DATA = [];
let SEGMENTACION_FILTRO = [];
let SEGMENTACION_KAM = [];
let SEGMENTACION_DIAS = ''; // '', 'verde', 'naranja', 'rojo'

function renderSegmentacionTabla() {
  const el = document.getElementById('view-segmentacion');
  const baseData = (SEGMENTACION_KAM && SEGMENTACION_KAM.length) ? SEGMENTACION_DATA.filter(c => SEGMENTACION_KAM.includes(c.vendedor)) : SEGMENTACION_DATA;
  const resumen = {};
  baseData.forEach(c => {
    resumen[c.segmento] = resumen[c.segmento] || { n: 0, total: 0 };
    resumen[c.segmento].n++;
    resumen[c.segmento].total += c.total;
  });

  const kams = [...new Set(SEGMENTACION_DATA.map(c => c.vendedor))].sort();
  const opcionesKam = kams.map(k => ({ value: k, label: titleCase(k) }));
  let html = `<div class="card card-filtros" style="padding:12px 20px;margin-bottom:16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
    <span style="font-size:12px;color:var(--text-dim);">KAM:</span>
    <div id="ms-wrap-segKam-holder">${renderMultiSelect('segKam', opcionesKam, SEGMENTACION_KAM, 'Todos')}</div>
    <span style="font-size:12px;color:var(--text-dim);margin-left:12px;">Días sin comprar:</span>
    <select id="segDias" style="width:auto;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;padding:6px 10px;font-family:inherit;font-size:12px;">
      <option value="">Todos</option>
      <option value="verde" ${SEGMENTACION_DIAS==='verde'?'selected':''}>0-29 días</option>
      <option value="naranja" ${SEGMENTACION_DIAS==='naranja'?'selected':''}>30-59 días</option>
      <option value="rojo" ${SEGMENTACION_DIAS==='rojo'?'selected':''}>60+ días</option>
    </select>
  </div>`;

  html += renderBarraFiltros([
    { id: 'kam', label: 'KAM', valor: SEGMENTACION_KAM, etiquetaDe: v => titleCase(v) },
    { id: 'segmento', label: 'Segmento', valor: SEGMENTACION_FILTRO },
    { id: 'dias', label: 'Días sin comprar', valor: SEGMENTACION_DIAS ? [SEGMENTACION_DIAS] : [], etiquetaDe: v => v==='verde'?'0-29 días':v==='naranja'?'30-59 días':'60+ días' }
  ]);

  const totalGeneral = baseData.reduce((s,c) => s + (c.total||0), 0);

  html += '<div class="kpis">';
  Object.keys(resumen).sort().forEach(seg => {
    const activo = (SEGMENTACION_FILTRO||[]).includes(seg);
    const pctSeg = totalGeneral ? Math.round((resumen[seg].total/totalGeneral)*1000)/10 : 0;
    html += `<div class="kpi seg-card" data-seg="${seg}" style="cursor:pointer;${activo ? 'border-color:var(--neon);border-width:2px;' : ''}">
      <div class="label">${seg}</div><div class="value">${resumen[seg].n}</div><div class="value-sub">${money(resumen[seg].total)}</div><div class="value-sub" style="color:var(--neon);">${pctSeg}% del total</div>
    </div>`;
  });
  html += '</div>';

  let filtrados = (SEGMENTACION_FILTRO && SEGMENTACION_FILTRO.length) ? baseData.filter(c => SEGMENTACION_FILTRO.includes(c.segmento)) : baseData;
  if (SEGMENTACION_DIAS === 'verde') filtrados = filtrados.filter(c => (c.dias_sin_compra||0) <= 29);
  if (SEGMENTACION_DIAS === 'naranja') filtrados = filtrados.filter(c => (c.dias_sin_compra||0) >= 30 && (c.dias_sin_compra||0) <= 59);
  if (SEGMENTACION_DIAS === 'rojo') filtrados = filtrados.filter(c => (c.dias_sin_compra||0) >= 60);
  html += `<div class="card"><h2>Detalle por sucursal</h2>
    <table><tr><th>Cliente</th><th>Sucursal</th><th>Segmento</th><th>Vendedor</th><th>Ciudad</th><th class="num">Total ${ANIO}</th><th class="num">% del total</th><th class="num">Días sin comprar</th></tr>`;
  filtrados.forEach(c => {
    const pctFila = totalGeneral ? Math.round(((c.total||0)/totalGeneral)*1000)/10 : 0;
    const dias = c.dias_sin_compra||0;
    const colorDias = dias >= 60 ? '#ff6b6b' : dias >= 30 ? '#ff9f43' : '#4ade80';
    html += `<tr><td>${esc(c.cliente)}</td><td>${esc(c.sucursal_despacho||'')}</td><td>${c.segmento}</td><td>${esc(titleCase(c.vendedor))}</td><td>${esc(c.ciudad||'')}</td><td class="num money" data-val="${c.total||0}">${money(c.total)}</td><td class="num" data-val="${pctFila}">${pctFila}%</td><td class="num" data-val="${dias}" style="color:${colorDias};font-weight:700;">${dias}</td></tr>`;
  });
  html += '</table></div>';
  el.innerHTML = html;
  habilitarOrdenTablas(el);
  autoFitKpis();

  activarMultiSelect('segKam', (vals) => { SEGMENTACION_KAM = vals; renderSegmentacionTabla(); });
  const selDias = document.getElementById('segDias');
  if (selDias) selDias.addEventListener('change', () => { SEGMENTACION_DIAS = selDias.value; renderSegmentacionTabla(); });
  if (ROL === 'colaborador') {
    const wrap = document.getElementById('ms-wrap-segKam');
    if (wrap) wrap.style.display = 'none';
  }

  el.querySelectorAll('.seg-card').forEach(card => {
    card.addEventListener('click', () => {
      SEGMENTACION_FILTRO = SEGMENTACION_FILTRO || [];
      SEGMENTACION_FILTRO = SEGMENTACION_FILTRO.includes(card.dataset.seg) ? SEGMENTACION_FILTRO.filter(s=>s!==card.dataset.seg) : [...SEGMENTACION_FILTRO, card.dataset.seg];
      renderSegmentacionTabla();
    });
  });
  activarBarraFiltros(el, {
    kam: (v) => { SEGMENTACION_KAM = (SEGMENTACION_KAM||[]).filter(x=>x!==v); renderSegmentacionTabla(); },
    segmento: (v) => { SEGMENTACION_FILTRO = (SEGMENTACION_FILTRO||[]).filter(x=>x!==v); renderSegmentacionTabla(); },
    dias: () => { SEGMENTACION_DIAS = ''; renderSegmentacionTabla(); }
  }, () => { SEGMENTACION_KAM = []; SEGMENTACION_FILTRO = []; SEGMENTACION_DIAS = ''; renderSegmentacionTabla(); });
}

async function loadSegmentacion() {
  const el = document.getElementById('view-segmentacion');
  el.innerHTML = '<div class="loading">Cargando segmentación...</div>';
  const r = await rpc('dash_segmentacion', { p_token: TOKEN });
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }
  SEGMENTACION_DATA = r.data || [];
  renderSegmentacionTabla();
}

const MESES_DISPONIBLES = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
function optMeses(mesSel) {
  const mesActualReal = mesMaxAnio();
  let out = `<option value="">Todos los meses</option>`;
  for (let m = 1; m <= mesActualReal; m++) out += `<option value="${m}" ${String(m)===String(mesSel)?'selected':''}>${MESES_DISPONIBLES[m-1]}</option>`;
  return out;
}

let TICKET_FAMILIA_SEL = null;
let TICKET_FILTROS_HTML_LISTO = false;
let TK_KAM = [];
let TK_CLIENTE = [];
let TK_SUCURSAL = [];
let TK_MES = [];

async function loadTicket(kam, cliente, sucursal, mes) {
  const el = document.getElementById('view-ticket');
  if (!TICKET_FILTROS_HTML_LISTO) el.innerHTML = '<div class="loading">Cargando ticket promedio...</div>';
  TK_KAM = kam !== undefined ? kam : TK_KAM;
  TK_CLIENTE = cliente !== undefined ? cliente : TK_CLIENTE;
  TK_SUCURSAL = sucursal !== undefined ? sucursal : TK_SUCURSAL;
  TK_MES = mes !== undefined ? mes : TK_MES;

  const r = await rpc('dash_ticket_promedio', {
    p_token: TOKEN,
    p_kam: (TK_KAM && TK_KAM.length) ? TK_KAM : null,
    p_cliente: (TK_CLIENTE && TK_CLIENTE.length) ? TK_CLIENTE : null,
    p_sucursal: (TK_SUCURSAL && TK_SUCURSAL.length) ? TK_SUCURSAL : null,
    p_mes: (TK_MES && TK_MES.length) ? TK_MES.map(m=>parseInt(m)) : null
  });
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }

  let prod = null;
  if (TICKET_FAMILIA_SEL) {
    prod = await rpc('dash_ticket_productos', { p_token: TOKEN, p_familia: TICKET_FAMILIA_SEL, p_kam: (TK_KAM&&TK_KAM.length)?TK_KAM:null, p_cliente: (TK_CLIENTE&&TK_CLIENTE.length)?TK_CLIENTE:null, p_sucursal: (TK_SUCURSAL&&TK_SUCURSAL.length)?TK_SUCURSAL:null, p_mes: (TK_MES&&TK_MES.length)?TK_MES.map(m=>parseInt(m)):null });
  }

  const fFiltros = r.filtros || {};
  const opcionesMeses = MESES.slice(0, mesMaxAnio()).map((m,i) => ({ value: String(i+1), label: m }));
  const opcionesKam = (fFiltros.kams||[]).slice().sort().map(k => ({ value: k, label: titleCase(k) }));
  const opcionesCliente = (fFiltros.clientes||[]).slice().sort().map(c => ({ value: c, label: titleCase(c) }));
  const opcionesSucursal = (fFiltros.sucursales||[]).slice().sort().map(s => ({ value: s, label: s }));

  TICKET_FILTROS_HTML_LISTO = true;
  let html = `<div class="card card-filtros" style="padding:12px 20px;margin-bottom:16px;display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
    ${renderMultiSelect('tkMes', opcionesMeses, TK_MES, 'Todos los meses')}
    <div id="ms-wrap-tkKam-holder">${renderMultiSelect('tkKam', opcionesKam, TK_KAM, 'Todos los KAM')}</div>
    ${renderMultiSelect('tkCliente', opcionesCliente, TK_CLIENTE, 'Todos los clientes')}
    ${renderMultiSelect('tkSucursal', opcionesSucursal, TK_SUCURSAL, 'Todas las sucursales')}
  </div>`;

  html += renderBarraFiltros([
    { id: 'mes', label: 'Mes', valor: TK_MES, etiquetaDe: v => MESES[parseInt(v)-1] },
    { id: 'kam', label: 'KAM', valor: TK_KAM, etiquetaDe: v => titleCase(v) },
    { id: 'cliente', label: 'Cliente', valor: TK_CLIENTE, etiquetaDe: v => titleCase(v) },
    { id: 'sucursal', label: 'Sucursal', valor: TK_SUCURSAL },
    { id: 'familia', label: 'Familia', valor: TICKET_FAMILIA_SEL }
  ]);

  const g = r.general || {};
  html += `<div class="kpis">
    <div class="kpi"><div class="label">Venta Total</div><div class="value">${money(g.venta_total)}</div></div>
    <div class="kpi"><div class="label">Ticket Promedio</div><div class="value">${money(g.ticket_promedio)}</div></div>
    <div class="kpi"><div class="label">Unidades Vendidas</div><div class="value">${Math.round(g.unidades||0).toLocaleString('es-CO')}</div></div>
  </div>`;

  html += '<div class="card"><h2>Top 12 por familia (clic para ver descripciones)</h2><table><tr><th>Familia</th><th class="num">Venta</th><th class="num">Unidades</th><th class="num">Ticket Promedio</th></tr>';
  (r.por_familia || []).forEach(f => {
    const activo = TICKET_FAMILIA_SEL === f.familia;
    html += `<tr class="fam-row-ticket" data-familia="${esc(f.familia)}" style="cursor:pointer;${activo?'background:#2a2e24;':''}"><td>${esc(f.familia)}</td><td class="num money">${money(f.venta)}</td><td class="num">${Math.round(f.unidades).toLocaleString('es-CO')}</td><td class="num money">${money(f.ticket_promedio)}</td></tr>`;
  });
  html += '</table></div>';

  if (TICKET_FAMILIA_SEL && prod && prod.ok) {
    html += `<div class="card"><h2>Descripciones — ${esc(TICKET_FAMILIA_SEL)}</h2>
      <table><tr><th>Descripción</th><th class="num">Venta</th><th class="num">Unidades</th><th class="num">Ticket Promedio</th></tr>`;
    (prod.data || []).forEach(p => {
      html += `<tr><td>${esc(p.descripcion||'')}</td><td class="num money">${money(p.venta)}</td><td class="num">${Math.round(p.unidades).toLocaleString('es-CO')}</td><td class="num money">${money(p.ticket_promedio)}</td></tr>`;
    });
    html += '</table></div>';
  }

  el.innerHTML = html;
  habilitarOrdenTablas(el);
  autoFitKpis();

  activarMultiSelect('tkMes', (vals) => loadTicket(TK_KAM, TK_CLIENTE, TK_SUCURSAL, vals));
  activarMultiSelect('tkKam', (vals) => loadTicket(vals, TK_CLIENTE, TK_SUCURSAL, TK_MES));
  activarMultiSelect('tkCliente', (vals) => loadTicket(TK_KAM, vals, TK_SUCURSAL, TK_MES));
  activarMultiSelect('tkSucursal', (vals) => loadTicket(TK_KAM, TK_CLIENTE, vals, TK_MES));

  if (ROL === 'colaborador') {
    const wrap = document.getElementById('ms-wrap-tkKam');
    if (wrap) wrap.style.display = 'none';
  }

  el.querySelectorAll('.fam-row-ticket').forEach(row => {
    row.addEventListener('click', () => {
      TICKET_FAMILIA_SEL = (TICKET_FAMILIA_SEL === row.dataset.familia) ? null : row.dataset.familia;
      loadTicket(TK_KAM, TK_CLIENTE, TK_SUCURSAL, TK_MES);
    });
  });
  activarBarraFiltros(el, {
    mes: (v) => loadTicket(TK_KAM, TK_CLIENTE, TK_SUCURSAL, (TK_MES||[]).filter(x=>String(x)!==String(v))),
    kam: (v) => loadTicket((TK_KAM||[]).filter(x=>x!==v), TK_CLIENTE, TK_SUCURSAL, TK_MES),
    cliente: (v) => loadTicket(TK_KAM, (TK_CLIENTE||[]).filter(x=>x!==v), TK_SUCURSAL, TK_MES),
    sucursal: (v) => loadTicket(TK_KAM, TK_CLIENTE, (TK_SUCURSAL||[]).filter(x=>x!==v), TK_MES),
    familia: () => { TICKET_FAMILIA_SEL = null; loadTicket(TK_KAM, TK_CLIENTE, TK_SUCURSAL, TK_MES); }
  }, () => { TICKET_FAMILIA_SEL = null; loadTicket([], [], [], []); });
}
const COLORES_FAMILIA = ['#F1FE34','#596B63','#9A979F','#414930','#ff9f43','#4ade80','#ff6b6b','#8b5cf6','#06b6d4'];
let PORTAFOLIO_FAMILIA_SEL = null;
let PORTAFOLIO_FILTROS_HTML_LISTO = false;
let PF_KAM = [];
let PF_CLIENTE = [];
let PF_SUCURSAL = [];
let PF_MES = [];
let PF_MARCA = null; // null=todas, 'BRK', 'OTROS'

async function loadPortafolio(kam, cliente, sucursal, mes, marca) {
  const el = document.getElementById('view-portafolio');
  if (!PORTAFOLIO_FILTROS_HTML_LISTO) el.innerHTML = '<div class="loading">Cargando portafolio...</div>';
  PF_KAM = kam !== undefined ? kam : PF_KAM;
  PF_CLIENTE = cliente !== undefined ? cliente : PF_CLIENTE;
  PF_SUCURSAL = sucursal !== undefined ? sucursal : PF_SUCURSAL;
  PF_MES = mes !== undefined ? mes : PF_MES;
  PF_MARCA = marca !== undefined ? marca : PF_MARCA;

  const paramsBase = {
    p_token: TOKEN,
    p_kam: (PF_KAM && PF_KAM.length) ? PF_KAM : null,
    p_cliente: (PF_CLIENTE && PF_CLIENTE.length) ? PF_CLIENTE : null,
    p_sucursal: (PF_SUCURSAL && PF_SUCURSAL.length) ? PF_SUCURSAL : null,
    p_mes: (PF_MES && PF_MES.length) ? PF_MES.map(m=>parseInt(m)) : null,
    p_marca: PF_MARCA || null
  };

  const r = await rpc('dash_portafolio', paramsBase);
  // Totales para las tarjetas: respetan todos los filtros activos (incluida la familia seleccionada)
  const rTot = await rpc('dash_portafolio_totales', Object.assign({ p_familia: PORTAFOLIO_FAMILIA_SEL || null }, paramsBase));
  const prod = PORTAFOLIO_FAMILIA_SEL
    ? await rpc('dash_portafolio_productos', Object.assign({ p_familia: PORTAFOLIO_FAMILIA_SEL }, paramsBase))
    : null;
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }

  const fFiltros = r.filtros || {};
  const opcionesMeses = MESES.slice(0, mesMaxAnio()).map((m,i) => ({ value: String(i+1), label: m }));
  const opcionesKam = (fFiltros.kams||[]).slice().sort().map(k => ({ value: k, label: titleCase(k) }));
  const opcionesCliente = (fFiltros.clientes||[]).slice().sort().map(c => ({ value: c, label: titleCase(c) }));
  const opcionesSucursal = (fFiltros.sucursales||[]).slice().sort().map(s => ({ value: s, label: s }));

  PORTAFOLIO_FILTROS_HTML_LISTO = true;
  let html = `<div class="card card-filtros" style="padding:12px 20px;margin-bottom:16px;display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
    ${renderMultiSelect('pfMes', opcionesMeses, PF_MES, 'Todos los meses')}
    <div id="ms-wrap-pfKam-holder">${renderMultiSelect('pfKam', opcionesKam, PF_KAM, 'Todos los KAM')}</div>
    ${renderMultiSelect('pfCliente', opcionesCliente, PF_CLIENTE, 'Todos los clientes')}
    ${renderMultiSelect('pfSucursal', opcionesSucursal, PF_SUCURSAL, 'Todas las sucursales')}
    <select id="pfMarca" style="width:auto;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;padding:6px 10px;font-family:inherit;font-size:12px;">
      <option value="">Marca: Todas</option>
      <option value="BRK" ${PF_MARCA==='BRK'?'selected':''}>Marca: BRK</option>
      <option value="OTROS" ${PF_MARCA==='OTROS'?'selected':''}>Marca: Otros</option>
    </select>
  </div>`;

  html += renderBarraFiltros([
    { id: 'mes', label: 'Mes', valor: PF_MES, etiquetaDe: v => MESES[parseInt(v)-1] },
    { id: 'kam', label: 'KAM', valor: PF_KAM, etiquetaDe: v => titleCase(v) },
    { id: 'cliente', label: 'Cliente', valor: PF_CLIENTE, etiquetaDe: v => titleCase(v) },
    { id: 'sucursal', label: 'Sucursal', valor: PF_SUCURSAL },
    { id: 'marca', label: 'Marca', valor: PF_MARCA ? [PF_MARCA] : [], etiquetaDe: v => v==='BRK'?'BRK':'Otros' },
    { id: 'familia', label: 'Familia', valor: PORTAFOLIO_FAMILIA_SEL }
  ]);

  const data = r.data || [];
  const total = data.reduce((s,d) => s + d.venta, 0);
  let acumulado = 0;
  const radio = 80, cx = 100, cy = 100, grosor = 34;
  let paths = '';
  data.forEach((d, i) => {
    const frac = d.venta / total;
    const startAngle = acumulado * 2 * Math.PI - Math.PI/2;
    acumulado += frac;
    const endAngle = acumulado * 2 * Math.PI - Math.PI/2;
    const x1 = cx + radio * Math.cos(startAngle), y1 = cy + radio * Math.sin(startAngle);
    const x2 = cx + radio * Math.cos(endAngle), y2 = cy + radio * Math.sin(endAngle);
    const largeArc = frac > 0.5 ? 1 : 0;
    const color = COLORES_FAMILIA[i % COLORES_FAMILIA.length];
    paths += `<path d="M ${x1} ${y1} A ${radio} ${radio} 0 ${largeArc} 1 ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="${grosor}" class="fam-slice" data-familia="${esc(d.familia)}" style="cursor:pointer;"/>`;
  });

  if (rTot && rTot.ok) {
    const tTot = rTot.total || 0, tBrk = rTot.brk || 0, tOtros = rTot.otros || 0;
    const pctB = tTot ? Math.round((tBrk / tTot) * 1000) / 10 : 0;
    const pctO = tTot ? Math.round((tOtros / tTot) * 1000) / 10 : 0;
    html += `<div class="kpis">
      <div class="kpi"><div class="label">Ventas Totales</div><div class="value">${money(tTot)}</div></div>
      <div class="kpi"><div class="label">Ventas Totales BRK</div><div class="value">${money(tBrk)} - ${pctB}%</div></div>
      <div class="kpi"><div class="label">Ventas Totales Otras Marcas</div><div class="value">${money(tOtros)} - ${pctO}%</div></div>
    </div>`;
  }

  html += '<div class="card"><h2>Participación de portafolio por familia (top 12, clic para ver sus referencias)</h2><div style="display:flex;gap:32px;align-items:center;flex-wrap:wrap;">';
  html += `<svg width="200" height="200" viewBox="0 0 200 200">${paths}</svg>`;
  html += '<div style="flex:1;min-width:420px;overflow-x:auto;"><table><tr><th></th><th>Familia</th><th class="num">%</th><th class="num">Unidades</th><th class="num">Valor</th></tr>';
  data.forEach((d, i) => {
    const color = COLORES_FAMILIA[i % COLORES_FAMILIA.length];
    const activo = PORTAFOLIO_FAMILIA_SEL === d.familia;
    html += `<tr class="fam-leyenda" data-familia="${d.familia}" style="cursor:pointer;${activo?'font-weight:700;background:#2a2e24;border-left:3px solid var(--neon);':''}">
      <td style="width:16px;"><span style="display:inline-block;width:12px;height:12px;background:${color};border-radius:2px;"></span></td>
      <td>${esc(d.familia)}</td>
      <td class="num" data-val="${d.pct}">${d.pct}%</td>
      <td class="num">${Math.round(d.unidades).toLocaleString('es-CO')}</td>
      <td class="num money">${money(d.venta)}</td>
    </tr>`;
  });
  html += '</table></div></div></div>';

  if (!PORTAFOLIO_FAMILIA_SEL) {
    const porVentaFam = data.slice().sort((a,b) => b.venta - a.venta);
    const porUnidFam = data.slice().sort((a,b) => b.unidades - a.unidades);
    html += `<div class="card"><h2>Top 12 por familia</h2>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
        <div><h3 style="font-size:12px;color:var(--text-dim);margin:0 0 8px;">Por $ (mayor a menor)</h3><table><tr><th>Familia</th><th class="num">Venta</th></tr>
          ${porVentaFam.map(d => `<tr><td>${esc(d.familia)}</td><td class="num money">${money(d.venta)}</td></tr>`).join('')}
        </table></div>
        <div><h3 style="font-size:12px;color:var(--text-dim);margin:0 0 8px;">Por # unidades (mayor a menor)</h3><table><tr><th>Familia</th><th class="num">Unidades</th></tr>
          ${porUnidFam.map(d => `<tr><td>${esc(d.familia)}</td><td class="num">${Math.round(d.unidades).toLocaleString('es-CO')}</td></tr>`).join('')}
        </table></div>
      </div></div>`;
  }

  if (PORTAFOLIO_FAMILIA_SEL && prod && prod.ok) {
    const productos = prod.data || [];
    const porUnidades = productos.slice().sort((a,b) => b.unidades - a.unidades);
    const porVenta = productos.slice().sort((a,b) => b.venta - a.venta);
    html += `<div class="card"><h2>Top 25 referencias — ${esc(PORTAFOLIO_FAMILIA_SEL)}</h2>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
        <div><h3 style="font-size:12px;color:var(--text-dim);margin:0 0 8px;">Por $ (mayor a menor)</h3><table><tr><th>Ref</th><th>Descripción</th><th class="num">Venta</th></tr>
          ${porVenta.map(p => `<tr><td>${esc(p.referencia)}</td><td>${esc(p.descripcion||'')}</td><td class="num money">${money(p.venta)}</td></tr>`).join('')}
        </table></div>
        <div><h3 style="font-size:12px;color:var(--text-dim);margin:0 0 8px;">Por # unidades (mayor a menor)</h3><table><tr><th>Ref</th><th>Descripción</th><th class="num">Unidades</th></tr>
          ${porUnidades.map(p => `<tr><td>${esc(p.referencia)}</td><td>${esc(p.descripcion||'')}</td><td class="num">${Math.round(p.unidades).toLocaleString('es-CO')}</td></tr>`).join('')}
        </table></div>
      </div></div>`;
  }

  el.innerHTML = html;
  autoFitKpis();
  habilitarOrdenTablas(el);

  activarMultiSelect('pfMes', (vals) => loadPortafolio(PF_KAM, PF_CLIENTE, PF_SUCURSAL, vals));
  activarMultiSelect('pfKam', (vals) => loadPortafolio(vals, PF_CLIENTE, PF_SUCURSAL, PF_MES));
  activarMultiSelect('pfCliente', (vals) => loadPortafolio(PF_KAM, vals, PF_SUCURSAL, PF_MES));
  activarMultiSelect('pfSucursal', (vals) => loadPortafolio(PF_KAM, PF_CLIENTE, vals, PF_MES));

  const selMarcaPf = document.getElementById('pfMarca');
  if (selMarcaPf) selMarcaPf.addEventListener('change', () => {
    loadPortafolio(undefined, undefined, undefined, undefined, selMarcaPf.value || null);
  });

  if (ROL === 'colaborador') {
    const wrap = document.getElementById('ms-wrap-pfKam');
    if (wrap) wrap.style.display = 'none';
  }

  function seleccionarFamilia(fam) {
    PORTAFOLIO_FAMILIA_SEL = (PORTAFOLIO_FAMILIA_SEL === fam) ? null : fam;
    loadPortafolio(PF_KAM, PF_CLIENTE, PF_SUCURSAL, PF_MES);
  }
  el.querySelectorAll('.fam-slice, .fam-leyenda').forEach(node => {
    node.addEventListener('click', () => seleccionarFamilia(node.dataset.familia));
  });
  activarBarraFiltros(el, {
    mes: (v) => loadPortafolio(PF_KAM, PF_CLIENTE, PF_SUCURSAL, (PF_MES||[]).filter(x=>String(x)!==String(v))),
    kam: (v) => loadPortafolio((PF_KAM||[]).filter(x=>x!==v), PF_CLIENTE, PF_SUCURSAL, PF_MES),
    cliente: (v) => loadPortafolio(PF_KAM, (PF_CLIENTE||[]).filter(x=>x!==v), PF_SUCURSAL, PF_MES),
    sucursal: (v) => loadPortafolio(PF_KAM, PF_CLIENTE, (PF_SUCURSAL||[]).filter(x=>x!==v), PF_MES),
    marca: () => loadPortafolio(PF_KAM, PF_CLIENTE, PF_SUCURSAL, PF_MES, null),
    familia: () => { PORTAFOLIO_FAMILIA_SEL = null; loadPortafolio(PF_KAM, PF_CLIENTE, PF_SUCURSAL, PF_MES); }
  }, () => { PORTAFOLIO_FAMILIA_SEL = null; loadPortafolio([], [], [], [], null); });
}

let RECUP_KAM_HTML_LISTO = false;
let RECUP_KAM = [];
function mesRelativo(offset) {
  const idx = (new Date().getMonth() - offset + 12) % 12;
  return MESES[idx];
}

async function loadPerdidos(kam) {
  const el = document.getElementById('view-perdidos');
  if (!RECUP_KAM_HTML_LISTO) el.innerHTML = '<div class="loading">Analizando caídas y clientes inactivos...</div>';
  RECUP_KAM = kam !== undefined ? kam : RECUP_KAM;
  const r = await rpc('dash_recuperacion', { p_token: TOKEN, p_kam: (RECUP_KAM && RECUP_KAM.length) ? RECUP_KAM : null });
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }

  const kams = [...new Set([...(r.cayendo||[]), ...(r.sin_compra_60d||[])].map(c => c.vendedor))].filter(Boolean).sort();
  const opcionesKam = kams.map(k => ({ value: k, label: titleCase(k) }));
  RECUP_KAM_HTML_LISTO = true;
  let html = `<div class="card card-filtros" style="padding:10px 20px;margin-bottom:16px;display:flex;align-items:center;gap:12px;">
    <span style="font-size:12px;color:var(--text-dim);">KAM:</span>
    <div id="ms-wrap-recKam-holder">${renderMultiSelect('recKam', opcionesKam, RECUP_KAM, 'Todos')}</div>
  </div>`;

  const cayendo = (r.cayendo || []).slice().sort((a,b) => b.caida_total - a.caida_total);
  const sinCompra = r.sin_compra_60d || [];

  html += renderBarraFiltros([{ id: 'kam', label: 'KAM', valor: RECUP_KAM, etiquetaDe: v => titleCase(v) }]);
  html += `<div class="card"><h2>Cayendo vs. promedio de los 2 meses anteriores (mismo tramo de días) — ${cayendo.length} sucursales</h2>
    <table><tr><th>Cliente</th><th>Sucursal</th><th>Vendedor</th><th class="num">${mesRelativo(2)}</th><th class="num">${mesRelativo(1)}</th><th class="num">Promedio 2m</th><th class="num">Mes actual</th><th class="num">Caída</th><th>Detalle por categoría</th></tr>`;
  cayendo.forEach(c => {
    const detalles = [];
    if (c.delta_pastas < 0) detalles.push(`Pastas ${money(c.delta_pastas)}`);
    if (c.delta_discos < 0) detalles.push(`Discos ${money(c.delta_discos)}`);
    if (c.delta_liquidos < 0) detalles.push(`Líquidos ${money(c.delta_liquidos)}`);
    html += `<tr><td>${esc(c.cliente)}</td><td>${esc(c.sucursal_despacho||'')}</td><td>${esc(titleCase(c.vendedor||''))}</td>
      <td class="num money">${money(c.total_ant2)}</td><td class="num money">${money(c.total_ant1)}</td><td class="num money">${money(c.promedio_2m)}</td><td class="num money">${money(c.total_act)}</td>
      <td class="num" style="color:#ff6b6b;font-weight:700;" data-val="${c.caida_total}">${money(c.caida_total)} (${c.caida_pct}%)</td>
      <td style="font-size:11px;color:var(--text-dim);">${detalles.join(' · ') || '—'}</td></tr>`;
  });
  html += '</table></div>';

  html += `<div class="card"><h2>Sin compras hace 60+ días — ${sinCompra.length} sucursales</h2>
    <table><tr><th>Cliente</th><th>Sucursal</th><th>Vendedor</th><th>Ciudad</th><th class="num">Venta ${ANIO}</th><th class="num">Días sin comprar</th></tr>`;
  sinCompra.forEach(c => {
    html += `<tr><td>${esc(c.cliente)}</td><td>${esc(c.sucursal_despacho||'')}</td><td>${esc(titleCase(c.vendedor||''))}</td><td>${esc(c.ciudad||'')}</td><td class="num money">${money(c.total_2026)}</td><td class="num">${c.dias_sin_compra}</td></tr>`;
  });
  html += '</table></div>';

  el.innerHTML = html;
  habilitarOrdenTablas(el);

  activarMultiSelect('recKam', (vals) => loadPerdidos(vals));
  if (ROL === 'colaborador') {
    const wrap = document.getElementById('ms-wrap-recKam');
    if (wrap) wrap.style.display = 'none';
  }
  activarBarraFiltros(el, { kam: (v) => loadPerdidos((RECUP_KAM||[]).filter(x=>x!==v)) }, () => loadPerdidos([]));
}

let PLANES_TIPO_SEL = [];
let PLANES_KAM_SEL = [];
let PLANES_DATA = null;

async function loadPlanes() {
  const el = document.getElementById('view-planes');
  el.innerHTML = '<div class="loading">Cargando planes de acción...</div>';
  const r = await rpc('dash_planes_listar', { p_token: TOKEN, p_tipo_plan: null });
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }
  PLANES_DATA = r.data || [];
  renderPlanes();
}

function renderPlanes() {
  const el = document.getElementById('view-planes');
  const datos = PLANES_DATA.filter(p =>
    (!PLANES_TIPO_SEL || !PLANES_TIPO_SEL.length || PLANES_TIPO_SEL.includes(p.tipo_plan)) &&
    (!PLANES_KAM_SEL || !PLANES_KAM_SEL.length || PLANES_KAM_SEL.includes(p.vendedor))
  );

  let html = renderBarraFiltros([
    { id: 'tipo', label: 'Tipo', valor: PLANES_TIPO_SEL },
    { id: 'kam', label: 'Vendedor', valor: PLANES_KAM_SEL, etiquetaDe: v => titleCase(v) }
  ]);
  html += '<div class="card"><h2>Planes de acción</h2><p style="font-size:12px;color:var(--text-dim);margin:-8px 0 16px;">"Potencial/mes" = venta mensual estimada que se ganaría si el cliente llega al comportamiento esperado (ratio de cross-sell o recompra de su categoría). Es una proyección, no una venta garantizada.</p>';
  if (!datos || datos.length === 0) {
    html += '<p style="color:var(--text-dim);font-size:13px;">Aún no hay planes para este filtro.</p>';
  } else {
    html += '<table><tr><th>Cliente</th><th>Sucursal</th><th>Tipo (clic para filtrar, varios a la vez)</th><th>Vendedor (clic para filtrar, varios a la vez)</th><th class="num">Potencial/mes</th><th>Estado</th></tr>';
    datos.forEach(p => {
      const activoTipo = (PLANES_TIPO_SEL||[]).includes(p.tipo_plan);
      const activoKam = (PLANES_KAM_SEL||[]).includes(p.vendedor);
      const colorEstado = (p.estado === 'pendiente' || p.estado === 'descartado') ? '#ff6b6b'
        : p.estado === 'gestionado' ? '#ff9f43'
        : p.estado === 'ganado' ? '#4ade80' : 'var(--text)';
      html += `<tr><td>${esc(p.cliente)}</td><td>${esc(p.sucursal||'')}</td>
        <td class="fila-plan-tipo" data-tipo="${esc(p.tipo_plan)}" style="cursor:pointer;${activoTipo?'background:#2a2e24;':''}">${esc(p.tipo_plan)}</td>
        <td class="fila-plan-kam" data-kam="${esc(p.vendedor||'')}" style="cursor:pointer;${activoKam?'background:#2a2e24;':''}">${esc(titleCase(p.vendedor||''))}</td>
        <td class="num money" data-val="${p.potencial_mes||0}">${money(p.potencial_mes)}</td><td data-val="${esc(p.estado||'')}">
        <select class="fila-plan-estado" data-id="${p.id}" style="color:${colorEstado};font-weight:700;border-color:${colorEstado};">
          <option value="pendiente" ${p.estado==='pendiente'?'selected':''}>Pendiente</option>
          <option value="gestionado" ${p.estado==='gestionado'?'selected':''}>Gestionado</option>
          <option value="ganado" ${p.estado==='ganado'?'selected':''}>Ganado</option>
          <option value="descartado" ${p.estado==='descartado'?'selected':''}>Descartado</option>
        </select>
      </td></tr>`;
    });
    html += '</table>';
  }
  html += '</div>';
  el.innerHTML = html;
  habilitarOrdenTablas(el);

  el.querySelectorAll('.fila-plan-estado').forEach(sel => {
    sel.addEventListener('change', async () => {
      await rpc('dash_planes_actualizar_estado', { p_token: TOKEN, p_id: parseInt(sel.dataset.id), p_estado: sel.value });
      const colorEstado = (sel.value === 'pendiente' || sel.value === 'descartado') ? '#ff6b6b'
        : sel.value === 'gestionado' ? '#ff9f43'
        : sel.value === 'ganado' ? '#4ade80' : 'var(--text)';
      sel.style.color = colorEstado;
      sel.style.borderColor = colorEstado;
      if (sel.parentElement) sel.parentElement.dataset.val = sel.value;
      const item = PLANES_DATA.find(p => p.id === parseInt(sel.dataset.id));
      if (item) item.estado = sel.value;
    });
  });
  el.querySelectorAll('.fila-plan-tipo').forEach(fila => {
    fila.addEventListener('click', () => {
      const actuales = PLANES_TIPO_SEL || [];
      PLANES_TIPO_SEL = actuales.includes(fila.dataset.tipo) ? actuales.filter(v=>v!==fila.dataset.tipo) : [...actuales, fila.dataset.tipo];
      renderPlanes();
    });
  });
  el.querySelectorAll('.fila-plan-kam').forEach(fila => {
    fila.addEventListener('click', () => {
      const actuales = PLANES_KAM_SEL || [];
      PLANES_KAM_SEL = actuales.includes(fila.dataset.kam) ? actuales.filter(v=>v!==fila.dataset.kam) : [...actuales, fila.dataset.kam];
      renderPlanes();
    });
  });
  activarBarraFiltros(el, {
    tipo: (v) => { PLANES_TIPO_SEL = (PLANES_TIPO_SEL||[]).filter(x=>x!==v); renderPlanes(); },
    kam: (v) => { PLANES_KAM_SEL = (PLANES_KAM_SEL||[]).filter(x=>x!==v); renderPlanes(); }
  }, () => { PLANES_TIPO_SEL = []; PLANES_KAM_SEL = []; renderPlanes(); });
}

function autoFitKpis() {
  document.querySelectorAll('.kpi .value').forEach(el => {
    let size = 22;
    el.style.fontSize = size + 'px';
    while (el.scrollWidth > el.parentElement.clientWidth - 32 && size > 12) {
      size -= 1;
      el.style.fontSize = size + 'px';
    }
  });
  document.querySelectorAll('.kpi .value-sub').forEach(el => {
    let size = 11;
    el.style.fontSize = size + 'px';
    while (el.scrollWidth > el.parentElement.clientWidth - 32 && size > 8) {
      size -= 1;
      el.style.fontSize = size + 'px';
    }
  });
}

// ---- Tablas ordenables con persistencia (localStorage) ----
function parseCeldaValor(txt) {
  txt = (txt || '').trim();
  if (txt === '' || txt === '—') return -Infinity;
  const limpio = txt.replace(/\$/g, '').replace(/%/g, '').trim();
  const numTest = limpio.replace(/\./g, '').replace(/,/g, '.');
  if (/^-?\d+(\.\d+)?$/.test(numTest)) return parseFloat(numTest);
  return txt.toLowerCase();
}

function ordenarTabla(table, colIdx, dir) {
  const filas = Array.from(table.querySelectorAll('tbody tr, tr')).filter(r => r.parentElement.tagName !== 'THEAD');
  const headerRow = filas[0];
  const dataRows = filas.slice(1);
  const totales = dataRows.filter(r => r.classList.contains('fila-total') || /TOTAL|EQUIPO BRK/i.test(r.textContent));
  const normales = dataRows.filter(r => !totales.includes(r));
  normales.sort((a, b) => {
    const cA = a.children[colIdx];
    const cB = b.children[colIdx];
    const rawA = cA?.dataset?.val;
    const rawB = cB?.dataset?.val;
    if (rawA !== undefined && rawB !== undefined) {
      const na = parseFloat(rawA), nb = parseFloat(rawB);
      if (!isNaN(na) && !isNaN(nb)) return dir === 'asc' ? na - nb : nb - na;
      return dir === 'asc' ? String(rawA).localeCompare(String(rawB)) : String(rawB).localeCompare(String(rawA));
    }
    const va = parseCeldaValor(cA?.textContent);
    const vb = parseCeldaValor(cB?.textContent);
    if (typeof va === 'string' || typeof vb === 'string') {
      return dir === 'asc' ? String(va).localeCompare(String(vb)) : String(vb).localeCompare(String(va));
    }
    return dir === 'asc' ? va - vb : vb - va;
  });
  const tbody = headerRow.parentElement;
  normales.forEach(r => tbody.appendChild(r));
  totales.forEach(r => tbody.appendChild(r));
}

function idTabla(table, indice) {
  const view = table.closest('[id^="view-"]');
  const heading = table.closest('.card')?.querySelector('h2')?.textContent?.trim().slice(0, 40) || '';
  return (view ? view.id : 'root') + '::' + heading + '::' + indice;
}

function habilitarOrdenTablas(root) {
  const tablas = (root || document).querySelectorAll('table');
  tablas.forEach((table, indice) => {
    const headerRow = table.querySelector('tr');
    if (!headerRow) return;
    const ths = headerRow.querySelectorAll('th');
    const tid = idTabla(table, indice);
    ths.forEach((th, colIdx) => {
      th.style.cursor = 'pointer';
      th.title = 'Clic para ordenar';
      th.addEventListener('click', () => {
        const guardado = JSON.parse(localStorage.getItem('brk_sort_' + tid) || 'null');
        const dir = (guardado && guardado.col === colIdx && guardado.dir === 'desc') ? 'asc' : 'desc';
        ordenarTabla(table, colIdx, dir);
        localStorage.setItem('brk_sort_' + tid, JSON.stringify({ col: colIdx, dir }));
      });
    });
    const guardado = JSON.parse(localStorage.getItem('brk_sort_' + tid) || 'null');
    if (guardado) ordenarTabla(table, guardado.col, guardado.dir);
  });
}

// ---- Acceso a carpeta local (File System Access API) ----
// Guardamos el "handle" de la carpeta en IndexedDB para no pedir permiso cada vez.
function abrirDBHandles() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('brk_handles', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('handles');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function guardarHandleCarpeta(handle) {
  const db = await abrirDBHandles();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').put(handle, 'carpeta_data_brk');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function obtenerHandleCarpeta() {
  const db = await abrirDBHandles();
  return new Promise((resolve) => {
    const tx = db.transaction('handles', 'readonly');
    const req = tx.objectStore('handles').get('carpeta_data_brk');
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => resolve(null);
  });
}

async function obtenerCarpetaData(forzarSeleccion) {
  if (!window.showDirectoryPicker) {
    throw new Error('Tu navegador no soporta esta función. Usa Chrome o Edge.');
  }
  let handle = forzarSeleccion ? null : await obtenerHandleCarpeta();
  if (handle) {
    const permiso = await handle.queryPermission({ mode: 'read' });
    if (permiso !== 'granted') {
      const pedido = await handle.requestPermission({ mode: 'read' });
      if (pedido !== 'granted') handle = null;
    }
  }
  if (!handle) {
    handle = await window.showDirectoryPicker({ id: 'brk-data-tableros', mode: 'read' });
    await guardarHandleCarpeta(handle);
  }
  return handle;
}

async function buscarArchivoEnCarpeta(handleCarpeta, prefijo) {
  for await (const [nombre, entrada] of handleCarpeta.entries()) {
    if (entrada.kind === 'file' && nombre.toLowerCase().startsWith(prefijo.toLowerCase()) &&
        (nombre.toLowerCase().endsWith('.xls') || nombre.toLowerCase().endsWith('.xlsx'))) {
      return entrada.getFile();
    }
  }
  return null;
}

// ---- Mapeos de columnas por tipo de archivo ----
const MAPEO_COLUMNAS_SIESA = {
  'Fecha': 'fecha', 'Nombre vendedor': 'vendedor', 'Razon social cliente factura': 'cliente',
  'Desc. sucursal despacho': 'sucursal_despacho', 'Desc. ciudad': 'ciudad', 'Referencia': 'referencia',
  'FAMILIA': 'familia', 'Desc. item': 'descripcion_item', 'Valor subtotal local': 'valor_subtotal',
  'Valor descuentos local': 'valor_descuento', 'Cantidad inv.': 'cantidad', 'Precio unit.': 'precio_unit',
  'CATEGORIA CLIENTE POR UEN': 'categoria_uen', 'Nro documento': 'nro_documento', 'Orden de compra': 'orden_compra',
  'C.O.': 'co', 'Cliente factura': 'cliente_nit', 'Costo MP': 'costo_mp', 'Margen MP': 'margen_mp'
};

const MAPEO_REMISIONES = {
  'Nro documento': 'nro_documento', 'C.O.': 'co', 'Fecha': 'fecha', 'Estado': 'estado',
  'Nombre vendedor': 'vendedor', 'Razón social cliente factura': 'cliente',
  'Desc. sucursal factura': 'sucursal_factura', 'Desc. ciudad': 'ciudad',
  'Valor subtotal local': 'valor_subtotal', 'Usuario anulación': 'usuario_anulacion'
};

const MAPEO_CARTERA = {
  'C.O.': 'co', 'Cliente': 'cliente_nit', 'Razón social vend. cliente': 'vendedor',
  'Razón social sucursal': 'sucursal', 'Número O.C. comercial': 'orden_compra',
  'Nro. docto. cruce': 'nro_documento_cruce', 'Cond. pago factura': 'cond_pago_cliente',
  'Fecha docto cruce': 'fecha_docto_cruce', 'Fecha vcto.': 'fecha_vcto_siesa',
  'Dias vencidos': 'dias_vencidos_siesa', 'Notas': 'notas', 'Total COP': 'total_cop'
};

function formatearFechaExcel(valor) {
  if (valor instanceof Date) {
    const y = valor.getFullYear(), m = String(valor.getMonth()+1).padStart(2,'0'), d = String(valor.getDate()).padStart(2,'0');
    return `${y}-${m}-${d}`;
  }
  if (typeof valor === 'string' && valor.includes('-')) return valor.slice(0,10);
  return null;
}

function formatearFechaHoraExcel(valor) {
  if (valor instanceof Date) {
    const y = valor.getFullYear(), m = String(valor.getMonth()+1).padStart(2,'0'), d = String(valor.getDate()).padStart(2,'0');
    const hh = String(valor.getHours()).padStart(2,'0'), mm = String(valor.getMinutes()).padStart(2,'0'), ss = String(valor.getSeconds()).padStart(2,'0');
    return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
  }
  if (typeof valor === 'string' && valor.trim()) return valor;
  return null;
}

function mapearFilas(filas, mapeo, camposFecha, camposFechaHora) {
  camposFechaHora = camposFechaHora || [];
  return filas.map(f => {
    const out = {};
    for (const [colExcel, colDB] of Object.entries(mapeo)) {
      let val = f[colExcel];
      if (camposFechaHora.includes(colDB)) val = formatearFechaHoraExcel(val);
      else if (camposFecha.includes(colDB)) val = formatearFechaExcel(val);
      out[colDB] = (val === undefined) ? null : val;
    }
    return out;
  });
}

// ---- Configuración de las 3 fuentes ----
const MAPEO_FACILITADORES_V1 = { // formato ene-jun
  'Consecutivo': 'consecutivo', 'CLIENTE ': 'cliente', 'TIPO ': 'tipo_servicio',
  'UEN': 'uen', 'FACILITADOR': 'facilitador', 'FECHA': 'fecha_creacion'
};
const MAPEO_FACILITADORES_V2 = { // formato julio en adelante
  'Consecutivo': 'consecutivo', 'Estado': 'estado', 'Nombre del cliente': 'cliente',
  'Tipo de servicio': 'tipo_servicio', 'colaborador': 'facilitador', 'Creación': 'fecha_creacion',
  'Destino 1 - dirección': 'destino_direccion', 'Destino 1 - fecha finalización': 'fecha_finalizacion'
};

const MAPEO_RECAUDO = {
  'Fecha recaudo': 'fecha_recaudo', 'Nit Cliente': 'cliente_nit', 'Razón social cliente': 'razon_social_cliente',
  'Razón social vendedor': 'vendedor', 'Crédito PCGA': 'credito_pcga'
};

const FUENTES_DATA = {
  facturacion: {
    titulo: 'Facturación', prefijoArchivo: '1 facturacion', mapeo: MAPEO_COLUMNAS_SIESA,
    camposFecha: ['fecha'], rpc: 'dash_ventas_cargar_lote', filtro: f => f.fecha && f.valor_subtotal !== null
  },
  remisiones: {
    titulo: 'Remisiones', prefijoArchivo: '2 remisiones', mapeo: MAPEO_REMISIONES,
    camposFecha: ['fecha'], rpc: 'dash_remisiones_cargar_lote', filtro: f => f.nro_documento
  },
  cartera: {
    titulo: 'Cartera', prefijoArchivo: '3 cartera', mapeo: MAPEO_CARTERA,
    camposFecha: ['fecha_docto_cruce', 'fecha_vcto_siesa'], rpc: 'dash_cartera_cargar_lote',
    filtro: f => f.total_cop !== null
  },
  facilitadores: {
    titulo: 'Facilitadores', prefijoArchivo: 'entregas', mapeos: [MAPEO_FACILITADORES_V1, MAPEO_FACILITADORES_V2],
    camposFecha: [], camposFechaHora: ['fecha_creacion', 'fecha_finalizacion'], rpc: 'dash_facilitadores_cargar_lote',
    filtro: f => f.consecutivo && f.fecha_creacion, sinPrimerLote: true
  },
  recaudo: {
    titulo: 'Recaudo', prefijoArchivo: 'Recaudo', mapeo: MAPEO_RECAUDO,
    camposFecha: ['fecha_recaudo'], rpc: 'dash_recaudo_cargar_lote',
    filtro: f => f.credito_pcga !== null && f.credito_pcga !== 0
  }
};

let REMISIONES_DATA = null;
let REMISIONES_KAM_SEL = [];
let REMISIONES_CLIENTE_SEL = [];
let REMISIONES_SUC_SEL = [];

async function loadRemisiones() {
  const el = document.getElementById('view-remisiones');
  el.innerHTML = '<div class="loading">Cargando remisiones...</div>';
  const r = await rpc('dash_remisiones_resumen', { p_token: TOKEN });
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }
  REMISIONES_DATA = r;
  REMISIONES_KAM_SEL = [];
  REMISIONES_CLIENTE_SEL = [];
  REMISIONES_SUC_SEL = [];
  renderRemisiones();
}

function renderRemisiones() {
  const el = document.getElementById('view-remisiones');
  const r = REMISIONES_DATA;
  const filas = r.filas || [];
  const meses = [...new Set(filas.map(f => f.mes))].sort((a,b) => a-b);
  const kamSel = REMISIONES_KAM_SEL || [], cliSel = REMISIONES_CLIENTE_SEL || [];
  let sucSel = REMISIONES_SUC_SEL || [];

  // Sucursales disponibles: acotadas a las razones sociales elegidas (si hay). Se descartan selecciones que ya no aplican.
  const filasParaSuc = cliSel.length ? filas.filter(f => cliSel.includes(f.cliente)) : filas;
  const sucDisponibles = [...new Set(filasParaSuc.map(f => f.sucursal_factura).filter(x => x))].sort();
  sucSel = sucSel.filter(x => sucDisponibles.includes(x));
  REMISIONES_SUC_SEL = sucSel;
  const opcionesCliente = [...new Set(filas.map(f => f.cliente).filter(x => x))].sort().map(c => ({ value: c, label: c }));
  const opcionesSuc = sucDisponibles.map(x => ({ value: x, label: x }));

  // Filtros de razón social y sucursal (sin KAM): alimentan la tabla "Totales por KAM", que sigue mostrando todos los KAM
  const filasBase = filas.filter(f => (!cliSel.length || cliSel.includes(f.cliente)) && (!sucSel.length || sucSel.includes(f.sucursal_factura)));
  // Con KAM además: alimentan tarjetas y detalle
  const filasFiltradas = kamSel.length ? filasBase.filter(f => kamSel.includes(f.vendedor)) : filasBase;
  const valorFiltrado = filasFiltradas.reduce((t, f) => t + (f.valor||0), 0);
  const docsFiltrados = filasFiltradas.reduce((t, f) => t + (f.num_docs||0), 0);

  const grupos = {};
  filasFiltradas.forEach(f => {
    const suc = f.sucursal_factura || '';
    const cli = f.cliente || '';
    const k = cli + '|||' + suc;
    grupos[f.vendedor] = grupos[f.vendedor] || {};
    grupos[f.vendedor][k] = grupos[f.vendedor][k] || { cli, suc, meses: {} };
    grupos[f.vendedor][k].meses[f.mes] = (grupos[f.vendedor][k].meses[f.mes]||0) + f.valor;
  });

  let html = `<div class="card card-filtros" style="padding:12px 20px;margin-bottom:16px;display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
    ${renderMultiSelect('remCliente', opcionesCliente, cliSel, 'Todas las razones sociales')}
    ${renderMultiSelect('remSuc', opcionesSuc, sucSel, 'Todas las sucursales')}
  </div>` +
  renderBarraFiltros([
    { id: 'kam', label: 'KAM', valor: kamSel, etiquetaDe: v => titleCase(v) },
    { id: 'cliente', label: 'Razón social', valor: cliSel },
    { id: 'sucursal', label: 'Sucursal', valor: sucSel }
  ]) +
  `<div class="kpis">
    <div class="kpi"><div class="label">Valor Remisiones</div><div class="value">${money(valorFiltrado)}</div></div>
    <div class="kpi"><div class="label"># Remisiones</div><div class="value">${docsFiltrados.toLocaleString('es-CO')}</div></div>
  </div>`;

  const totalesPorKam = {};
  const conteosPorKam = {};
  filasBase.forEach(f => {
    totalesPorKam[f.vendedor] = (totalesPorKam[f.vendedor]||0) + f.valor;
    conteosPorKam[f.vendedor] = (conteosPorKam[f.vendedor]||0) + (f.num_docs||0);
  });
  const kamOrdenados = Object.keys(totalesPorKam).sort((a,b) => totalesPorKam[b]-totalesPorKam[a]);
  const totalBase = kamOrdenados.reduce((t,k) => t + totalesPorKam[k], 0);
  const docsBase = kamOrdenados.reduce((t,k) => t + (conteosPorKam[k]||0), 0);
  html += `<div class="card"><h2>Totales por KAM (clic para filtrar, varios a la vez)</h2><table><tr><th>KAM</th><th class="num">Valor en remisiones</th><th class="num">#</th></tr>`;
  kamOrdenados.forEach(k => {
    const activo = kamSel.includes(k);
    html += `<tr class="fila-kam-rem" data-kam="${esc(k)}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${esc(titleCase(k))}</td><td class="num money">${money(totalesPorKam[k])}</td><td class="num">${(conteosPorKam[k]||0).toLocaleString('es-CO')}</td></tr>`;
  });
  html += `<tr class="fila-total"><td>TOTAL</td><td class="num money">${money(totalBase)}</td><td class="num">${docsBase.toLocaleString('es-CO')}</td></tr>`;
  html += '</table></div>';

  html += `<div class="card"><h2>Remisiones por vendedor, razón social y sucursal</h2><table><tr><th>Vendedor</th><th>Razón social</th><th>Sucursal</th>${meses.map(m=>`<th class="num">${MESES[m-1]}</th>`).join('')}<th class="num">Total</th></tr>`;
  Object.keys(grupos).sort().forEach(vend => {
    const items = Object.values(grupos[vend]).sort((x,y) => (x.cli+x.suc).localeCompare(y.cli+y.suc));
    items.forEach(it => {
      let totalFila = 0;
      const celdas = meses.map(m => { const v = it.meses[m]||0; totalFila += v; return `<td class="num money">${v?money(v):''}</td>`; }).join('');
      html += `<tr><td>${esc(titleCase(vend))}</td><td>${esc(it.cli)}</td><td>${esc(it.suc)}</td>${celdas}<td class="num money">${money(totalFila)}</td></tr>`;
    });
  });
  html += '</table></div>';
  el.innerHTML = html;
  habilitarOrdenTablas(el);

  el.querySelectorAll('.fila-kam-rem').forEach(fila => {
    fila.addEventListener('click', () => {
      const actuales = REMISIONES_KAM_SEL || [];
      REMISIONES_KAM_SEL = actuales.includes(fila.dataset.kam) ? actuales.filter(v=>v!==fila.dataset.kam) : [...actuales, fila.dataset.kam];
      renderRemisiones();
    });
  });
  activarMultiSelect('remCliente', (vals) => { REMISIONES_CLIENTE_SEL = vals; renderRemisiones(); });
  activarMultiSelect('remSuc', (vals) => { REMISIONES_SUC_SEL = vals; renderRemisiones(); });
  activarBarraFiltros(el, {
    kam: (v) => { REMISIONES_KAM_SEL = (REMISIONES_KAM_SEL||[]).filter(x=>x!==v); renderRemisiones(); },
    cliente: (v) => { REMISIONES_CLIENTE_SEL = (REMISIONES_CLIENTE_SEL||[]).filter(x=>x!==v); renderRemisiones(); },
    sucursal: (v) => { REMISIONES_SUC_SEL = (REMISIONES_SUC_SEL||[]).filter(x=>x!==v); renderRemisiones(); }
  }, () => { REMISIONES_KAM_SEL = []; REMISIONES_CLIENTE_SEL = []; REMISIONES_SUC_SEL = []; renderRemisiones(); });
}

function colorKpiCartera(pct) {
  if (pct === null || pct === undefined) return 'var(--text-dim)';
  if (pct <= 2.5) return '#4ade80';
  if (pct <= 3.0) return '#ff9f43';
  return '#ff6b6b';
}
// % Cartera Vencida: objetivo < 20% (verde), 20%-25% naranja, > 25% rojo
function colorPctCarteraVencida(pct) {
  if (pct === null || pct === undefined || isNaN(pct)) return 'var(--text)';
  if (pct < 20) return '#4ade80';
  if (pct <= 25) return '#ff9f43';
  return '#ff6b6b';
}
// Montos vencidos por rango: >0 = color de alerta, 0 = verde, negativo = sin color
function colorMontoVencido(valor, colorAlerta) {
  const v = Number(valor) || 0;
  if (v > 0) return colorAlerta;
  if (v === 0) return '#4ade80';
  return 'var(--text)';
}
// % Cumplimiento por KAM (Tablero de Control): <80 rojo, 80-99.9 naranja, >=100 verde
function colorCumplimientoKam(pct) {
  if (pct === null || pct === undefined || isNaN(pct)) return 'var(--text)';
  if (pct >= 100) return '#4ade80';
  if (pct >= 80) return '#ff9f43';
  return '#ff6b6b';
}
function colorDiasVencido(dias) {
  if (dias === null || dias === undefined) return 'var(--text)';
  if (dias > 60) return '#ff6b6b';
  if (dias >= 30) return '#ff9f43';
  return 'var(--text)';
}

let CARTERA_DATA = null;
let CARTERA_KAM_SEL = [];
let CARTERA_SUCURSAL_SEL = []; // array de {vendedor, sucursal}

let CARTERA_RAZON_SOCIAL_SEL = [];

async function loadCartera(razonSocial) {
  const el = document.getElementById('view-cartera');
  el.innerHTML = '<div class="loading">Cargando cartera...</div>';
  CARTERA_RAZON_SOCIAL_SEL = razonSocial !== undefined ? razonSocial : CARTERA_RAZON_SOCIAL_SEL;
  const r = await rpc('dash_cartera_resumen', {
    p_token: TOKEN,
    p_sucursal: (CARTERA_RAZON_SOCIAL_SEL && CARTERA_RAZON_SOCIAL_SEL.length) ? CARTERA_RAZON_SOCIAL_SEL : null
  });
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }
  CARTERA_DATA = r;
  CARTERA_KAM_SEL = null;
  renderCartera();
}

function renderCartera() {
  const el = document.getElementById('view-cartera');
  const r = CARTERA_DATA;
  const g = r.general || {};
  const colorGeneral = colorKpiCartera(g.kpi_pct);

  const opcionesRazonSocial = (r.sucursales_disponibles||[]).map(s => ({ value: s, label: s }));

  let html = `<div class="card card-filtros" style="padding:12px 20px;margin-bottom:16px;display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
    ${renderMultiSelect('carteraRazonSocial', opcionesRazonSocial, CARTERA_RAZON_SOCIAL_SEL, 'Todas las razones sociales')}
  </div>`;
  html += renderBarraFiltros([
    { id: 'razonsocial', label: 'Razón Social', valor: CARTERA_RAZON_SOCIAL_SEL },
    { id: 'kam', label: 'KAM', valor: CARTERA_KAM_SEL, etiquetaDe: v => titleCase(v) }
  ]) +
  `<div class="kpis">
    <div class="kpi"><div class="label">Cartera Total</div><div class="value">${money(g.total)}</div></div>
    <div class="kpi"><div class="label">Cartera Vencida</div><div class="value">${money(g.vencida_total)} - ${g.total ? Math.round((g.vencida_total/g.total)*1000)/10 : 0}%</div></div>
    <div class="kpi"><div class="label">Cartera &gt; 60 días</div><div class="value">${money(g.vencido_60)}</div></div>
    <div class="kpi"><div class="label">KPI (meta &lt; 2.5%)</div><div class="value" style="color:${colorGeneral};">${g.kpi_pct}%</div></div>
  </div>`;

  html += `<div class="card"><h2>KPI por KAM (meta &lt; 2.5%) (clic para filtrar, varios a la vez)</h2><table><tr><th>KAM</th><th class="num">Cartera Total</th><th class="num">Cartera Vencida</th><th class="num">% Cartera Vencida</th><th class="num">Cartera &gt;60 días</th><th class="num">KPI %</th></tr>`;
  (r.por_kam || []).forEach(k => {
    const color = colorKpiCartera(k.kpi_pct);
    const pctVencidaKam = k.total ? Math.round((k.vencida_total/k.total)*1000)/10 : 0;
    const activo = (CARTERA_KAM_SEL||[]).includes(k.vendedor);
    html += `<tr class="fila-kam-cartera" data-kam="${(k.vendedor||'').replace(/"/g,'&quot;')}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${esc(titleCase(k.vendedor))}</td><td class="num money">${money(k.total)}</td><td class="num money">${money(k.vencida_total)}</td><td class="num" data-val="${pctVencidaKam}" style="color:${colorPctCarteraVencida(pctVencidaKam)};font-weight:700;">${pctVencidaKam}%</td><td class="num money">${money(k.vencido_60)}</td><td class="num" data-val="${k.kpi_pct}" style="color:${color};font-weight:700;">${k.kpi_pct}%</td></tr>`;
  });
  if (r.general) {
    const g = r.general;
    const colorTotal = colorKpiCartera(g.kpi_pct);
    const pctVencidaTotal = g.total ? Math.round((g.vencida_total/g.total)*1000)/10 : 0;
    html += `<tr class="fila-total"><td>TOTAL</td><td class="num money">${money(g.total)}</td><td class="num money">${money(g.vencida_total)}</td><td class="num" data-val="${pctVencidaTotal}">${pctVencidaTotal}%</td><td class="num money">${money(g.vencido_60)}</td><td class="num" data-val="${g.kpi_pct}" style="color:${colorTotal};font-weight:700;">${g.kpi_pct}%</td></tr>`;
  }
  html += '</table></div>';

  const detalleFiltrado = (CARTERA_KAM_SEL && CARTERA_KAM_SEL.length) ? (r.detalle||[]).filter(d => CARTERA_KAM_SEL.includes(d.vendedor)) : (r.detalle||[]);
  html += renderBarraFiltros([{ id: 'sucursal', label: 'Sucursal', valor: CARTERA_SUCURSAL_SEL.map(x => `${x.vendedor}|||${x.sucursal}`), etiquetaDe: v => v.split('|||')[1] }]);
  html += '<div class="card"><h2>Detalle por sucursal (clic en una o varias filas para ver sus facturas)</h2><table><tr><th>KAM</th><th>Sucursal</th><th class="num">Total</th><th class="num">Cartera Vencida Total</th><th class="num">Vencido 1-30 días</th><th class="num">Vencido 31-60 días</th><th class="num">Vencido &gt;60 días</th><th class="num">% Cartera Vencida</th><th class="num">Máx. días vencido</th></tr>';
  detalleFiltrado.sort((a,b) => (b.total||0)-(a.total||0)).forEach(d => {
    const colorDias = colorDiasVencido(d.dias_max);
    const vencidaTotal = (d.vencido_1_30||0) + (d.vencido_31_59||0) + (d.vencido_60||0);
    const pctVencidaSuc = d.total > 0 ? Math.round((vencidaTotal/d.total)*1000)/10 : 0;
    const activo = CARTERA_SUCURSAL_SEL.some(x => x.vendedor === d.vendedor && x.sucursal === d.sucursal);
    html += `<tr class="fila-cartera" data-vendedor="${(d.vendedor||'').replace(/"/g,'&quot;')}" data-sucursal="${(d.sucursal||'').replace(/"/g,'&quot;')}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${esc(titleCase(d.vendedor||''))}</td><td>${esc(d.sucursal||'')}</td><td class="num money">${money(d.total)}</td><td class="num money" data-val="${vencidaTotal}">${money(vencidaTotal)}</td><td class="num money" style="color:${colorMontoVencido(d.vencido_1_30, '#ff9f43')};">${money(d.vencido_1_30)}</td><td class="num money" style="color:${colorMontoVencido(d.vencido_31_59, '#ff6b6b')};">${money(d.vencido_31_59)}</td><td class="num money" style="color:${colorMontoVencido(d.vencido_60, '#ff6b6b')};">${money(d.vencido_60)}</td><td class="num" data-val="${pctVencidaSuc}" style="color:${colorPctCarteraVencida(pctVencidaSuc)};font-weight:700;">${pctVencidaSuc}%</td><td class="num" style="color:${colorDias};font-weight:700;">${d.dias_max}</td></tr>`;
  });
  if (detalleFiltrado.length) {
    const totTotal = detalleFiltrado.reduce((s,d) => s + (d.total||0), 0);
    const totV1_30 = detalleFiltrado.reduce((s,d) => s + (d.vencido_1_30||0), 0);
    const totV31_59 = detalleFiltrado.reduce((s,d) => s + (d.vencido_31_59||0), 0);
    const totV60 = detalleFiltrado.reduce((s,d) => s + (d.vencido_60||0), 0);
    const totVencidaTotal = totV1_30 + totV31_59 + totV60;
    const diasMaxTotal = Math.max(...detalleFiltrado.map(d => d.dias_max||0));
    const colorDiasTotal = colorDiasVencido(diasMaxTotal);
    const pctVencidaTot = totTotal > 0 ? Math.round((totVencidaTotal/totTotal)*1000)/10 : 0;
    html += `<tr class="fila-total"><td>TOTAL</td><td></td><td class="num money">${money(totTotal)}</td><td class="num money" data-val="${totVencidaTotal}">${money(totVencidaTotal)}</td><td class="num money">${money(totV1_30)}</td><td class="num money">${money(totV31_59)}</td><td class="num money">${money(totV60)}</td><td class="num" data-val="${pctVencidaTot}">${pctVencidaTot}%</td><td class="num" style="color:${colorDiasTotal};font-weight:700;">${diasMaxTotal}</td></tr>`;
  }
  html += '</table></div>';
  html += '<div id="cartera-facturas"></div>';
  el.innerHTML = html;
  autoFitKpis();
  habilitarOrdenTablas(el);

  el.querySelectorAll('.fila-kam-cartera').forEach(fila => {
    fila.addEventListener('click', () => {
      const actuales = CARTERA_KAM_SEL || [];
      CARTERA_KAM_SEL = actuales.includes(fila.dataset.kam) ? actuales.filter(v=>v!==fila.dataset.kam) : [...actuales, fila.dataset.kam];
      renderCartera();
    });
  });
  activarBarraFiltros(el, {
    kam: (v) => { CARTERA_KAM_SEL = (CARTERA_KAM_SEL||[]).filter(x=>x!==v); renderCartera(); },
    razonsocial: (v) => { loadCartera((CARTERA_RAZON_SOCIAL_SEL||[]).filter(x=>x!==v)); },
    sucursal: (v) => { const [ven,suc] = v.split('|||'); CARTERA_SUCURSAL_SEL = CARTERA_SUCURSAL_SEL.filter(x => !(x.vendedor===ven && x.sucursal===suc)); renderCartera(); }
  }, (ids) => {
    // "Quitar todos" de la barra de Sucursal limpia solo las sucursales; el de la barra superior limpia todo.
    if (ids && ids.length && ids.every(i => i === 'sucursal')) { CARTERA_SUCURSAL_SEL = []; renderCartera(); return; }
    CARTERA_KAM_SEL = []; CARTERA_SUCURSAL_SEL = []; loadCartera([]);
  });

  activarMultiSelect('carteraRazonSocial', (vals) => loadCartera(vals));

  el.querySelectorAll('.fila-cartera').forEach(fila => {
    fila.addEventListener('click', () => {
      const ven = fila.dataset.vendedor, suc = fila.dataset.sucursal;
      const idx = CARTERA_SUCURSAL_SEL.findIndex(x => x.vendedor===ven && x.sucursal===suc);
      if (idx >= 0) CARTERA_SUCURSAL_SEL.splice(idx,1);
      else CARTERA_SUCURSAL_SEL.push({ vendedor: ven, sucursal: suc });
      renderCartera();
    });
  });

  if (CARTERA_SUCURSAL_SEL.length) mostrarFacturasCarteraMulti();
}

function inicioSemanaISO(fechaISO) {
  // Devuelve 'YYYY-MM-DD' del lunes de la semana a la que pertenece fechaISO ('YYYY-MM-DD')
  const d = new Date(fechaISO + 'T00:00:00');
  const diaSemana = d.getDay(); // 0=domingo, 1=lunes...6=sábado
  const offset = diaSemana === 0 ? 6 : diaSemana - 1; // días desde el lunes
  d.setDate(d.getDate() - offset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

// ---- Recaudo ----
let RECAUDO_DATA = null;
let RECAUDO_MES_SEL = null; // 1-12 o null = todos
let RECAUDO_SEMANA_SEL = null; // fecha lunes ISO de la semana, o null = todas
let RECAUDO_KAM_SEL = [];
let RECAUDO_RAZON_SOCIAL = ''; // valor exacto elegido en el select

async function loadRecaudo() {
  const el = document.getElementById('view-recaudo');
  el.innerHTML = '<div class="loading">Cargando recaudo...</div>';
  const r = await rpc('dash_recaudo_resumen', { p_token: TOKEN });
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }
  RECAUDO_DATA = r;
  RECAUDO_MES_SEL = null;
  RECAUDO_SEMANA_SEL = null;
  RECAUDO_KAM_SEL = [];
  RECAUDO_RAZON_SOCIAL = '';
  renderRecaudo();
}

function formatearSemanaLabel(fechaSemanaLunesISO) {
  // fechaSemanaLunesISO: 'YYYY-MM-DD' del lunes de esa semana
  const d = new Date(fechaSemanaLunesISO + 'T00:00:00');
  const dia = String(d.getDate()).padStart(2, '0');
  const mes = MESES[d.getMonth()];
  return `${dia} ${mes}`;
}

function renderGraficaRecaudoMensual(mensual) {
  if (!mensual || !mensual.length) return '<div style="padding:20px;color:var(--text-dim);font-size:12px;">Sin datos suficientes para graficar.</div>';

  const maxVal = Math.max(...mensual.map(m => m.total || 0), 1);
  const anchoBarra = 40;
  const gapBarra = 24;
  const altoMax = 180;
  const margenIzq = 10;
  const margenSup = 26; // espacio superior para que la etiqueta de la barra más alta siempre se vea
  const altoTotal = margenSup + altoMax + 50;
  const anchoTotal = margenIzq + mensual.length * (anchoBarra + gapBarra) + 20;

  let barras = '';
  mensual.forEach((m, i) => {
    const alto = Math.round(((m.total || 0) / maxVal) * altoMax);
    const x = margenIzq + i * (anchoBarra + gapBarra);
    const y = margenSup + altoMax - alto;
    barras += `
      <g>
        <rect x="${x}" y="${y}" width="${anchoBarra}" height="${alto}" fill="var(--neon)" rx="3"></rect>
        <text x="${x + anchoBarra/2}" y="${y - 7}" text-anchor="middle" font-size="11" fill="var(--text)" font-family="Geist Mono, monospace">${moneyShort(m.total)}</text>
        <text x="${x + anchoBarra/2}" y="${margenSup + altoMax + 18}" text-anchor="middle" font-size="12" fill="var(--text)" font-weight="700" font-family="Geist Mono, monospace">${MESES[m.mes-1]}</text>
      </g>`;
  });

  return `<div style="width:100%;overflow-x:auto;">
    <svg width="100%" height="${altoTotal}" viewBox="0 0 ${anchoTotal} ${altoTotal}" preserveAspectRatio="xMidYMid meet" style="min-width:${Math.min(anchoTotal, 500)}px;">
      <line x1="${margenIzq}" y1="${margenSup + altoMax}" x2="${anchoTotal-20}" y2="${margenSup + altoMax}" stroke="var(--text-dim)" stroke-width="1"></line>
      ${barras}
    </svg>
  </div>`;
}

function renderGraficaRecaudoSemanal(semanal) {
  if (!semanal || !semanal.length) return '<div style="padding:20px;color:var(--text-dim);font-size:12px;">Sin datos suficientes para graficar.</div>';

  const maxVal = Math.max(...semanal.map(s => s.total || 0), 1);
  const anchoBarra = 26;
  const gapBarra = 14;
  const altoMax = 220;
  const margenIzq = 10;
  const altoTotal = altoMax + 60;
  const anchoTotal = margenIzq + semanal.length * (anchoBarra + gapBarra) + 20;

  let barras = '';
  semanal.forEach((s, i) => {
    const alto = Math.round(((s.total || 0) / maxVal) * altoMax);
    const x = margenIzq + i * (anchoBarra + gapBarra);
    const y = altoMax - alto;
    const label = `S${i + 1}`;
    const fechaLabel = formatearSemanaLabel(s.semana);
    const activa = RECAUDO_SEMANA_SEL === s.semana;
    barras += `
      <g class="barra-recaudo-semana" data-semana="${s.semana}" style="cursor:pointer;">
        <rect x="${x}" y="${y}" width="${anchoBarra}" height="${alto}" fill="${activa ? 'var(--text)' : 'var(--neon)'}" rx="2"></rect>
        <text x="${x + anchoBarra / 2}" y="${y - 6}" text-anchor="middle" font-size="10" fill="var(--text)" font-family="Geist Mono, monospace">${moneyShort(s.total)}</text>
        <text x="${x + anchoBarra / 2}" y="${altoMax + 16}" text-anchor="middle" font-size="11" fill="${activa ? 'var(--neon)' : 'var(--text)'}" font-weight="700" font-family="Geist Mono, monospace">${label}</text>
        <text x="${x + anchoBarra / 2}" y="${altoMax + 30}" text-anchor="middle" font-size="9" fill="var(--text-dim)" font-family="Geist Mono, monospace">${fechaLabel}</text>
      </g>`;
  });

  return `<div style="overflow-x:auto;padding:10px 0;">
    <svg width="${anchoTotal}" height="${altoTotal}" viewBox="0 0 ${anchoTotal} ${altoTotal}">
      <line x1="0" y1="${altoMax}" x2="${anchoTotal}" y2="${altoMax}" stroke="var(--text-dim)" stroke-width="1"></line>
      ${barras}
    </svg>
  </div>`;
}

function renderRecaudo() {
  const el = document.getElementById('view-recaudo');
  const r = RECAUDO_DATA;
  const detalle = r.detalle || []; // ya viene agrupado por fecha+cliente+kam desde el backend

  let filas = detalle;
  if (RECAUDO_MES_SEL) {
    filas = filas.filter(f => f.fecha_recaudo && (new Date(f.fecha_recaudo + 'T00:00:00').getMonth() + 1) === RECAUDO_MES_SEL);
  }
  if (RECAUDO_SEMANA_SEL) {
    filas = filas.filter(f => f.fecha_recaudo && inicioSemanaISO(f.fecha_recaudo) === RECAUDO_SEMANA_SEL);
  }
  if (RECAUDO_RAZON_SOCIAL) {
    filas = filas.filter(f => f.razon_social_cliente === RECAUDO_RAZON_SOCIAL);
  }
  // Base para "Totales por KAM": respeta Mes/Semana/Razón Social, pero NO el propio filtro de KAM,
  // para poder seguir viendo y sumando otros KAMs a la selección múltiple.
  const filasParaTablaKam = filas;
  if (RECAUDO_KAM_SEL && RECAUDO_KAM_SEL.length) {
    filas = filas.filter(f => RECAUDO_KAM_SEL.includes(f.vendedor));
  }

  const mesesConDatos = [...new Set(detalle.filter(f => f.fecha_recaudo).map(f => new Date(f.fecha_recaudo + 'T00:00:00').getMonth() + 1))].sort((a, b) => a - b);
  const kamsDisponibles = [...new Set(detalle.map(f => f.vendedor).filter(Boolean))].sort();
  const razonesSociales = [...new Set(detalle.map(f => f.razon_social_cliente).filter(Boolean))].sort();
  const semanas = r.semanal || [];

  const mesesRec = (r.mensual || []).filter(m => (m.total || 0) > 0);
  const promedioRecaudoMes = mesesRec.length ? Math.round(mesesRec.reduce((a, m) => a + m.total, 0) / mesesRec.length) : 0;

  let html = renderBarraFiltros([
    { id: 'kam', label: 'KAM', valor: RECAUDO_KAM_SEL, etiquetaDe: v => titleCase(v) },
    { id: 'razonsocial', label: 'Razón social', valor: RECAUDO_RAZON_SOCIAL || null },
    { id: 'semana', label: 'Semana', valor: RECAUDO_SEMANA_SEL || null, valorMostrar: RECAUDO_SEMANA_SEL ? `S${semanas.findIndex(s => s.semana === RECAUDO_SEMANA_SEL) + 1}` : null }
  ]);

  html += `<div class="kpis">
    <div class="kpi"><div class="label">Recaudo Total Año</div><div class="value">${money(r.total_anio)}</div></div>
    <div class="kpi"><div class="label">Recaudo Total Mes</div><div class="value">${money(r.total_mes)}</div></div>
    <div class="kpi"><div class="label">Recaudo Última Semana</div><div class="value">${money(r.total_semana)}</div></div>
    <div class="kpi"><div class="label">Promedio Recaudo Mes</div><div class="value">${money(promedioRecaudoMes)}</div></div>
    <div class="kpi"><div class="label">Promedio Recaudo Semanal</div><div class="value">${money(r.promedio_semanal)}</div></div>
  </div>`;

  html += `<div class="card">
    <h2>Recaudo por mes</h2>
    ${renderGraficaRecaudoMensual(r.mensual || [])}
    <div style="display:flex;gap:14px;justify-content:center;font-size:11px;color:var(--text-dim);margin-top:6px;">
      <span><span style="display:inline-block;width:9px;height:9px;background:var(--neon);border-radius:2px;"></span> Recaudo del mes</span>
    </div>
  </div>`;

  html += `<div class="card">
    <h2>Recaudo semanal (lunes a domingo) — clic en una barra para filtrar</h2>
    ${renderGraficaRecaudoSemanal(semanas)}
    <div style="display:flex;gap:14px;justify-content:center;font-size:11px;color:var(--text-dim);margin-top:6px;">
      <span><span style="display:inline-block;width:9px;height:9px;background:var(--neon);border-radius:2px;"></span> Recaudo de la semana</span>
    </div>
  </div>`;

  html += `<div class="card" style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-end;">
    <div style="display:flex;flex-direction:column;">
      <label style="font-size:10px;color:var(--text-dim);margin-bottom:4px;letter-spacing:1px;">MES</label>
      <select id="recaudoMesSel" style="padding:8px 10px;height:38px;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;font-family:inherit;font-size:13px;">
        <option value="">Todos</option>
        ${mesesConDatos.map(m => `<option value="${m}" ${RECAUDO_MES_SEL === m ? 'selected' : ''}>${MESES[m - 1]}</option>`).join('')}
      </select>
    </div>
    <div style="display:flex;flex-direction:column;">
      <label style="font-size:10px;color:var(--text-dim);margin-bottom:4px;letter-spacing:1px;">SEMANA</label>
      <select id="recaudoSemanaSel" style="padding:8px 10px;height:38px;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;font-family:inherit;font-size:13px;">
        <option value="">Todas</option>
        ${semanas.map((s, i) => `<option value="${s.semana}" ${RECAUDO_SEMANA_SEL === s.semana ? 'selected' : ''}>S${i + 1} · ${formatearSemanaLabel(s.semana)}</option>`).join('')}
      </select>
    </div>
    <div style="display:flex;flex-direction:column;">
      <label style="font-size:10px;color:var(--text-dim);margin-bottom:4px;letter-spacing:1px;">RAZÓN SOCIAL CLIENTE</label>
      <select id="recaudoRazonSocialSel" style="padding:8px 10px;height:38px;min-width:260px;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;font-family:inherit;font-size:13px;">
        <option value="">Todos</option>
        ${razonesSociales.map(rs => `<option value="${esc(rs)}" ${RECAUDO_RAZON_SOCIAL === rs ? 'selected' : ''}>${esc(rs)}</option>`).join('')}
      </select>
    </div>
  </div>`;

  const totalesPorKam = {};
  filasParaTablaKam.forEach(f => { totalesPorKam[f.vendedor] = (totalesPorKam[f.vendedor] || 0) + (f.credito_pcga || 0); });
  const totalFiltrado = filasParaTablaKam.reduce((acc, f) => acc + (f.credito_pcga || 0), 0);
  const kamsConDatosFiltrados = [...new Set(filasParaTablaKam.map(f => f.vendedor).filter(Boolean))];
  html += `<div class="card"><h2>Totales por KAM (clic para filtrar, varios a la vez)</h2><table><tr><th>KAM</th><th class="num">Recaudo</th><th class="num">% Aporte</th></tr>`;
  kamsDisponibles.sort((a, b) => (totalesPorKam[b] || 0) - (totalesPorKam[a] || 0)).forEach(k => {
    if (!kamsConDatosFiltrados.includes(k)) return; // no mostrar KAM sin recaudo dentro del filtro activo (mes/semana/razón social)
    const activo = (RECAUDO_KAM_SEL || []).includes(k);
    const pctAporte = totalFiltrado ? ((totalesPorKam[k] / totalFiltrado) * 100).toFixed(1) : '0.0';
    html += `<tr class="fila-kam-recaudo" data-kam="${(k || '').replace(/"/g, '&quot;')}" style="cursor:pointer;${activo ? 'background:#2a2e24;border-left:3px solid var(--neon);' : ''}"><td>${esc(titleCase(k))}</td><td class="num money">${money(totalesPorKam[k])}</td><td class="num" data-val="${pctAporte}">${pctAporte}%</td></tr>`;
  });
  html += '</table></div>';

  const filasOrdenadas = [...filas].sort((a, b) => (b.fecha_recaudo || '').localeCompare(a.fecha_recaudo || ''));
  html += `<div class="card"><h2>Detalle de recaudo por cliente y día (${filasOrdenadas.length.toLocaleString('es-CO')} registros)</h2><table><tr><th>Fecha</th><th>Nit Cliente</th><th>Razón Social Cliente</th><th>KAM</th><th class="num">Crédito PCGA</th></tr>`;
  filasOrdenadas.forEach(f => {
    html += `<tr><td>${esc(f.fecha_recaudo || '')}</td><td>${esc(f.cliente_nit || '')}</td><td>${esc(f.razon_social_cliente || '')}</td><td>${esc(titleCase(f.vendedor || ''))}</td><td class="num money">${money(f.credito_pcga)}</td></tr>`;
  });
  html += '</table></div>';

  el.innerHTML = html;
  autoFitKpis();
  habilitarOrdenTablas(el);

  el.querySelectorAll('.fila-kam-recaudo').forEach(fila => {
    fila.addEventListener('click', () => {
      const actuales = RECAUDO_KAM_SEL || [];
      RECAUDO_KAM_SEL = actuales.includes(fila.dataset.kam) ? actuales.filter(v => v !== fila.dataset.kam) : [...actuales, fila.dataset.kam];
      renderRecaudo();
    });
  });

  el.querySelectorAll('.barra-recaudo-semana').forEach(g => {
    g.addEventListener('click', () => {
      RECAUDO_SEMANA_SEL = (RECAUDO_SEMANA_SEL === g.dataset.semana) ? null : g.dataset.semana;
      renderRecaudo();
    });
  });

  activarBarraFiltros(el, {
    kam: (v) => { RECAUDO_KAM_SEL = (RECAUDO_KAM_SEL || []).filter(x => x !== v); renderRecaudo(); },
    razonsocial: () => { RECAUDO_RAZON_SOCIAL = ''; renderRecaudo(); },
    semana: () => { RECAUDO_SEMANA_SEL = null; renderRecaudo(); }
  }, () => { RECAUDO_KAM_SEL = []; RECAUDO_MES_SEL = null; RECAUDO_SEMANA_SEL = null; RECAUDO_RAZON_SOCIAL = ''; renderRecaudo(); });

  const selMes = document.getElementById('recaudoMesSel');
  if (selMes) selMes.addEventListener('change', () => { RECAUDO_MES_SEL = selMes.value ? parseInt(selMes.value) : null; renderRecaudo(); });

  const selSemana = document.getElementById('recaudoSemanaSel');
  if (selSemana) selSemana.addEventListener('change', () => { RECAUDO_SEMANA_SEL = selSemana.value || null; renderRecaudo(); });

  const selRazon = document.getElementById('recaudoRazonSocialSel');
  if (selRazon) selRazon.addEventListener('change', () => { RECAUDO_RAZON_SOCIAL = selRazon.value || ''; renderRecaudo(); });
}

async function mostrarFacturasCarteraMulti() {
  const el = document.getElementById('cartera-facturas');
  if (!el) return;
  if (!CARTERA_SUCURSAL_SEL.length) { el.innerHTML = ''; return; }
  el.innerHTML = '<div class="loading">Cargando facturas...</div>';
  const vendedores = CARTERA_SUCURSAL_SEL.map(x => x.vendedor);
  const sucursales = CARTERA_SUCURSAL_SEL.map(x => x.sucursal);
  const r = await rpc('dash_cartera_facturas_multi', { p_token: TOKEN, p_vendedores: vendedores, p_sucursales: sucursales });
  if (!r.ok) { el.innerHTML = ''; return; }
  const facturas = r.data || [];
  const titulo = CARTERA_SUCURSAL_SEL.length === 1
    ? `${CARTERA_SUCURSAL_SEL[0].sucursal} (${titleCase(CARTERA_SUCURSAL_SEL[0].vendedor)})`
    : `${CARTERA_SUCURSAL_SEL.length} sucursales seleccionadas`;
  let html = `<div class="card"><h2>Facturas — ${esc(titulo)}</h2>
    <div style="margin-bottom:10px;"><button id="btnExportarCarteraSel" style="width:auto;padding:8px 16px;">📥 Exportar cartera seleccionada</button></div>
    <table><tr><th>Sucursal</th><th>Nro. documento</th><th>Fecha factura</th><th>Fecha real vencimiento</th><th class="num">Valor</th><th class="num">Días vencido</th></tr>`;
  facturas.forEach(f => {
    const color = colorDiasVencido(f.dias_real_vencido);
    html += `<tr><td>${esc(f.sucursal||'')}</td><td>${esc(f.nro_documento_cruce||'')}</td><td>${f.fecha_docto_cruce||''}</td><td>${f.fecha_real_vencimiento||''}</td><td class="num money">${money(f.total_cop)}</td><td class="num" style="color:${color};font-weight:700;">${f.dias_real_vencido}</td></tr>`;
  });
  html += '</table></div>';
  el.innerHTML = html;
  habilitarOrdenTablas(el);
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  const btnExportar = document.getElementById('btnExportarCarteraSel');
  if (btnExportar) {
    btnExportar.addEventListener('click', () => {
      if (!facturas.length) { alert('No hay facturas en la selección actual.'); return; }
      const facturasOrdenadas = [...facturas].sort((a,b) => (b.dias_real_vencido||0) - (a.dias_real_vencido||0));
      const filas = facturasOrdenadas.map(f => ({
        'Sucursal': f.sucursal || '',
        'Vendedor': titleCase(f.vendedor || ''),
        'Nro. documento': f.nro_documento_cruce || '',
        'Fecha factura': f.fecha_docto_cruce || '',
        'Fecha real vencimiento': f.fecha_real_vencimiento || '',
        'Valor': f.total_cop || 0,
        'Días vencido': f.dias_real_vencido,
        'Estado': (f.dias_real_vencido||0) >= 1 ? 'Vencida' : 'No vencida'
      }));
      const ws = XLSX.utils.json_to_sheet(filas);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Cartera');
      const fecha = new Date().toISOString().slice(0,10);
      XLSX.writeFile(wb, `Cartera_Seleccionada_${fecha}.xlsx`);
    });
  }
}

function barraSigno(items, labelKey, valueKey) {
  const maxAbs = Math.max(...items.map(i => Math.abs(i[valueKey]||0)), 1);
  const filaAltura = 26;
  let filas = '';
  items.forEach(it => {
    const v = it[valueKey] || 0;
    const color = v >= 0 ? '#4ade80' : '#ff6b6b';
    const ancho = Math.max(2, (Math.abs(v)/maxAbs) * 55);
    filas += `<div style="display:flex;align-items:center;gap:6px;height:${filaAltura}px;">
      <div style="width:150px;font-size:11px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex-shrink:0;" title="${esc(it[labelKey]||'')}">${esc(it[labelKey]||'')}</div>
      <div style="flex:1;background:#333630;border-radius:3px;height:14px;">
        <div style="width:${ancho}%;height:100%;background:${color};border-radius:3px;"></div>
      </div>
      <div style="width:130px;font-size:11px;color:${color};font-weight:700;text-align:right;flex-shrink:0;">${v>=0?'+':''}${money(v)}</div>
    </div>`;
  });
  return `<div>${filas}</div>`;
}

let TABLERO_MES = null;
let TABLERO_EXCLUIDAS_CACHE = {};

async function cargarExcluidas() {
  const r = await rpc('dash_exclusiones_leer', { p_token: TOKEN });
  return (r.ok && Array.isArray(r.excluidas)) ? r.excluidas : [];
}

async function guardarExcluidas(arr) {
  return await rpc('dash_exclusiones_guardar', { p_token: TOKEN, p_excluidas: arr });
}

function cargarExcluidasStorage(mes) {
  try { return JSON.parse(localStorage.getItem('brk_remisiones_excluidas_mes_' + mes) || '[]'); }
  catch(e) { return []; }
}
function guardarExcluidasStorage(mes, arr) {
  localStorage.setItem('brk_remisiones_excluidas_mes_' + mes, JSON.stringify(arr));
}

async function loadTableroControl(mesParam) {
  const el = document.getElementById('view-tablerocontrol');
  const mes = mesParam || TABLERO_MES || (mesMaxAnio());
  TABLERO_MES = mes;
  el.innerHTML = '<div class="loading">Cargando tablero de control...</div>';

  const excluidas = await cargarExcluidas();
  const r = await rpc('dash_tablero_control', { p_token: TOKEN, p_mes: parseInt(mes), p_anio: ANIO, p_remisiones_excluidas: excluidas });
  if (!r.ok) { el.innerHTML = '<div class="loading">Sesión expirada.</div>'; return; }

  const factTotal = (r.general.facturado||0) + (r.general.remisiones||0);
  const deberiaHoy = r.dias_habiles_totales ? (r.presupuesto_mes / r.dias_habiles_totales) * r.dias_habiles_corridos : 0;
  const faltanteHoy = factTotal - deberiaHoy;
  const faltante100 = factTotal - r.presupuesto_mes;
  const pctCumpl = r.presupuesto_mes ? Math.round((factTotal / r.presupuesto_mes) * 1000)/10 : 0;

  const porKam = (r.por_kam || []).map(k => {
    const deberiaHoyKam = r.dias_habiles_totales ? (k.presupuesto / r.dias_habiles_totales) * r.dias_habiles_corridos : 0;
    return {
      vendedor: k.vendedor,
      presupuesto: k.presupuesto || 0,
      fact_remas: k.fact_remas,
      faltante_hoy: k.fact_remas - deberiaHoyKam,
      faltante_100: k.fact_remas - k.presupuesto,
      pct_cumpl: k.presupuesto ? Math.round((k.fact_remas / k.presupuesto) * 1000)/10 : 0
    };
  });

  const colorFaltante = (v) => v >= 0 ? '#4ade80' : '#ff6b6b';

  // Días hábiles del mes: todos los días excepto domingos y festivos de Colombia (cálculo en la BD).
  // Festivos = días del mes − domingos − días hábiles.
  const mesNum = parseInt(mes);
  const diasMes = new Date(ANIO, mesNum, 0).getDate();
  let domingosMes = 0;
  for (let d = 1; d <= diasMes; d++) if (new Date(ANIO, mesNum - 1, d).getDay() === 0) domingosMes++;
  const dhTotales = r.dias_habiles_totales || 0;
  const dhCorridos = r.dias_habiles_corridos || 0;
  const dhRestantes = Math.max(dhTotales - dhCorridos, 0);
  // Festivos que restan día hábil (excluye los que caen en domingo). Fechas vienen de la BD (festivos_mes).
  const festivosFechas = (Array.isArray(r.festivos_mes) ? r.festivos_mes : [])
    .map(f => parseInt(String(f).slice(8, 10)))
    .filter(d => d && new Date(ANIO, mesNum - 1, d).getDay() !== 0)
    .sort((a, b) => a - b);
  const festivosMes = Array.isArray(r.festivos_mes) ? festivosFechas.length : Math.max(diasMes - domingosMes - dhTotales, 0);
  const festivosTxt = festivosFechas.length
    ? (festivosFechas.length > 1 ? festivosFechas.slice(0, -1).join(', ') + ' y ' + festivosFechas[festivosFechas.length - 1] : String(festivosFechas[0])) + ' ' + MESES[mesNum - 1].toLowerCase()
    : '';

  // Facturación requerida por día hábil, por KAM (solo KAM con presupuesto en el mes)
  const kamsDia = porKam.filter(k => k.presupuesto > 0).sort((a, b) => b.presupuesto - a.presupuesto);
  const totDia = kamsDia.reduce((t, k) => { t.ppto += k.presupuesto; t.fact += k.fact_remas; return t; }, { ppto: 0, fact: 0 });
  const celdaRequerido = (ppto, fact) => {
    const falta = ppto - fact;
    if (falta <= 0) return { txt: 'Cumplido', val: 0, color: '#4ade80' };
    if (!dhRestantes) return { txt: '—', val: falta, color: 'var(--text-dim)' };
    const v = falta / dhRestantes;
    return { txt: money(v), val: v, color: '#ff6b6b' };
  };
  const filaDia = (nombre, ppto, fact, total) => {
    const falta = Math.max(ppto - fact, 0);
    const req = celdaRequerido(ppto, fact);
    const metaDia = dhTotales ? ppto / dhTotales : 0;
    return `<tr${total ? ' class="fila-total" style="font-weight:700;"' : ''}><td>${esc(nombre)}</td>
      <td class="num" data-val="${ppto}">${money(ppto)}</td>
      <td class="num" data-val="${metaDia}">${money(metaDia)}</td>
      <td class="num" data-val="${fact}">${money(fact)}</td>
      <td class="num" data-val="${falta}">${money(falta)}</td>
      <td class="num" data-val="${req.val}" style="color:${req.color};font-weight:700;">${req.txt}</td></tr>`;
  };

  let html = `<div class="card" style="padding:12px 20px;margin-bottom:16px;display:flex;align-items:center;gap:12px;">
    <span style="font-size:12px;color:var(--text-dim);">Mes:</span>
    <select id="tcMes" class="estado">${optMeses(mes)}</select>
    <button id="tcFiltrar" style="width:auto;padding:6px 14px;font-size:12px;">Ver</button>
    <span style="margin-left:auto;font-size:11px;color:var(--text-dim);">${excluidas.length} remisión(es) excluida(s) del cierre — ver abajo</span>
  </div>`;

  html += `<div class="kpis">
    <div class="kpi"><div class="label">Presupuesto</div><div class="value">${money(r.presupuesto_mes)}</div></div>
    <div class="kpi"><div class="label">Fact + Remas - NC</div><div class="value">${money(factTotal)}</div></div>
    <div class="kpi"><div class="label">Faltante a hoy</div><div class="value" style="color:${colorFaltante(faltanteHoy)};">${faltanteHoy>=0?'+':''}${money(faltanteHoy)}</div></div>
    <div class="kpi"><div class="label">Faltante 100%</div><div class="value" style="color:${colorFaltante(faltante100)};">${faltante100>=0?'+':''}${money(faltante100)}</div></div>
    <div class="kpi"><div class="label">% Cumplimiento</div><div class="value" style="color:${colorFaltante(pctCumpl-100)};">${pctCumpl}%</div></div>
  </div>`;

  html += `<div class="kpis" style="margin-top:12px;">
    <div class="kpi" style="border-color:var(--neon);"><div class="label">Días hábiles del mes</div><div class="value" style="color:var(--neon);">${dhTotales}</div></div>
    <div class="kpi"><div class="label">Transcurridos</div><div class="value">${dhCorridos}</div></div>
    <div class="kpi"><div class="label">Restantes</div><div class="value">${dhRestantes}</div></div>
    <div class="kpi"><div class="label">Festivos del mes</div><div class="value">${festivosMes}</div>${festivosTxt ? `<div style="font-size:11px;color:var(--text-dim);margin-top:2px;">${esc(festivosTxt)}</div>` : ''}</div>
  </div>
  <p style="font-size:11px;color:var(--text-dim);margin:6px 0 16px;">Día hábil = todos los días excepto domingos y festivos de Colombia. "Transcurridos" incluye hoy.</p>`;

  const porKamOrdenFijo = porKam.slice().sort((a,b) => b.fact_remas - a.fact_remas);

  html += `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:16px;">
    <div class="card"><h2>Fact + Remas - NC por KAM</h2>${barraSigno(porKamOrdenFijo, 'vendedor', 'fact_remas')}</div>
    <div class="card"><h2>% Cumplimiento por KAM</h2><table><tr><th>KAM</th><th class="num">% Cumpl.</th></tr>
      ${porKamOrdenFijo.map(k => `<tr><td>${esc(titleCase(k.vendedor))}</td><td class="num" data-val="${k.pct_cumpl}" style="color:${colorCumplimientoKam(k.pct_cumpl)};font-weight:700;">${k.pct_cumpl}%</td></tr>`).join('')}
    </table></div>
  </div>`;

  html += `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:16px;margin-top:16px;">
    <div class="card"><h2>Faltante a hoy por KAM</h2>${barraSigno(porKamOrdenFijo, 'vendedor', 'faltante_hoy')}</div>
    <div class="card"><h2>Faltante para 100% por KAM</h2>${barraSigno(porKamOrdenFijo, 'vendedor', 'faltante_100')}</div>
  </div>`;

  // Selector de remisiones a incluir/excluir del cierre
  const remisiones = r.remisiones_mes || [];
  const gruposRem = {};
  remisiones.forEach(rm => {
    const clave = (rm.cliente||'') + '||' + (rm.sucursal_factura||'');
    if (!gruposRem[clave]) gruposRem[clave] = { cliente: rm.cliente, sucursal_factura: rm.sucursal_factura, vendedor: rm.vendedor, total: 0, docs: [] };
    gruposRem[clave].total += rm.valor_subtotal;
    gruposRem[clave].docs.push(rm.nro_documento);
  });
  const gruposRemArr = Object.values(gruposRem).sort((a,b) => b.total - a.total);

  html += `<div class="card" style="margin-top:16px;border-color:var(--neon);"><h2>Facturación requerida por día hábil — por KAM</h2>
    <p style="font-size:11px;color:var(--text-dim);margin:0 0 8px;">Meta por día = presupuesto del mes ÷ días hábiles. Requerido por día restante = lo que falta (Fact + Remas − NC vs. presupuesto) ÷ días hábiles restantes. Se recalcula con las remisiones que marques abajo.</p>
    <div style="overflow-x:auto;"><table><tr><th>KAM</th><th class="num">Presupuesto</th><th class="num">Meta por día hábil</th><th class="num">Fact + Remas</th><th class="num">Falta</th><th class="num">Requerido por día restante</th></tr>
    ${kamsDia.length ? kamsDia.map(k => filaDia(titleCase(k.vendedor), k.presupuesto, k.fact_remas, false)).join('') + filaDia('Total', totDia.ppto, totDia.fact, true) : '<tr><td colspan="6" style="color:var(--text-dim);">Sin presupuesto cargado para este mes.</td></tr>'}
    </table></div>
  </div>`;

  html += `<div class="card" style="margin-top:16px;"><h2>Remisiones del mes por sucursal — desmarca las que NO se van a facturar (se recalcula al instante)</h2>
    <div style="max-height:340px;overflow-y:auto;">
    <table><tr><th style="width:40px;"></th><th>Cliente</th><th>Sucursal</th><th>Vendedor</th><th class="num"># Remisiones</th><th class="num">Valor total</th></tr>
    ${gruposRemArr.map((g, i) => {
      const clave = (g.cliente||'') + '|||' + (g.sucursal_factura||'');
      const marcado = !excluidas.includes(clave);
      return `<tr><td><input type="checkbox" class="chk-remision-grupo" data-idx="${i}" ${marcado?'checked':''} ${ROL!=='admin'?'disabled':''}></td><td>${esc(g.cliente)}</td><td>${esc(g.sucursal_factura||'')}</td><td>${esc(titleCase(g.vendedor||''))}</td><td class="num">${g.docs.length}</td><td class="num money">${money(g.total)}</td></tr>`;
    }).join('')}
    </table></div>
    ${ROL==='admin' ? `<div style="margin-top:10px;display:flex;gap:10px;">
      <button id="tcMarcarTodas" style="width:auto;padding:6px 14px;font-size:12px;background:transparent;border:1px solid var(--dust);color:var(--text-dim);">Marcar todas</button>
      <button id="tcDesmarcarTodas" style="width:auto;padding:6px 14px;font-size:12px;background:transparent;border:1px solid var(--dust);color:var(--text-dim);">Desmarcar todas</button>
    </div>` : '<p style="font-size:11px;color:var(--text-dim);margin-top:8px;">Solo el Administrador puede modificar esta selección.</p>'}
  </div>`;

  el.innerHTML = html;
  autoFitKpis();
  habilitarOrdenTablas(el);

  document.getElementById('tcFiltrar').addEventListener('click', () => {
    loadTableroControl(document.getElementById('tcMes').value);
  });

  el.querySelectorAll('.chk-remision-grupo').forEach(chk => {
    chk.addEventListener('change', async () => {
      const grupo = gruposRemArr[parseInt(chk.dataset.idx)];
      const clave = (grupo.cliente||'') + '|||' + (grupo.sucursal_factura||'');
      const excluidasActuales = excluidas.slice();
      const idx = excluidasActuales.indexOf(clave);
      if (chk.checked && idx >= 0) excluidasActuales.splice(idx, 1);
      if (!chk.checked && idx < 0) excluidasActuales.push(clave);
      await guardarExcluidas(excluidasActuales);
      loadTableroControl(mes);
    });
  });
  const btnMarcar = document.getElementById('tcMarcarTodas');
  if (btnMarcar) btnMarcar.addEventListener('click', async () => { await guardarExcluidas([]); loadTableroControl(mes); });
  const btnDesmarcar = document.getElementById('tcDesmarcarTodas');
  if (btnDesmarcar) btnDesmarcar.addEventListener('click', async () => { await guardarExcluidas(gruposRemArr.map(g => (g.cliente||'')+'|||'+(g.sucursal_factura||''))); loadTableroControl(mes); });
}

const NOMBRES_ROL = { admin: 'Administrador', colaborador: 'Colaborador', gerencia: 'Gerencia General' };

const KAMS_CONOCIDOS = ['PEREZ RAMIREZ JHONATAN ALEXANDER','FRANCO ARBOLEDA MARIA ISABEL','LONDOÑO MEJIA JOSE GLEISON','PEREZ SUATERNA DAYAN ESTEFANY','BEDOYA VELASQUEZ JORGE ESTEBAN','GOMEZ RODRIGUEZ CARLOS ANDRES','LERMA AGUDELO MICHAEL ANDREA'];

function checksKam(idPrefijo, seleccionados) {
  seleccionados = seleccionados || [];
  return KAMS_CONOCIDOS.map(k => `
    <label style="display:flex;align-items:center;gap:6px;font-size:12px;padding:3px 0;">
      <input type="checkbox" class="${idPrefijo}-chk" value="${k}" ${seleccionados.includes(k)?'checked':''}>
      ${titleCase(k)}
    </label>`).join('');
}

async function loadUsuarios() {
  const el = document.getElementById('view-usuarios');
  el.innerHTML = '<div class="loading">Cargando usuarios...</div>';
  const r = await rpc('dash_usuarios_listar', { p_token: TOKEN });
  if (!r.ok) { el.innerHTML = `<div class="loading">${r.error || 'Sin acceso.'}</div>`; return; }

  let html = `<div class="card"><h2>Crear nuevo usuario</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;">
      <input type="email" id="nuEmail" placeholder="correo@brkbrakes.com">
      <input type="password" id="nuPassword" placeholder="contraseña temporal">
      <input type="text" id="nuNombre" placeholder="Nombre a mostrar">
      <select id="nuRol" class="estado">
        <option value="colaborador">Colaborador</option>
        <option value="gerencia">Gerencia General</option>
        <option value="logistica">Logística</option>
        <option value="admin">Administrador</option>
      </select>
    </div>
    <div style="margin-top:10px;">
      <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px;">KAM asignado(s) — solo aplica para Colaborador, puedes elegir varios</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:2px;background:#2c3126;padding:8px;border-radius:6px;">${checksKam('nu', [])}</div>
    </div>
    <button id="nuCrear" style="width:auto;margin-top:10px;">Crear usuario</button>
    <div id="nuEstado" style="margin-top:10px;font-size:12px;color:var(--text-dim);"></div>
  </div>`;

  html += '<div class="card"><h2>Usuarios existentes</h2><table><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>KAM asignado</th><th>Bloqueado</th><th>Acciones</th></tr>';
  (r.data || []).forEach(u => {
    const kams = (u.kam_asignados||[]).map(k=>titleCase(k)).join(', ') || '—';
    html += `<tr>
      <td>${esc(u.nombre)}</td><td>${esc(u.email)}</td><td>${NOMBRES_ROL[u.rol]||u.rol}</td><td>${kams}</td>
      <td>${u.locked ? '🔒 Sí' : 'No'}</td>
      <td><button class="btn-editar-user" data-id="${u.id}" style="width:auto;padding:4px 10px;font-size:11px;">Editar</button></td>
    </tr>`;
  });
  html += '</table></div>';
  html += '<div id="editar-usuario-panel"></div>';
  html += `<div class="card" style="margin-top:16px;">
    <h2>Matriz de permisos por rol</h2>
    <p style="font-size:12px;color:var(--text-dim);margin-bottom:12px;">Los cambios se guardan al instante. Admin siempre ve todo y no se puede modificar.</p>
    <div id="matriz-permisos-contenido"><div class="loading">Cargando...</div></div>
  </div>`;

  el.innerHTML = html;
  habilitarOrdenTablas(el);
  loadMatrizPermisos();

  document.getElementById('nuCrear').addEventListener('click', async () => {
    const email = document.getElementById('nuEmail').value.trim();
    const password = document.getElementById('nuPassword').value;
    const nombre = document.getElementById('nuNombre').value.trim();
    const rol = document.getElementById('nuRol').value;
    const kams = Array.from(el.querySelectorAll('.nu-chk:checked')).map(c => c.value);
    const estado = document.getElementById('nuEstado');
    if (!email || !password || !nombre) { estado.innerHTML = '<span style="color:#ff6b6b;">Completa correo, contraseña y nombre.</span>'; return; }
    const res = await rpc('dash_usuarios_crear', { p_token: TOKEN, p_email: email, p_password: password, p_nombre: nombre, p_rol: rol, p_kam_asignados: kams });
    if (res.ok) { estado.innerHTML = '<span style="color:#4ade80;">✓ Usuario creado.</span>'; loadUsuarios(); }
    else { estado.innerHTML = `<span style="color:#ff6b6b;">${res.error}</span>`; }
  });

  el.querySelectorAll('.btn-editar-user').forEach(btn => {
    btn.addEventListener('click', () => abrirEditorUsuario(btn.dataset.id, r.data));
  });
}

function abrirEditorUsuario(userId, usuarios) {
  const u = usuarios.find(x => x.id === userId);
  const panel = document.getElementById('editar-usuario-panel');
  const esSuperAdmin = u.email === 'carlos.gomez@brkbrakes.com';
  panel.innerHTML = `<div class="card" style="border:1px solid var(--neon);">
    <h2>Editar — ${esc(u.nombre)}</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;">
      <div>
        <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px;">Rol</div>
        <select id="edRol" class="estado" ${esSuperAdmin?'disabled':''}>
          <option value="colaborador" ${u.rol==='colaborador'?'selected':''}>Colaborador</option>
          <option value="gerencia" ${u.rol==='gerencia'?'selected':''}>Gerencia General</option>
          <option value="logistica" ${u.rol==='logistica'?'selected':''}>Logística</option>
          <option value="admin" ${u.rol==='admin'?'selected':''}>Administrador</option>
        </select>
      </div>
      <div>
        <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px;">Nueva contraseña (dejar vacío para no cambiar)</div>
        <input type="password" id="edPassword" placeholder="Nueva contraseña">
      </div>
      <div>
        <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px;">Estado</div>
        <select id="edLocked" class="estado" ${esSuperAdmin?'disabled':''}>
          <option value="false" ${!u.locked?'selected':''}>Activo</option>
          <option value="true" ${u.locked?'selected':''}>Bloqueado</option>
        </select>
      </div>
    </div>
    <div style="margin-top:10px;">
      <div style="font-size:11px;color:var(--text-dim);margin-bottom:4px;">KAM asignado(s)</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:2px;background:#2c3126;padding:8px;border-radius:6px;">${checksKam('ed', u.kam_asignados||[])}</div>
    </div>
    <div style="margin-top:12px;display:flex;gap:10px;">
      <button id="edGuardar" style="width:auto;">Guardar cambios</button>
      <button id="edCancelar" style="width:auto;background:transparent;border:1px solid var(--dust);color:var(--text-dim);">Cancelar</button>
      ${!esSuperAdmin ? `<button id="edEliminar" style="width:auto;background:transparent;border:1px solid #ff6b6b;color:#ff6b6b;margin-left:auto;">Eliminar usuario</button>` : ''}
    </div>
    <div id="edEstado" style="margin-top:10px;font-size:12px;color:var(--text-dim);"></div>
  </div>`;
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  document.getElementById('edGuardar').addEventListener('click', async () => {
    const rol = document.getElementById('edRol').value;
    const password = document.getElementById('edPassword').value;
    const locked = document.getElementById('edLocked').value === 'true';
    const kams = Array.from(panel.querySelectorAll('.ed-chk:checked')).map(c => c.value);
    const estado = document.getElementById('edEstado');

    const res = await rpc('dash_usuarios_editar', { p_token: TOKEN, p_user_id: userId, p_rol: esSuperAdmin?null:rol, p_kam_asignados: kams, p_locked: esSuperAdmin?null:locked });
    if (!res.ok) { estado.innerHTML = `<span style="color:#ff6b6b;">${res.error}</span>`; return; }

    if (password) {
      const res2 = await rpc('dash_usuarios_cambiar_password_admin', { p_token: TOKEN, p_user_id: userId, p_password_nueva: password });
      if (!res2.ok) { estado.innerHTML = `<span style="color:#ff6b6b;">${res2.error}</span>`; return; }
    }
    estado.innerHTML = '<span style="color:#4ade80;">✓ Cambios guardados.</span>';
    loadUsuarios();
  });
  document.getElementById('edCancelar').addEventListener('click', () => { panel.innerHTML = ''; });
  const btnEliminar = document.getElementById('edEliminar');
  if (btnEliminar) btnEliminar.addEventListener('click', async () => {
    if (!confirm(`¿Eliminar al usuario ${u.nombre}? Esta acción no se puede deshacer.`)) return;
    const res = await rpc('dash_usuarios_eliminar', { p_token: TOKEN, p_user_id: userId });
    if (res.ok) loadUsuarios(); else alert(res.error || 'Error');
  });
}

async function loadMatrizPermisos() {
  const el = document.getElementById('matriz-permisos-contenido');
  if (!el) return;
  el.innerHTML = '<div class="loading">Cargando permisos...</div>';

  const r = await rpc('dash_permisos_leer', { p_token: TOKEN });
  if (!r.ok) { el.innerHTML = `<div style="color:#ff6b6b;">${r.error}</div>`; return; }

  const TABS_LABELS = {
    okr: 'OKR', okrkam: 'OKR KAM', kam: 'KAM', ejecutivo: 'Directivo', margen: 'Margen', dso: 'DSO', tablerocontrol: 'Tablero de Control', ruta: 'Ruta',
    remisiones: 'Remisiones', cartera: 'Cartera', recaudo: 'Recaudo', facilitadores: 'Facilitadores',
    nps: 'NPS', oportunidades: 'Oportunidades', tipoa: 'Aliados Tipo A', clientes: 'Clientes',
    segmentacion: 'Segmentación', perdidos: 'Recuperación', ticket: 'Ticket Promedio',
    portafolio: 'Portafolio', planes: 'Planes de acción'
  };

  const permisos = r.permisos || [];
  const roles = [...new Set(permisos.map(p => p.rol))].sort();
  const tabs = Object.keys(TABS_LABELS);

  // Construir mapa rol→tab→permitido
  const mapa = {};
  permisos.forEach(p => {
    if (!mapa[p.rol]) mapa[p.rol] = {};
    mapa[p.rol][p.tab] = p.permitido;
  });

  let html = `<div style="overflow-x:auto;"><table style="min-width:600px;border-collapse:collapse;font-size:12px;">
    <tr>
      <th style="text-align:left;padding:8px 12px;color:var(--text-dim);border-bottom:1px solid var(--dust);">Botón / Tab</th>
      <th style="padding:8px 16px;color:var(--neon);border-bottom:1px solid var(--dust);text-align:center;">ADMIN<br><span style="font-size:10px;color:var(--text-dim);">(siempre ✓)</span></th>
      ${roles.map(rol => `<th style="padding:8px 16px;color:var(--silver);border-bottom:1px solid var(--dust);text-align:center;">${esc(rol.toUpperCase())}</th>`).join('')}
    </tr>`;

  tabs.forEach(tab => {
    html += `<tr style="border-bottom:1px solid #333630;">
      <td style="padding:8px 12px;color:var(--text);">${esc(TABS_LABELS[tab])}</td>
      <td style="text-align:center;padding:8px 16px;"><span style="color:var(--neon);">✓</span></td>
      ${roles.map(rol => {
        const checked = mapa[rol]?.[tab] ? 'checked' : '';
        return `<td style="text-align:center;padding:8px 16px;">
          <input type="checkbox" ${checked}
            data-rol="${esc(rol)}" data-tab="${esc(tab)}"
            style="width:16px;height:16px;cursor:pointer;"
            class="chk-permiso">
        </td>`;
      }).join('')}
    </tr>`;
  });

  html += `</table></div>
  <div style="margin-top:12px;display:flex;align-items:center;gap:16px;flex-wrap:wrap;">
    <div id="permiso-estado" style="font-size:12px;color:var(--text-dim);min-height:16px;"></div>
  </div>`;

  // Sección agregar rol
  html += `<div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--dust);display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
    <span style="font-size:12px;color:var(--text-dim);">Nuevo rol:</span>
    <input type="text" id="nuevoRolInput" placeholder="ej: supervisor" style="width:160px;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;padding:6px 10px;font-family:inherit;font-size:12px;">
    <button id="btnAgregarRol" style="width:auto;padding:6px 14px;font-size:12px;">Agregar rol</button>
  </div>`;

  el.innerHTML = html;

  // Handler checkboxes — guardar al instante
  el.querySelectorAll('.chk-permiso').forEach(chk => {
    chk.addEventListener('change', async () => {
      const estado = document.getElementById('permiso-estado');
      estado.textContent = 'Guardando...';
      const res = await rpc('dash_permiso_guardar', {
        p_token: TOKEN,
        p_rol: chk.dataset.rol,
        p_tab: chk.dataset.tab,
        p_permitido: chk.checked
      });
      estado.textContent = res.ok ? '✓ Guardado' : `Error: ${res.error}`;
      estado.style.color = res.ok ? '#4ade80' : '#ff6b6b';
      setTimeout(() => { estado.textContent = ''; }, 2000);
    });
  });

  // Handler agregar rol
  const btnAgregarRol = el.querySelector('#btnAgregarRol');
  if (btnAgregarRol) {
    btnAgregarRol.addEventListener('click', async () => {
      const nuevoRol = el.querySelector('#nuevoRolInput').value.trim().toLowerCase();
      if (!nuevoRol) return;
      btnAgregarRol.textContent = '...';
      const res = await rpc('dash_permiso_agregar_rol', { p_token: TOKEN, p_nuevo_rol: nuevoRol });
      if (res.ok) { loadMatrizPermisos(); }
      else { alert(res.error || 'Error'); btnAgregarRol.textContent = 'Agregar rol'; }
    });
  }
}

// ============================================================
// NPS — solo admin y gerencia
// ============================================================
let NPS_ANIO = null;
let NPS_TRIMESTRE = null;
let NPS_KAM = null;
let NPS_EMPRESA = null;

const NPS_URL = 'https://brkdashboard.vercel.app/nps.html';

async function loadNps() {
  const el = document.getElementById('view-nps');
  el.innerHTML = '<div class="loading">Cargando NPS...</div>';

  const r = await rpc('dash_nps_metricas', {
    p_token: TOKEN,
    p_anio: NPS_ANIO,
    p_trimestre: NPS_TRIMESTRE,
    p_kam: NPS_KAM,
    p_empresa: NPS_EMPRESA
  });
  if (!r.ok) { el.innerHTML = `<div class="loading">${r.error || 'Sin acceso.'}</div>`; return; }

  const f = r.filtros || {};
  const prom = r.promedios || {};
  const nps = r.nps || {};
  const comentarios = r.respuestas || [];
  const porKam = r.por_kam || [];

  const TRIMESTRES = { 1:'Q1 · Ene-Mar', 2:'Q2 · Abr-Jun', 3:'Q3 · Jul-Sep', 4:'Q4 · Oct-Dic' };
  const opAnios = (f.anios||[]).map(a => `<option value="${a}" ${NPS_ANIO==a?'selected':''}>${a}</option>`).join('');
  const opTrim = [1,2,3,4].map(t => `<option value="${t}" ${NPS_TRIMESTRE==t?'selected':''}>${TRIMESTRES[t]}</option>`).join('');
  const opKam = (f.kams||[]).map(k => `<option value="${k}" ${NPS_KAM==k?'selected':''}>${titleCase(k)}</option>`).join('');
  const opEmp = (f.empresas||[]).map(e => `<option value="${e}" ${NPS_EMPRESA==e?'selected':''}>${titleCase(e)}</option>`).join('');

  const OBJ_SCORE = 4.3;
  const OBJ_NPS = 60;

  const gauge = (val, max, label, obj) => {
    const pct = Math.min(val / max, 1);
    const color = obj ? (val >= obj ? '#4ade80' : '#ff6b6b') : (val >= max*0.8 ? '#4ade80' : val >= max*0.6 ? '#ff9f43' : '#ff6b6b');
    return `<div style="text-align:center;min-width:160px;">
      <svg viewBox="0 0 120 70" width="160" height="95">
        <path d="M10,65 A50,50 0 0,1 110,65" fill="none" stroke="#333" stroke-width="10" stroke-linecap="round"/>
        <path d="M10,65 A50,50 0 0,1 110,65" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round"
          stroke-dasharray="${pct * 157} 157"/>
        <text x="60" y="58" text-anchor="middle" fill="${color}" font-size="18" font-weight="bold" font-family="monospace">${val}</text>
        <text x="60" y="68" text-anchor="middle" fill="#666" font-size="7" font-family="monospace">${label}</text>
      </svg>
    </div>`;
  };

  const gaugeNps = (score, obj) => {
    const pct = Math.max(0, Math.min((score + 100) / 200, 1));
    const color = obj ? (score >= obj ? '#4ade80' : '#ff6b6b') : (score >= 50 ? '#4ade80' : score >= 0 ? '#ff9f43' : '#ff6b6b');
    return `<div style="text-align:center;">
      <svg viewBox="0 0 180 100" width="220" height="120">
        <path d="M15,90 A75,75 0 0,1 165,90" fill="none" stroke="#333" stroke-width="14" stroke-linecap="round"/>
        <path d="M15,90 A75,75 0 0,1 165,90" fill="none" stroke="${color}" stroke-width="14" stroke-linecap="round"
          stroke-dasharray="${pct * 235} 235"/>
        <text x="90" y="82" text-anchor="middle" fill="${color}" font-size="28" font-weight="bold" font-family="monospace">${score !== null ? score : '—'}</text>
        <text x="90" y="96" text-anchor="middle" fill="#666" font-size="9" font-family="monospace">NPS SCORE</text>
      </svg>
    </div>`;
  };

  let html = `
  <!-- FILTROS -->
  <div class="card card-filtros" style="padding:12px 20px;margin-bottom:16px;display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
    <select id="npsSelAnio" style="width:auto;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;padding:6px 10px;font-family:inherit;font-size:12px;">
      <option value="">Todos los años</option>${opAnios}
    </select>
    <select id="npsSelTrim" style="width:auto;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;padding:6px 10px;font-family:inherit;font-size:12px;">
      <option value="">Todos los trimestres</option>${opTrim}
    </select>
    <select id="npsSelKam" style="width:auto;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;padding:6px 10px;font-family:inherit;font-size:12px;">
      <option value="">Todos los KAM</option>${opKam}
    </select>
    <select id="npsSelEmp" style="width:auto;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;padding:6px 10px;font-family:inherit;font-size:12px;">
      <option value="">Todas las empresas</option>${opEmp}
    </select>
    <span style="font-size:12px;color:var(--text-dim);">${r.total || 0} respuestas</span>
  </div>

  <!-- TARJETA QR -->
  <div class="card" style="margin-bottom:16px;display:flex;gap:24px;align-items:center;flex-wrap:wrap;">
    <div style="flex:1;min-width:260px;">
      <h2 style="color:var(--neon);margin-bottom:10px;">Comparte la encuesta</h2>
      <p style="font-size:13px;color:var(--text-dim);line-height:1.7;margin-bottom:14px;">
        Ayúdanos a mejorar nuestro servicio. Tu opinión es fundamental para BRK Colombia.<br>
        — <strong style="color:var(--neon);">Carlos Gómez</strong>, Líder BRK Colombia
      </p>
      <a href="https://wa.me/?text=${encodeURIComponent('Queremos saber cómo ha sido tu experiencia con BRK Colombia. Tu retroalimentación es fundamental para seguir mejorando el servicio que ofrecemos a nuestros aliados.\n— Carlos Gómez, Líder BRK Colombia\n\n' + NPS_URL)}" target="_blank"
        style="display:inline-flex;align-items:center;gap:8px;background:#25D366;color:#fff;padding:10px 20px;border-radius:6px;font-weight:700;font-size:13px;letter-spacing:1px;text-decoration:none;text-transform:uppercase;">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>
        Compartir por WhatsApp
      </a>
    </div>
    <div style="text-align:center;">
      <img src="https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(NPS_URL)}&bgcolor=363636&color=F1FE34&margin=2"
        alt="QR Encuesta BRK"
        style="border-radius:8px;border:2px solid var(--neon);">
      <div style="font-size:10px;color:var(--text-dim);margin-top:6px;letter-spacing:1px;">ESCANEA PARA RESPONDER</div>
    </div>
  </div>`;

  // Gauges
  html += `<!-- GAUGES -->
  <div class="card" style="margin-bottom:16px;">
    <h2 style="margin-bottom:4px;">Calificaciones promedio <span style="font-size:11px;color:var(--text-dim);font-weight:400;">· Objetivo: 4.3 por categoría · NPS objetivo: 60</span></h2>
    <div style="display:flex;gap:16px;flex-wrap:wrap;justify-content:center;align-items:flex-end;margin-top:12px;">
      ${gauge(prom.atencion||0, 5, 'ATENCIÓN KAM', OBJ_SCORE)}
      ${gauge(prom.tiempos||0, 5, 'TIEMPOS ENTREGA', OBJ_SCORE)}
      ${gauge(prom.calidad||0, 5, 'CALIDAD PRODUCTO', OBJ_SCORE)}
      ${gauge(prom.cotizacion||0, 5, 'COTIZACIÓN', OBJ_SCORE)}
      ${gaugeNps(nps.score !== null ? nps.score : null, OBJ_NPS)}
    </div>
    <div style="display:flex;gap:24px;justify-content:center;flex-wrap:wrap;margin-top:12px;font-size:12px;">
      <span style="color:#4ade80;">● Promotores (9-10): ${nps.promotores||0}</span>
      <span style="color:#ff9f43;">● Pasivos (7-8): ${nps.pasivos||0}</span>
      <span style="color:#ff6b6b;">● Detractores (0-6): ${nps.detractores||0}</span>
      <span style="color:var(--text-dim);">Total: ${nps.total||0}</span>
    </div>
  </div>

  <!-- POR KAM -->
  ${porKam.length ? `<div class="card" style="margin-bottom:16px;">
    <h2 style="margin-bottom:12px;">Resultados por KAM <span style="font-size:11px;color:var(--text-dim);font-weight:400;">(clic fila=filtrar · clic columna=ordenar)</span></h2>
    <table>
      <tr>
        <th>KAM</th>
        <th class="num">Respuestas</th>
        <th class="num">Atención</th>
        <th class="num">Tiempos</th>
        <th class="num">Calidad</th>
        <th class="num">Cotización</th>
        <th class="num">NPS</th>
      </tr>
      ${porKam.map(k => {
        const nc = v => parseFloat(v) >= OBJ_SCORE ? '#4ade80' : '#ff6b6b';
        const npsC = k.nps >= OBJ_NPS ? '#4ade80' : '#ff6b6b';
        const activo = NPS_KAM === k.kam;
        return `<tr class="fila-nps-kam" data-kam="${esc(k.kam)}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}">
          <td>${esc(titleCase(k.kam))}</td>
          <td class="num" data-val="${k.total}">${k.total}</td>
          <td class="num" data-val="${k.atencion}" style="color:${nc(k.atencion)};font-weight:700;">${k.atencion}</td>
          <td class="num" data-val="${k.tiempos}" style="color:${nc(k.tiempos)};font-weight:700;">${k.tiempos}</td>
          <td class="num" data-val="${k.calidad}" style="color:${nc(k.calidad)};font-weight:700;">${k.calidad}</td>
          <td class="num" data-val="${k.cotizacion}" style="color:${nc(k.cotizacion)};font-weight:700;">${k.cotizacion}</td>
          <td class="num" data-val="${k.nps}" style="color:${npsC};font-weight:700;">${k.nps}</td>
        </tr>`;
      }).join('')}
      ${(() => {
        const totR = porKam.reduce((s,k)=>s+(k.total||0),0);
        const wavg = f => totR ? (porKam.reduce((s,k)=>s+(parseFloat(k[f])||0)*(k.total||0),0)/totR).toFixed(2) : '—';
        const npsT = totR ? ((porKam.reduce((s,k)=>s+(parseFloat(k.nps)||0)*(k.total||0),0))/totR).toFixed(1) : '—';
        const nc = v => parseFloat(v) >= OBJ_SCORE ? '#4ade80' : '#ff6b6b';
        const npsC = parseFloat(npsT) >= OBJ_NPS ? '#4ade80' : '#ff6b6b';
        return `<tr class="fila-total">
          <td>TOTAL</td>
          <td class="num" data-val="${totR}">${totR}</td>
          <td class="num" data-val="${wavg('atencion')}" style="color:${nc(wavg('atencion'))};">${wavg('atencion')}</td>
          <td class="num" data-val="${wavg('tiempos')}" style="color:${nc(wavg('tiempos'))};">${wavg('tiempos')}</td>
          <td class="num" data-val="${wavg('calidad')}" style="color:${nc(wavg('calidad'))};">${wavg('calidad')}</td>
          <td class="num" data-val="${wavg('cotizacion')}" style="color:${nc(wavg('cotizacion'))};">${wavg('cotizacion')}</td>
          <td class="num" data-val="${npsT}" style="color:${npsC};">${npsT}</td>
        </tr>`;
      })()}
    </table>
  </div>` : ''}

  <!-- COMENTARIOS -->
  ${comentarios.length ? `<div class="card" style="margin-bottom:16px;">
    <h2 style="margin-bottom:12px;">Todas las respuestas (${comentarios.length})</h2>
    <div style="max-height:420px;overflow-y:auto;">
    <table><tr><th>KAM</th><th>Empresa</th><th>Sede</th><th class="num">Aten.</th><th class="num">Tiem.</th><th class="num">Cal.</th><th class="num">Cot.</th><th class="num">NPS</th><th>Comentario</th></tr>
    ${comentarios.map(c => {
      const nc = v => v >= OBJ_SCORE ? '#4ade80' : '#ff6b6b';
      const npsColor = c.nps_score >= 9 ? '#4ade80' : c.nps_score >= 7 ? '#ff9f43' : '#ff6b6b';
      return `<tr>
        <td>${esc(titleCase(c.kam))}</td>
        <td>${esc(titleCase(c.empresa))}</td>
        <td>${esc(c.sede)}</td>
        <td class="num" style="color:${nc(c.p_atencion)};font-weight:700;">${c.p_atencion}</td>
        <td class="num" style="color:${nc(c.p_tiempos)};font-weight:700;">${c.p_tiempos}</td>
        <td class="num" style="color:${nc(c.p_calidad)};font-weight:700;">${c.p_calidad}</td>
        <td class="num" style="color:${nc(c.p_cotizacion)};font-weight:700;">${c.p_cotizacion}</td>
        <td class="num" style="color:${npsColor};font-weight:700;">${c.nps_score}</td>
        <td style="max-width:240px;color:var(--text-dim);font-size:12px;">${c.comentario ? esc(c.comentario) : ''}</td>
      </tr>`;
    }).join('')}
    </table></div>
  </div>` : ''}`;

  el.innerHTML = html;

  // Clic en fila KAM — filtra todas las demás tablas
  el.querySelectorAll('.fila-nps-kam').forEach(fila => {
    fila.addEventListener('click', () => {
      NPS_KAM = NPS_KAM === fila.dataset.kam ? null : fila.dataset.kam;
      loadNps();
    });
  });

  // Handlers filtros
  ['npsSelAnio','npsSelTrim','npsSelKam','npsSelEmp'].forEach(id => {
    const sel = document.getElementById(id);
    if (sel) sel.addEventListener('change', () => {
      NPS_ANIO = document.getElementById('npsSelAnio').value ? parseInt(document.getElementById('npsSelAnio').value) : null;
      NPS_TRIMESTRE = document.getElementById('npsSelTrim').value ? parseInt(document.getElementById('npsSelTrim').value) : null;
      NPS_KAM = document.getElementById('npsSelKam').value || null;
      NPS_EMPRESA = document.getElementById('npsSelEmp').value || null;
      loadNps();
    });
  });

  habilitarOrdenTablas(el);
}

let FACILITADORES_MES = [];
let FACILITADORES_CLIENTE = [];
let FACILITADORES_TIPO = [];
let FACILITADORES_KAM = [];
let FACILITADORES_FACILITADOR = [];
let FACILITADORES_DIA_SEMANA = [];
let FACILITADORES_HORA = [];
let FACILITADORES_FECHA = [];
let FACILITADORES_FILTROS_HTML = '';

async function loadFacilitadores(mes, cliente, tipo, kam, facilitador, diaSemana, hora, fecha) {
  const el = document.getElementById('view-facilitadores');
  el.innerHTML = '<div class="loading">Cargando facilitadores...</div>';
  FACILITADORES_MES = mes !== undefined ? mes : FACILITADORES_MES;
  FACILITADORES_CLIENTE = cliente !== undefined ? cliente : FACILITADORES_CLIENTE;
  FACILITADORES_TIPO = tipo !== undefined ? tipo : FACILITADORES_TIPO;
  FACILITADORES_KAM = kam !== undefined ? kam : FACILITADORES_KAM;
  FACILITADORES_FACILITADOR = facilitador !== undefined ? facilitador : FACILITADORES_FACILITADOR;
  FACILITADORES_DIA_SEMANA = diaSemana !== undefined ? diaSemana : FACILITADORES_DIA_SEMANA;
  FACILITADORES_HORA = hora !== undefined ? hora : FACILITADORES_HORA;
  FACILITADORES_FECHA = fecha !== undefined ? fecha : FACILITADORES_FECHA;

  const r = await rpc('dash_facilitadores_resumen', {
    p_token: TOKEN,
    p_mes: (FACILITADORES_MES && FACILITADORES_MES.length) ? FACILITADORES_MES.map(m=>parseInt(m)) : null,
    p_cliente: (FACILITADORES_CLIENTE && FACILITADORES_CLIENTE.length) ? FACILITADORES_CLIENTE : null,
    p_tipo: (FACILITADORES_TIPO && FACILITADORES_TIPO.length) ? FACILITADORES_TIPO : null,
    p_kam: (FACILITADORES_KAM && FACILITADORES_KAM.length) ? FACILITADORES_KAM : null,
    p_facilitador: (FACILITADORES_FACILITADOR && FACILITADORES_FACILITADOR.length) ? FACILITADORES_FACILITADOR : null,
    p_dia_semana: (FACILITADORES_DIA_SEMANA && FACILITADORES_DIA_SEMANA.length) ? FACILITADORES_DIA_SEMANA.map(d=>parseInt(d)) : null,
    p_hora: (FACILITADORES_HORA && FACILITADORES_HORA.length) ? FACILITADORES_HORA.map(h=>parseInt(h)) : null,
    p_fecha: (FACILITADORES_FECHA && FACILITADORES_FECHA.length) ? FACILITADORES_FECHA : null
  });
  if (!r.ok) { el.innerHTML = `<div class="loading">${r.error || 'Sesión expirada.'}</div>`; return; }

  const f = r.filtros || {};
  const opcionesMeses = MESES.slice(0, mesMaxAnio()).map((m,i) => ({ value: String(i+1), label: m }));
  const opcionesCliente = (f.clientes||[]).slice().sort().map(c => ({ value: c, label: c }));
  const opcionesTipo = (f.tipos||[]).slice().sort().map(t => ({ value: t, label: t }));

  let html = `<div class="card card-filtros" style="padding:12px 20px;margin-bottom:16px;display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
    ${renderMultiSelect('fzMes', opcionesMeses, FACILITADORES_MES, 'Todos los meses')}
    ${renderMultiSelect('fzCliente', opcionesCliente, FACILITADORES_CLIENTE, 'Todos los clientes')}
    ${renderMultiSelect('fzTipo', opcionesTipo, FACILITADORES_TIPO, 'Todos los tipos')}
  </div>`;

  const NOMBRES_DIA_SEMANA = {1:'Lunes',2:'Martes',3:'Miércoles',4:'Jueves',5:'Viernes',6:'Sábado',7:'Domingo'};
  html += renderBarraFiltros([
    { id: 'mes', label: 'Mes', valor: FACILITADORES_MES, etiquetaDe: v => MESES[parseInt(v)-1] },
    { id: 'cliente', label: 'Cliente', valor: FACILITADORES_CLIENTE },
    { id: 'tipo', label: 'Tipo', valor: FACILITADORES_TIPO },
    { id: 'kam', label: 'KAM', valor: FACILITADORES_KAM, etiquetaDe: v => titleCase(v) },
    { id: 'facilitador', label: 'Facilitador', valor: FACILITADORES_FACILITADOR, etiquetaDe: v => titleCase(v) },
    { id: 'diasemana', label: 'Día', valor: FACILITADORES_DIA_SEMANA, etiquetaDe: v => NOMBRES_DIA_SEMANA[parseInt(v)] },
    { id: 'hora', label: 'Hora', valor: FACILITADORES_HORA, etiquetaDe: v => String(v).padStart(2,'0') + ':00' },
    { id: 'fecha', label: 'Fecha', valor: FACILITADORES_FECHA }
  ]);

  html += `<div class="kpis">
    <div class="kpi"><div class="label">Total Servicios</div><div class="value">${(r.total_servicios||0).toLocaleString('es-CO')}</div></div>
    <div class="kpi"><div class="label">Días Hábiles del Periodo</div><div class="value" style="font-size:20px;">${r.dias_habiles_periodo||0}</div></div>
    <div class="kpi"><div class="label">Promedio por Día</div><div class="value">${r.promedio_por_dia||0}</div></div>
    <div class="kpi"><div class="label">Servicios por KAM (teórico, total/3)</div><div class="value">${r.servicios_por_kam_teorico||0}</div></div>
    <div class="kpi"><div class="label">Servicios x KAM x Día</div><div class="value">${r.servicios_por_kam_por_dia_habil||0}</div></div>
    <div class="kpi"><div class="label">Costo del Periodo</div><div class="value" style="font-size:20px;">${money(r.costo_periodo)}</div><div class="value-sub">${(r.costo_con_dato||0).toLocaleString('es-CO')} servicios con tarifa</div>${r.costo_sin_dato ? `<div class="value-sub" style="color:#ff9f43;">${r.costo_sin_dato} por km sin dato de costo</div>` : ''}${r.costo_parcial_km ? `<div class="value-sub" style="color:#ff9f43;">⚠️ ${r.costo_parcial_km} servicios (LEJOS KILOMETRAJE/AFUERAS) con costo parcial — falta el recargo por km</div>` : ''}</div>
  </div>`;

  // Análisis de capacidad: ¿nos alcanza con 3 facilitadores?
  const cap = r.capacidad || {};
  if (cap.capacidad_actual_dia) {
    const colorUtil4 = cap.utilizacion_pct_4fac >= 90 ? '#ff6b6b' : cap.utilizacion_pct_4fac >= 75 ? '#ff9f43' : '#4ade80';
    const colorUtil3 = cap.utilizacion_pct_3fac >= 90 ? '#ff6b6b' : cap.utilizacion_pct_3fac >= 75 ? '#ff9f43' : '#4ade80';
    const picoExcede3 = (cap.max_dia_real||0) > cap.capacidad_3_facilitadores_dia;
    const picoExcede4 = (cap.max_dia_real||0) > cap.capacidad_actual_dia;
    html += `<div class="card"><h2>Análisis de Capacidad — ¿podemos operar con 3 facilitadores?</h2>
      <div class="kpis" style="margin-bottom:12px;">
        <div class="kpi"><div class="label">Capacidad actual (4 fac. × ${cap.vueltas_dia_por_facilitador})</div><div class="value">${cap.capacidad_actual_dia}/día</div><div class="value-sub" style="color:${colorUtil4};">Utilización: ${cap.utilizacion_pct_4fac}%</div></div>
        <div class="kpi"><div class="label">Capacidad con 3 facilitadores</div><div class="value">${cap.capacidad_3_facilitadores_dia}/día</div><div class="value-sub" style="color:${colorUtil3};">Utilización sería: ${cap.utilizacion_pct_3fac}%</div></div>
        <div class="kpi"><div class="label">Demanda promedio real</div><div class="value">${cap.demanda_promedio_dia}/día</div></div>
        <div class="kpi"><div class="label">Pico máximo en 1 día</div><div class="value" style="color:${picoExcede3?'#ff9f43':'#4ade80'};">${cap.max_dia_real}</div><div class="value-sub">${picoExcede4 ? 'Excede incluso los 4 actuales' : picoExcede3 ? 'Excede la capacidad de 3 (54)' : 'Cabe en 3 facilitadores'}</div></div>
      </div>
      <p style="font-size:12px;color:var(--text-dim);margin:0;">
        Con el periodo/filtros seleccionados: el promedio diario ${cap.cabe_en_3 ? 'SÍ cabe' : 'NO cabe'} en 3 facilitadores (${cap.capacidad_3_facilitadores_dia} vueltas/día).
        ${picoExcede3 ? `Ojo: hubo al menos un día con ${cap.max_dia_real} servicios, por encima de la capacidad de 3 — en picos se necesitaría apoyo o reprogramación.` : 'Ni siquiera el día pico superó la capacidad de 3.'}
        En temporada alta cada facilitador puede llegar a 19-20 vueltas/día, lo que daría margen adicional.
      </p>
    </div>`;
  }

  html += `<div class="card"><h2>Servicios por Comercial (Medellín) (clic para filtrar, varios a la vez)</h2><table><tr><th>KAM</th><th class="num">Servicios</th><th class="num">Servicios/Día</th></tr>`;
  (r.por_kam || []).forEach(k => {
    const esKam = !k.kam.includes('Sin identificar');
    const activo = (FACILITADORES_KAM||[]).includes(k.kam);
    html += `<tr class="fila-fz-kam" data-kam="${esc(k.kam)}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${esKam ? titleCase(k.kam) : esc(k.kam)}</td><td class="num">${k.total}</td><td class="num">${k.promedio_dia}</td></tr>`;
  });
  html += '</table></div>';

  // Top 20 clientes con más servicios en un mismo día (va justo tras KAM)
  html += `<div class="card"><h2>Clientes con más servicios en un mismo día — Top 20 (clic para filtrar, varios a la vez)</h2><table><tr><th>Cliente</th><th class="num">Máximo en 1 día</th><th class="num">Total en el periodo</th></tr>`;
  (r.top_clientes_dia || []).forEach(c => {
    const activo = (FACILITADORES_CLIENTE||[]).includes(c.cliente);
    html += `<tr class="fila-fz-cliente" data-cliente="${esc(c.cliente)}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${esc(c.cliente)}</td><td class="num">${c.max_dia}</td><td class="num">${c.total_periodo}</td></tr>`;
  });
  html += '</table></div>';

  // Tipos de servicio: cantidad, promedio/día, valor total y valor/día
  html += `<div class="card"><h2>Servicios por Tipo (clic para filtrar, varios a la vez)</h2>
    <table><tr><th>Tipo</th><th class="num">Total servicios</th><th class="num">Servicios/día</th><th class="num">Valor total</th><th class="num">Valor/día</th></tr>`;
  (r.por_tipo || []).forEach(t => {
    const activo = (FACILITADORES_TIPO||[]).includes(t.tipo_servicio);
    const dias = r.dias_habiles_periodo || 1;
    const valorTotal = t.costo_total;
    const valorDia = valorTotal ? Math.round(valorTotal / dias) : null;
    const promDia = (t.n / dias).toFixed(1);
    const etiquetaValor = valorTotal
      ? (t.todos_con_costo ? money(valorTotal) : `${money(valorTotal)} <span style="color:#ff9f43;font-size:10px;">(parcial)</span>`)
      : '<span style="color:var(--text-dim);font-size:11px;">sin dato</span>';
    html += `<tr class="fila-fz-tipo" data-tipo="${esc(t.tipo_servicio)}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}">
      <td>${esc(t.tipo_servicio)}</td>
      <td class="num">${t.n}</td>
      <td class="num">${promDia}</td>
      <td class="num">${etiquetaValor}</td>
      <td class="num">${valorDia !== null ? money(valorDia) : '—'}</td>
    </tr>`;
  });
  html += '</table></div>';

  const tr = r.tiempo_respuesta || {};
  if (tr.con_dato) {
    html += `<div class="kpis">
      <div class="kpi"><div class="label">Tiempo de Respuesta (mediana)</div><div class="value">${tr.mediana_minutos} min</div></div>
      <div class="kpi"><div class="label">Tiempo de Respuesta (promedio)</div><div class="value">${tr.promedio_minutos} min</div></div>
      <div class="kpi"><div class="label">Con dato de finalización</div><div class="value" style="font-size:20px;">${tr.con_dato} servicios</div></div>
    </div>`;
    html += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px;margin-bottom:16px;">';
    html += `<div class="card"><h2>Tiempo de respuesta por Tipo (clic para filtrar)</h2><table><tr><th>Tipo</th><th class="num">Servicios</th><th class="num">Promedio (min)</th></tr>`;
    (r.tiempo_respuesta_por_tipo || []).forEach(t => {
      const activo = (FACILITADORES_TIPO||[]).includes(t.tipo_servicio);
      html += `<tr class="fila-fz-tipo" data-tipo="${esc(t.tipo_servicio)}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${esc(t.tipo_servicio)}</td><td class="num">${t.n}</td><td class="num">${t.promedio_minutos}</td></tr>`;
    });
    html += '</table></div>';
    html += `<div class="card"><h2>Tiempo de respuesta por Facilitador (clic para filtrar)</h2><table><tr><th>Facilitador</th><th class="num">Servicios</th><th class="num">Promedio (min)</th></tr>`;
    (r.tiempo_respuesta_por_facilitador || []).forEach(t => {
      const activo = (FACILITADORES_FACILITADOR||[]).includes(t.facilitador);
      html += `<tr class="fila-fz-facilitador" data-facilitador="${esc(t.facilitador)}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${esc(titleCase(t.facilitador))}</td><td class="num">${t.n}</td><td class="num">${t.promedio_minutos}</td></tr>`;
    });
    html += '</table></div></div>';
  } else {
    html += '<div class="card"><p style="color:var(--text-dim);font-size:12px;">Tiempo de respuesta: aún no hay datos con fecha de finalización en el periodo seleccionado (disponible desde julio 2026 en adelante).</p></div>';
  }

  html += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px;margin-bottom:16px;">';
  html += `<div class="card"><h2>Servicios por Día de la Semana (clic para filtrar, varios a la vez)</h2><table><tr><th>Día</th><th class="num">Servicios</th></tr>`;
  (r.por_dia_semana || []).forEach(d => {
    const activo = (FACILITADORES_DIA_SEMANA||[]).includes(String(d.isodow));
    html += `<tr class="fila-fz-diasemana" data-diasemana="${d.isodow}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${d.dia_semana}</td><td class="num">${d.total}</td></tr>`;
  });
  html += '</table></div>';
  html += `<div class="card"><h2>Servicios por Hora del Día (clic para filtrar, varios a la vez)</h2><table><tr><th>Hora</th><th class="num">Servicios</th></tr>`;
  (r.por_hora || []).forEach(h => {
    const activo = (FACILITADORES_HORA||[]).includes(String(h.hora));
    html += `<tr class="fila-fz-hora" data-hora="${h.hora}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${String(h.hora).padStart(2,'0')}:00</td><td class="num">${h.total}</td></tr>`;
  });
  html += '</table></div></div>';

  // Facilitadores — va después de Día de la Semana y Hora
  html += `<div class="card"><h2>Servicios por Facilitador — ¿nos sobra o nos falta gente? (clic para filtrar, varios a la vez)</h2><table><tr><th>Facilitador</th><th class="num">Total</th><th class="num">Días activos</th><th class="num">Promedio/día</th><th class="num">Máximo en 1 día</th></tr>`;
  (r.por_facilitador || []).forEach(fac => {
    const activo = (FACILITADORES_FACILITADOR||[]).includes(fac.facilitador);
    html += `<tr class="fila-fz-facilitador" data-facilitador="${esc(fac.facilitador)}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${esc(titleCase(fac.facilitador))}</td><td class="num">${fac.total}</td><td class="num">${fac.dias_activos}</td><td class="num">${fac.promedio_dia_habil}</td><td class="num">${fac.maximo_en_un_dia}</td></tr>`;
  });
  html += '</table></div>';

  html += `<div class="card"><h2>Servicios por día (clic para filtrar, varios a la vez)</h2><table><tr><th>Día</th><th class="num">Servicios</th><th class="num">Servicios/KAM</th><th class="num">Facilitadores activos</th></tr>`;
  (r.por_dia || []).forEach(d => {
    const activo = (FACILITADORES_FECHA||[]).includes(d.dia);
    html += `<tr class="fila-fz-fecha" data-fecha="${d.dia}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${d.dia}</td><td class="num">${d.total}</td><td class="num">${Math.round((d.total/3)*10)/10}</td><td class="num">${d.facilitadores_activos}</td></tr>`;
  });
  html += '</table></div>';

  el.innerHTML = html;
  habilitarOrdenTablas(el);

  activarMultiSelect('fzMes', (vals) => loadFacilitadores(vals, undefined, undefined, undefined, undefined, undefined, undefined, undefined));
  activarMultiSelect('fzCliente', (vals) => loadFacilitadores(undefined, vals, undefined, undefined, undefined, undefined, undefined, undefined));
  activarMultiSelect('fzTipo', (vals) => loadFacilitadores(undefined, undefined, vals, undefined, undefined, undefined, undefined, undefined));

  function toggle(arr, val) {
    arr = arr || [];
    return arr.includes(val) ? arr.filter(x => x !== val) : [...arr, val];
  }

  el.querySelectorAll('.fila-fz-kam').forEach(fila => {
    fila.addEventListener('click', () => loadFacilitadores(undefined, undefined, undefined, toggle(FACILITADORES_KAM, fila.dataset.kam), undefined));
  });
  el.querySelectorAll('.fila-fz-facilitador').forEach(fila => {
    fila.addEventListener('click', () => loadFacilitadores(undefined, undefined, undefined, undefined, toggle(FACILITADORES_FACILITADOR, fila.dataset.facilitador)));
  });
  el.querySelectorAll('.fila-fz-tipo').forEach(fila => {
    fila.addEventListener('click', () => loadFacilitadores(undefined, undefined, toggle(FACILITADORES_TIPO, fila.dataset.tipo), undefined, undefined));
  });
  el.querySelectorAll('.fila-fz-cliente').forEach(fila => {
    fila.addEventListener('click', () => loadFacilitadores(undefined, toggle(FACILITADORES_CLIENTE, fila.dataset.cliente), undefined, undefined, undefined));
  });
  el.querySelectorAll('.fila-fz-diasemana').forEach(fila => {
    fila.addEventListener('click', () => loadFacilitadores(undefined, undefined, undefined, undefined, undefined, toggle(FACILITADORES_DIA_SEMANA, fila.dataset.diasemana), undefined, undefined));
  });
  el.querySelectorAll('.fila-fz-hora').forEach(fila => {
    fila.addEventListener('click', () => loadFacilitadores(undefined, undefined, undefined, undefined, undefined, undefined, toggle(FACILITADORES_HORA, fila.dataset.hora), undefined));
  });
  el.querySelectorAll('.fila-fz-fecha').forEach(fila => {
    fila.addEventListener('click', () => loadFacilitadores(undefined, undefined, undefined, undefined, undefined, undefined, undefined, toggle(FACILITADORES_FECHA, fila.dataset.fecha)));
  });

  activarBarraFiltros(el, {
    mes: (v) => loadFacilitadores((FACILITADORES_MES||[]).filter(x=>String(x)!==String(v)), undefined, undefined, undefined, undefined),
    cliente: (v) => loadFacilitadores(undefined, (FACILITADORES_CLIENTE||[]).filter(x=>x!==v), undefined, undefined, undefined),
    tipo: (v) => loadFacilitadores(undefined, undefined, (FACILITADORES_TIPO||[]).filter(x=>x!==v), undefined, undefined),
    kam: (v) => loadFacilitadores(undefined, undefined, undefined, (FACILITADORES_KAM||[]).filter(x=>x!==v), undefined),
    facilitador: (v) => loadFacilitadores(undefined, undefined, undefined, undefined, (FACILITADORES_FACILITADOR||[]).filter(x=>x!==v)),
    diasemana: (v) => loadFacilitadores(undefined, undefined, undefined, undefined, undefined, (FACILITADORES_DIA_SEMANA||[]).filter(x=>String(x)!==String(v)), undefined, undefined),
    hora: (v) => loadFacilitadores(undefined, undefined, undefined, undefined, undefined, undefined, (FACILITADORES_HORA||[]).filter(x=>String(x)!==String(v)), undefined),
    fecha: (v) => loadFacilitadores(undefined, undefined, undefined, undefined, undefined, undefined, undefined, (FACILITADORES_FECHA||[]).filter(x=>x!==v))
  }, () => loadFacilitadores([], [], [], [], [], [], [], []));
}
// ---- Helper genérico: agrupa filas {mes, valorField} en pivote por mes ----
function pivotarPorMes(filas, obtenerClave, valorField) {
  const grupos = {};
  (filas || []).forEach(f => {
    const clave = obtenerClave(f);
    if (!grupos[clave.id]) grupos[clave.id] = Object.assign({}, clave, { meses: {}, total: 0 });
    grupos[clave.id].meses[f.mes] = (grupos[clave.id].meses[f.mes] || 0) + (f[valorField] || 0);
    grupos[clave.id].total += (f[valorField] || 0);
  });
  return Object.values(grupos).sort((a, b) => b.total - a.total);
}

let CLIENTES_MES = [];
let CLIENTES_KAM = [];
let CLIENTES_CLIENTE = [];
let CLIENTES_SUCURSAL = [];
let CLIENTES_REFERENCIA = null;
let CLIENTES_NRO_DOCUMENTO = null;
let CLIENTES_FAMILIA = [];
let CLIENTES_MARCA = null; // null=todas, 'BRK', 'OTROS'
let CLIENTES_FILTROS_HTML = '';

async function loadClientes(mes, kam, cliente, sucursal, referencia, nroDocumento, familia, marca) {
  const el = document.getElementById('view-clientes');
  el.innerHTML = '<div class="loading">Cargando clientes...</div>';
  CLIENTES_MES = mes !== undefined ? mes : CLIENTES_MES;
  CLIENTES_KAM = kam !== undefined ? kam : CLIENTES_KAM;
  CLIENTES_CLIENTE = cliente !== undefined ? cliente : CLIENTES_CLIENTE;
  CLIENTES_SUCURSAL = sucursal !== undefined ? sucursal : CLIENTES_SUCURSAL;
  CLIENTES_REFERENCIA = referencia !== undefined ? referencia : CLIENTES_REFERENCIA;
  CLIENTES_NRO_DOCUMENTO = nroDocumento !== undefined ? nroDocumento : CLIENTES_NRO_DOCUMENTO;
  CLIENTES_FAMILIA = familia !== undefined ? familia : CLIENTES_FAMILIA;
  CLIENTES_MARCA = marca !== undefined ? marca : CLIENTES_MARCA;

  const paramsClientes = {
    p_token: TOKEN,
    p_mes: (CLIENTES_MES && CLIENTES_MES.length) ? CLIENTES_MES.map(m=>parseInt(m)) : null,
    p_kam: (CLIENTES_KAM && CLIENTES_KAM.length) ? CLIENTES_KAM : null,
    p_cliente: (CLIENTES_CLIENTE && CLIENTES_CLIENTE.length) ? CLIENTES_CLIENTE : null,
    p_sucursal: (CLIENTES_SUCURSAL && CLIENTES_SUCURSAL.length) ? CLIENTES_SUCURSAL : null,
    p_referencia: CLIENTES_REFERENCIA || null,
    p_nro_documento: CLIENTES_NRO_DOCUMENTO || null,
    p_familia: (CLIENTES_FAMILIA && CLIENTES_FAMILIA.length) ? CLIENTES_FAMILIA : null,
    p_marca: CLIENTES_MARCA || null
  };
  const r = await rpc('dash_clientes_resumen', paramsClientes);
  // Tarjetas de ventas totales / BRK / otras marcas: mismos filtros que el resto de la vista
  const rTot = await rpc('dash_clientes_totales', paramsClientes);
  if (!r.ok) { el.innerHTML = `<div class="loading">${r.error || 'Sesión expirada.'}</div>`; return; }

  const f = r.filtros || {};
  const opcionesMeses = MESES.slice(0, mesMaxAnio()).map((m,i) => ({ value: String(i+1), label: m }));
  const opcionesKam = (f.kams||[]).slice().sort().map(k => ({ value: k, label: titleCase(k) }));
  const opcionesCliente = (f.clientes||[]).slice().sort().map(c => ({ value: c, label: titleCase(c) }));
  const opcionesSucursal = (f.sucursales||[]).slice().sort().map(s => ({ value: s, label: s }));
  const opcionesFamilia = (f.familias||[]).slice().sort().map(fam => ({ value: fam, label: fam }));

  const mesActual = mesMaxAnio();
  const mesesFinalizados = meses => meses.filter(m => m < mesActual);
  const promedioCeldas = (itemMeses, listaMeses, esMoneda) => {
    const conVenta = listaMeses.filter(m => itemMeses[m] && itemMeses[m] > 0);
    if (!conVenta.length) return '';
    const prom = conVenta.reduce((s,m) => s+itemMeses[m], 0) / conVenta.length;
    return esMoneda ? money(prom) : Math.round(prom).toLocaleString('es-CO');
  };

  const meses = [...new Set([
    ...(r.top_clientes||[]).map(x=>x.mes), ...(r.productos_valor||[]).map(x=>x.mes)
  ])].sort((a,b)=>a-b);

  let html = `<div class="card card-filtros" style="padding:12px 20px;margin-bottom:16px;display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
    ${renderMultiSelect('clMes', opcionesMeses, CLIENTES_MES, 'Todos los meses')}
    <div id="ms-wrap-clKam-holder">${renderMultiSelect('clKam', opcionesKam, CLIENTES_KAM, 'Todos los KAM')}</div>
    ${renderMultiSelect('clCliente', opcionesCliente, CLIENTES_CLIENTE, 'Todos los aliados')}
    ${renderMultiSelect('clSucursal', opcionesSucursal, CLIENTES_SUCURSAL, 'Todas las sucursales')}
    ${renderMultiSelect('clFamilia', opcionesFamilia, CLIENTES_FAMILIA, 'Todas las familias')}
    <select id="clMarca" style="width:auto;background:#2c3126;color:var(--text);border:1px solid var(--dust);border-radius:4px;padding:6px 10px;font-family:inherit;font-size:12px;">
      <option value="">Marca: Todas</option>
      <option value="BRK" ${CLIENTES_MARCA==='BRK'?'selected':''}>Marca: BRK</option>
      <option value="OTROS" ${CLIENTES_MARCA==='OTROS'?'selected':''}>Marca: Otros</option>
    </select>
  </div>`;

  html += renderBarraFiltros([
    { id: 'mes', label: 'Mes', valor: CLIENTES_MES, etiquetaDe: v => MESES[parseInt(v)-1] },
    { id: 'kam', label: 'KAM', valor: CLIENTES_KAM, etiquetaDe: v => titleCase(v) },
    { id: 'cliente', label: 'Aliado', valor: CLIENTES_CLIENTE, etiquetaDe: v => titleCase(v) },
    { id: 'sucursal', label: 'Sucursal', valor: CLIENTES_SUCURSAL },
    { id: 'familia', label: 'Familia', valor: CLIENTES_FAMILIA },
    { id: 'referencia', label: 'Referencia', valor: CLIENTES_REFERENCIA },
    { id: 'nrodoc', label: 'Factura', valor: CLIENTES_NRO_DOCUMENTO },
    { id: 'marca', label: 'Marca', valor: CLIENTES_MARCA ? [CLIENTES_MARCA] : [], etiquetaDe: v => v==='BRK'?'BRK':'Otros' }
  ]);

  if (rTot && rTot.ok) {
    const tTot = rTot.total || 0, tBrk = rTot.brk || 0, tOtros = rTot.otros || 0;
    const pctB = tTot ? Math.round((tBrk / tTot) * 1000) / 10 : 0;
    const pctO = tTot ? Math.round((tOtros / tTot) * 1000) / 10 : 0;
    html += `<div class="kpis">
      <div class="kpi"><div class="label">Ventas Totales</div><div class="value">${money(tTot)}</div></div>
      <div class="kpi"><div class="label">Ventas Totales BRK</div><div class="value">${money(tBrk)} - ${pctB}%</div></div>
      <div class="kpi"><div class="label">Ventas Totales Otras Marcas</div><div class="value">${money(tOtros)} - ${pctO}%</div></div>
    </div>`;
  }

  // Top Clientes — pivote por sucursal
  const topClientes = pivotarPorMes(r.top_clientes, f => ({ id: f.sucursal_despacho, sucursal_despacho: f.sucursal_despacho, cliente: f.cliente, vendedor: f.vendedor }), 'valor');
  const mFin = mesesFinalizados(meses);
  html += `<div class="card"><h2>Top Clientes (clic para filtrar)</h2>
    <div style="margin-bottom:10px;"><button id="btnExportarTopClientes" style="width:auto;padding:8px 16px;">📥 Exportar a Excel</button></div>
    <div style="max-height:420px;overflow-y:auto;"><table><tr><th>Desc. sucursal despacho</th>${meses.map(m=>`<th class="num">${MESES[m-1]}</th>`).join('')}${mFin.length?'<th class="num" style="color:var(--neon);">Promedio</th>':''}<th class="num">Total</th></tr>`;
  topClientes.forEach(c => {
    const activo = (CLIENTES_SUCURSAL||[]).includes(c.sucursal_despacho);
    const promTC = promedioCeldas(c.meses, mFin, true);
    html += `<tr class="fila-cl-sucursal" data-sucursal="${esc(c.sucursal_despacho)}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${esc(c.sucursal_despacho)}</td>${meses.map(m => `<td class="num money">${c.meses[m]?money(c.meses[m]):''}</td>`).join('')}${mFin.length?`<td class="num money" style="color:var(--neon);">${promTC}</td>`:''}<td class="num money" data-val="${c.total}">${money(c.total)}</td></tr>`;
  });
  {
    const totMesTC = {}; meses.forEach(m => { totMesTC[m] = topClientes.reduce((s,c)=>s+(c.meses[m]||0),0); });
    const totGenTC = topClientes.reduce((s,c)=>s+c.total,0);
    const promTotTC = promedioCeldas(totMesTC, mFin, true);
    html += `<tr class="fila-total"><td>TOTAL</td>${meses.map(m=>`<td class="num money" data-val="${totMesTC[m]}">${totMesTC[m]?money(totMesTC[m]):''}</td>`).join('')}${mFin.length?`<td class="num money" style="color:var(--neon);">${promTotTC}</td>`:''}<td class="num money" data-val="${totGenTC}">${money(totGenTC)}</td></tr>`;
  }
  html += '</table></div></div>';

  // Productos más vendidos [$] y [#] — lado a lado
  const prodValor = pivotarPorMes(r.productos_valor, f => ({ id: f.referencia, referencia: f.referencia, descripcion: f.descripcion }), 'valor');
  const prodUnidades = pivotarPorMes(r.productos_unidades, f => ({ id: f.referencia, referencia: f.referencia, descripcion: f.descripcion }), 'unidades');

  html += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px;margin-bottom:16px;">';
  html += `<div class="card"><h2>Productos más vendidos [$] (clic para filtrar)</h2><div style="max-height:380px;overflow-y:auto;"><table><tr><th>Referencia</th>${meses.map(m=>`<th class="num">${MESES[m-1]}</th>`).join('')}${mFin.length?'<th class="num" style="color:var(--neon);">Promedio</th>':''}<th class="num">Total</th></tr>`;
  prodValor.forEach(p => {
    const activo = CLIENTES_REFERENCIA === p.referencia;
    const promPV = promedioCeldas(p.meses, mFin, true);
    html += `<tr class="fila-cl-referencia" data-referencia="${esc(p.referencia)}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td title="${esc(p.descripcion||'')}">${esc(p.referencia)}</td>${meses.map(m => `<td class="num money">${p.meses[m]?money(p.meses[m]):''}</td>`).join('')}${mFin.length?`<td class="num money" style="color:var(--neon);">${promPV}</td>`:''}<td class="num money" data-val="${p.total}">${money(p.total)}</td></tr>`;
  });
  {
    const totMesPV = {}; meses.forEach(m => { totMesPV[m] = prodValor.reduce((s,p)=>s+(p.meses[m]||0),0); });
    const totGenPV = prodValor.reduce((s,p)=>s+p.total,0);
    const promTotPV = promedioCeldas(totMesPV, mFin, true);
    html += `<tr class="fila-total"><td>TOTAL</td>${meses.map(m=>`<td class="num money" data-val="${totMesPV[m]}">${totMesPV[m]?money(totMesPV[m]):''}</td>`).join('')}${mFin.length?`<td class="num money" style="color:var(--neon);">${promTotPV}</td>`:''}<td class="num money" data-val="${totGenPV}">${money(totGenPV)}</td></tr>`;
  }
  html += '</table></div></div>';

  html += `<div class="card"><h2>Productos más vendidos [#] (clic para filtrar)</h2>
    <div style="margin-bottom:10px;"><button id="btnExportarProductosUnidades" style="width:auto;padding:8px 16px;">📥 Exportar a Excel</button></div>
    <div style="max-height:380px;overflow-y:auto;"><table><tr><th>Referencia</th>${meses.map(m=>`<th class="num">${MESES[m-1]}</th>`).join('')}${mFin.length?'<th class="num" style="color:var(--neon);">Promedio</th>':''}<th class="num">Total</th></tr>`;
  prodUnidades.forEach(p => {
    const activo = CLIENTES_REFERENCIA === p.referencia;
    const promPU = promedioCeldas(p.meses, mFin, false);
    html += `<tr class="fila-cl-referencia" data-referencia="${esc(p.referencia)}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td title="${esc(p.descripcion||'')}">${esc(p.referencia)}</td>${meses.map(m => `<td class="num">${p.meses[m]?Math.round(p.meses[m]).toLocaleString('es-CO'):''}</td>`).join('')}${mFin.length?`<td class="num" style="color:var(--neon);">${promPU}</td>`:''}<td class="num" data-val="${p.total}">${Math.round(p.total).toLocaleString('es-CO')}</td></tr>`;
  });
  {
    const totMesPU = {}; meses.forEach(m => { totMesPU[m] = prodUnidades.reduce((s,p)=>s+(p.meses[m]||0),0); });
    const totGenPU = prodUnidades.reduce((s,p)=>s+p.total,0);
    const promTotPU = promedioCeldas(totMesPU, mFin, false);
    html += `<tr class="fila-total"><td>TOTAL</td>${meses.map(m=>`<td class="num" data-val="${totMesPU[m]}">${totMesPU[m]?Math.round(totMesPU[m]).toLocaleString('es-CO'):''}</td>`).join('')}${mFin.length?`<td class="num" style="color:var(--neon);">${promTotPU}</td>`:''}<td class="num" data-val="${totGenPU}">${Math.round(totGenPU).toLocaleString('es-CO')}</td></tr>`;
  }
  html += '</table></div></div></div>';

  // Facturas — se cargan bajo demanda con botón (evita payload pesado en cada carga)
  html += `<div class="card">
    <h2>Facturas</h2>
    <div id="cl-facturas-contenido">
      <button id="btnCargarFacturas" style="width:auto;padding:8px 16px;">📄 Cargar facturas</button>
    </div>
  </div>`;

  el.innerHTML = html;
  autoFitKpis();
  habilitarOrdenTablas(el);

  activarMultiSelect('clMes', (vals) => loadClientes(vals, undefined, undefined, undefined, undefined, undefined));
  activarMultiSelect('clKam', (vals) => loadClientes(undefined, vals, undefined, undefined, undefined, undefined));
  activarMultiSelect('clCliente', (vals) => loadClientes(undefined, undefined, vals, undefined, undefined, undefined));
  activarMultiSelect('clSucursal', (vals) => loadClientes(undefined, undefined, undefined, vals, undefined, undefined));
  activarMultiSelect('clFamilia', (vals) => loadClientes(undefined, undefined, undefined, undefined, undefined, undefined, vals));

  if (ROL === 'colaborador') {
    const wrap = document.getElementById('ms-wrap-clKam');
    if (wrap) wrap.style.display = 'none';
  }

  el.querySelectorAll('.fila-cl-sucursal').forEach(fila => {
    fila.addEventListener('click', () => {
      const actuales = CLIENTES_SUCURSAL || [];
      const nuevo = actuales.includes(fila.dataset.sucursal) ? actuales.filter(v=>v!==fila.dataset.sucursal) : [...actuales, fila.dataset.sucursal];
      loadClientes(undefined, undefined, undefined, nuevo, undefined, undefined);
    });
  });
  el.querySelectorAll('.fila-cl-referencia').forEach(fila => {
    fila.addEventListener('click', () => {
      loadClientes(undefined, undefined, undefined, undefined, CLIENTES_REFERENCIA === fila.dataset.referencia ? null : fila.dataset.referencia, undefined);
    });
  });
  const btnCargarFacturas = document.getElementById('btnCargarFacturas');
  if (btnCargarFacturas) {
    btnCargarFacturas.addEventListener('click', async () => {
      btnCargarFacturas.textContent = 'Cargando...';
      btnCargarFacturas.disabled = true;
      const rf = await rpc('dash_clientes_facturas', {
        p_token: TOKEN,
        p_mes: (CLIENTES_MES && CLIENTES_MES.length) ? CLIENTES_MES.map(m=>parseInt(m)) : null,
        p_kam: (CLIENTES_KAM && CLIENTES_KAM.length) ? CLIENTES_KAM : null,
        p_cliente: (CLIENTES_CLIENTE && CLIENTES_CLIENTE.length) ? CLIENTES_CLIENTE : null,
        p_sucursal: (CLIENTES_SUCURSAL && CLIENTES_SUCURSAL.length) ? CLIENTES_SUCURSAL : null,
        p_referencia: CLIENTES_REFERENCIA || null,
        p_nro_documento: CLIENTES_NRO_DOCUMENTO || null,
        p_familia: (CLIENTES_FAMILIA && CLIENTES_FAMILIA.length) ? CLIENTES_FAMILIA : null
      });
      const cont = document.getElementById('cl-facturas-contenido');
      if (!rf.ok) { cont.innerHTML = `<div style="color:#ff6b6b;">${rf.error||'Error al cargar facturas'}</div>`; return; }
      const mesesFact = [...new Set((rf.facturas||[]).map(x=>x.mes))].sort((a,b)=>a-b);
      const facturas = pivotarPorMes(rf.facturas, f => ({ id: f.nro_documento, nro_documento: f.nro_documento }), 'valor');
      let htmlF = `<div style="max-height:420px;overflow-y:auto;"><table><tr><th>Nro. documento</th>${mesesFact.map(m=>`<th class="num">${MESES[m-1]}</th>`).join('')}<th class="num">Total</th></tr>`;
      facturas.forEach(f => {
        const activo = CLIENTES_NRO_DOCUMENTO === f.nro_documento;
        htmlF += `<tr class="fila-cl-factura" data-nrodoc="${esc(f.nro_documento)}" style="cursor:pointer;${activo?'background:#2a2e24;border-left:3px solid var(--neon);':''}"><td>${esc(f.nro_documento)}</td>${mesesFact.map(m => `<td class="num money">${f.meses[m]?money(f.meses[m]):''}</td>`).join('')}<td class="num money" data-val="${f.total}">${money(f.total)}</td></tr>`;
      });
      htmlF += '</table></div>';
      cont.innerHTML = `<div style="margin-bottom:8px;font-size:12px;color:var(--text-dim);">${facturas.length} documentos</div>` + htmlF;
      habilitarOrdenTablas(cont);
      cont.querySelectorAll('.fila-cl-factura').forEach(fila => {
        fila.addEventListener('click', () => {
          loadClientes(undefined, undefined, undefined, undefined, undefined, CLIENTES_NRO_DOCUMENTO === fila.dataset.nrodoc ? null : fila.dataset.nrodoc, undefined);
        });
      });
    });
  }

  const selMarca = document.getElementById('clMarca');
  if (selMarca) selMarca.addEventListener('change', () => {
    loadClientes(undefined, undefined, undefined, undefined, undefined, undefined, undefined, selMarca.value || null);
  });

  const btnExportarTopClientes = document.getElementById('btnExportarTopClientes');
  if (btnExportarTopClientes) {
    btnExportarTopClientes.addEventListener('click', () => {
      const promedioNumerico = (itemMeses, listaMeses) => {
        const conVenta = listaMeses.filter(m => itemMeses[m] && itemMeses[m] > 0);
        if (!conVenta.length) return 0;
        return Math.round(conVenta.reduce((s,m) => s+itemMeses[m], 0) / conVenta.length);
      };
      const filas = topClientes.map(c => {
        const fila = { 'Desc. sucursal despacho': c.sucursal_despacho };
        meses.forEach(m => { fila[MESES[m-1]] = Math.round(c.meses[m] || 0); });
        if (mFin.length) fila['Promedio'] = promedioNumerico(c.meses, mFin);
        fila['Total'] = Math.round(c.total || 0);
        return fila;
      });
      const ws = XLSX.utils.json_to_sheet(filas);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Top Clientes');
      const fecha = new Date().toISOString().slice(0,10);
      const sufijoMarca = CLIENTES_MARCA ? `_${CLIENTES_MARCA}` : '';
      XLSX.writeFile(wb, `Top_Clientes${sufijoMarca}_${fecha}.xlsx`);
    });
  }

  const btnExportarPU = document.getElementById('btnExportarProductosUnidades');
  if (btnExportarPU) {
    btnExportarPU.addEventListener('click', () => {
      const filas = prodUnidades.map(p => {
        const fila = { 'Referencia': p.referencia, 'Descripción': p.descripcion || '' };
        meses.forEach(m => { fila[MESES[m-1]] = Math.round(p.meses[m] || 0); });
        fila['Total'] = Math.round(p.total || 0);
        return fila;
      });
      const ws = XLSX.utils.json_to_sheet(filas);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Productos Más Vendidos');
      const fecha = new Date().toISOString().slice(0,10);
      const sufijoMarca = CLIENTES_MARCA ? `_${CLIENTES_MARCA}` : '';
      XLSX.writeFile(wb, `Productos_Mas_Vendidos${sufijoMarca}_${fecha}.xlsx`);
    });
  }

  activarBarraFiltros(el, {
    mes: (v) => loadClientes((CLIENTES_MES||[]).filter(x=>String(x)!==String(v)), undefined, undefined, undefined, undefined, undefined, undefined, undefined),
    kam: (v) => loadClientes(undefined, (CLIENTES_KAM||[]).filter(x=>x!==v), undefined, undefined, undefined, undefined, undefined, undefined),
    cliente: (v) => loadClientes(undefined, undefined, (CLIENTES_CLIENTE||[]).filter(x=>x!==v), undefined, undefined, undefined, undefined, undefined),
    sucursal: (v) => loadClientes(undefined, undefined, undefined, (CLIENTES_SUCURSAL||[]).filter(x=>x!==v), undefined, undefined, undefined, undefined),
    familia: (v) => loadClientes(undefined, undefined, undefined, undefined, undefined, undefined, (CLIENTES_FAMILIA||[]).filter(x=>x!==v), undefined),
    referencia: () => loadClientes(undefined, undefined, undefined, undefined, null, undefined, undefined, undefined),
    nrodoc: () => loadClientes(undefined, undefined, undefined, undefined, undefined, null, undefined, undefined),
    marca: () => loadClientes(undefined, undefined, undefined, undefined, undefined, undefined, undefined, null)
  }, () => loadClientes([], [], [], [], null, null, [], null));
}

function loadCargarVentas() {
  const el = document.getElementById('view-cargar');
  el.innerHTML = `
    <div class="card">
      <h2>DATA · Cargar información desde Siesa</h2>
      <p style="color:var(--text-dim);font-size:13px;margin-bottom:16px;">
        La primera vez, cada botón te pedirá seleccionar la carpeta <b>Data Tableros BRK</b> (una sola vez, el navegador la recuerda).
        <b>Importante:</b> ese cuadro de Windows solo muestra carpetas, no archivos — es normal que se vea "vacío" aunque tus .xls estén ahí.
        Solo entra a la carpeta correcta y presiona "Seleccionar carpeta".
        Después, con un clic busca el archivo correspondiente en esa carpeta y lo sube — sin que tengas que buscarlo tú.
      </p>
      <div style="display:flex;gap:12px;flex-wrap:wrap;">
        <button class="btn-fuente" data-fuente="facturacion" style="width:auto;padding:14px 24px;">📄 Facturación</button>
        <button class="btn-fuente" data-fuente="remisiones" style="width:auto;padding:14px 24px;">🚚 Remisiones</button>
        <button class="btn-fuente" data-fuente="cartera" style="width:auto;padding:14px 24px;">💰 Cartera</button>
        <button class="btn-fuente" data-fuente="recaudo" style="width:auto;padding:14px 24px;">🏦 Recaudo</button>
        <button class="btn-fuente" data-fuente="facilitadores" style="width:auto;padding:14px 24px;">🏍️ Facilitadores</button>
        <button id="btnCambiarCarpeta" style="width:auto;padding:14px 24px;background:transparent;border:1px solid var(--dust);color:var(--text-dim);">📁 Cambiar carpeta</button>
      </div>
      <div id="cargaEstado" style="margin-top:16px;font-size:13px;color:var(--text-dim);"></div>
      <div id="cargaProgreso" style="margin-top:8px;height:8px;background:#333630;border-radius:4px;overflow:hidden;display:none;">
        <div id="cargaBarra" style="height:100%;width:0%;background:var(--neon);transition:width 0.2s;"></div>
      </div>
    </div>
    <div class="card">
      <h2>Estado actual</h2>
      <div id="ultimaCargaInfo" style="font-size:13px;color:var(--text-dim);">Cargando información...</div>
    </div>`;

  document.querySelectorAll('.btn-fuente').forEach(btn => {
    btn.addEventListener('click', () => cargarDesdeCarpeta(btn.dataset.fuente, false));
  });
  document.getElementById('btnCambiarCarpeta').addEventListener('click', async () => {
    try { await obtenerCarpetaData(true); document.getElementById('cargaEstado').textContent = 'Carpeta actualizada. Ya puedes usar los botones.'; }
    catch (e) { document.getElementById('cargaEstado').innerHTML = `<span style="color:#ff6b6b;">${e.message}</span>`; }
  });

  mostrarUltimaCarga();
}

async function mostrarUltimaCarga() {
  const r = await rpc('dash_estado_cargas', { p_token: TOKEN });
  const info = document.getElementById('ultimaCargaInfo');
  if (!r.ok) { info.textContent = 'No se pudo consultar el estado actual.'; return; }

  const fmt = (iso) => {
    if (!iso) return '<span style="color:#ff6b6b;">Sin datos</span>';
    const d = new Date(iso);
    return `<b style="color:var(--neon);">${d.toLocaleDateString('es-CO',{day:'2-digit',month:'2-digit',year:'numeric'})} ${d.toLocaleTimeString('es-CO',{hour:'2-digit',minute:'2-digit'})}</b>`;
  };

  const fmtOrigen = (origen) => {
    if (!origen) return '<span style="color:var(--text-dim);">—</span>';
    if (origen === 'SQL') return '<span style="color:#4ade80;font-weight:700;">⚡ SQL</span>';
    return '<span style="color:var(--text-dim);font-weight:700;">📤 DATA</span>';
  };

  const fuentes = [
    { key: 'facturacion',   label: '📄 Facturación' },
    { key: 'remisiones',    label: '🚚 Remisiones' },
    { key: 'cartera',       label: '💰 Cartera' },
    { key: 'recaudo',       label: '🏦 Recaudo' },
    { key: 'facilitadores', label: '🏍️ Facilitadores' }
  ];

  info.innerHTML = `<table style="width:100%;font-size:13px;border-collapse:collapse;">
    <tr><th style="text-align:left;color:var(--text-dim);padding:6px 12px 6px 0;">Fuente</th><th style="text-align:left;color:var(--text-dim);padding:6px 12px;">Última actualización</th><th style="text-align:center;color:var(--text-dim);padding:6px 12px;">Origen</th><th style="text-align:right;color:var(--text-dim);padding:6px 0;">Registros</th></tr>
    ${fuentes.map(f => {
      const d = r[f.key] || {};
      return `<tr style="border-top:1px solid #333630;">
        <td style="padding:8px 12px 8px 0;">${f.label}</td>
        <td style="padding:8px 12px;">${fmt(d.ultima_carga)}</td>
        <td style="padding:8px 12px;text-align:center;">${fmtOrigen(d.origen)}</td>
        <td style="padding:8px 0;text-align:right;color:var(--text-dim);">${(d.total_registros||0).toLocaleString('es-CO')}</td>
      </tr>`;
    }).join('')}
  </table>`;
}

async function cargarDesdeCarpeta(claveFuente, forzarSeleccion) {
  const fuente = FUENTES_DATA[claveFuente];
  const estado = document.getElementById('cargaEstado');
  const progreso = document.getElementById('cargaProgreso');
  const barra = document.getElementById('cargaBarra');
  progreso.style.display = 'block';
  barra.style.width = '5%';

  try {
    estado.textContent = `Buscando el archivo de ${fuente.titulo} en tu carpeta...`;
    const carpeta = await obtenerCarpetaData(forzarSeleccion);
    const archivo = await buscarArchivoEnCarpeta(carpeta, fuente.prefijoArchivo);
    if (!archivo) {
      estado.innerHTML = `<span style="color:#ff6b6b;">No encontré un archivo que empiece con "${fuente.prefijoArchivo}" en esa carpeta. Verifica el nombre o usa "Cambiar carpeta".</span>`;
      progreso.style.display = 'none';
      return;
    }

    estado.textContent = `Leyendo ${archivo.name}...`;
    const buffer = await archivo.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
    // Archivos multi-pestaña (una hoja por periodo): se toma la hoja MÁS RECIENTE (la última) que tenga el
    // formato esperado. Se saltan hojas de resumen (ej. "CONSOLIDADO ...", tablas dinámicas) que quedan al final.
    const candidatos = fuente.mapeos || [fuente.mapeo];
    const evaluarHoja = (nombre) => {
      const f = XLSX.utils.sheet_to_json(wb.Sheets[nombre], { defval: null });
      if (!f.length) return null;
      const cols = Object.keys(f[0]);
      let mapeo = candidatos[0];
      let faltan = Object.keys(candidatos[0]).filter(c => !cols.includes(c));
      candidatos.slice(1).forEach(m => {
        const x = Object.keys(m).filter(c => !cols.includes(c));
        if (x.length < faltan.length) { mapeo = m; faltan = x; }
      });
      return { nombre, filas: f, mapeo, faltan };
    };
    let elegida = null, ultimaEvaluada = null;
    for (let i = wb.SheetNames.length - 1; i >= 0; i--) {
      const ev = evaluarHoja(wb.SheetNames[i]);
      if (!ev) continue;
      if (!ultimaEvaluada) ultimaEvaluada = ev;
      if (ev.faltan.length <= 3) { elegida = ev; break; }
    }
    if (!elegida) elegida = ultimaEvaluada;
    if (!elegida) { estado.textContent = 'El archivo no tiene datos.'; progreso.style.display = 'none'; return; }
    const nombreHoja = elegida.nombre;
    const filas = elegida.filas;
    const mejorMapeo = elegida.mapeo;
    const mejorFaltantes = elegida.faltan;

    if (mejorFaltantes.length > 3) {
      estado.innerHTML = `<span style="color:#ff6b6b;">El archivo no tiene el formato esperado de ${fuente.titulo} (hoja leída: "${nombreHoja}"). Faltan columnas: ${mejorFaltantes.join(', ')}</span>`;
      progreso.style.display = 'none';
      return;
    }

    const filasMapeadas = mapearFilas(filas, mejorMapeo, fuente.camposFecha, fuente.camposFechaHora).filter(fuente.filtro);
    estado.textContent = `${filasMapeadas.length} filas válidas de ${fuente.titulo}. Subiendo...`;

    const TAM_LOTE = 500;
    let subidos = 0;
    for (let i = 0; i < filasMapeadas.length; i += TAM_LOTE) {
      const lote = filasMapeadas.slice(i, i + TAM_LOTE);
      const parametros = { p_token: TOKEN, p_lote: lote, p_origen: 'DATA' };
      if (!fuente.sinPrimerLote) parametros.p_primer_lote = (i === 0);
      const r = await rpc(fuente.rpc, parametros);
      if (!r.ok) {
        estado.innerHTML = `<span style="color:#ff6b6b;">Error subiendo el lote: ${r.error || 'desconocido'}</span>`;
        progreso.style.display = 'none';
        return;
      }
      subidos += r.insertados || 0;
      const pct = Math.round(((i + lote.length) / filasMapeadas.length) * 100);
      barra.style.width = pct + '%';
      estado.textContent = `Subiendo ${fuente.titulo}... ${subidos} de ${filasMapeadas.length} filas.`;
    }

    // Si el archivo llegó vacío de filas válidas, igual truncamos para reflejar la realidad (remisiones/cartera fluctuantes)
    if (filasMapeadas.length === 0 && !fuente.sinPrimerLote) {
      await rpc(fuente.rpc, { p_token: TOKEN, p_lote: [], p_primer_lote: true, p_origen: 'DATA' });
    }

    barra.style.width = '100%';
    estado.innerHTML = `<span style="color:#4ade80;">✓ ${fuente.titulo} actualizado: ${subidos} filas.</span>`;
    mostrarUltimaCarga();
  } catch (err) {
    if (err.name === 'AbortError') {
      estado.textContent = 'Cancelado.';
    } else {
      estado.innerHTML = `<span style="color:#ff6b6b;">Error: ${err.message}</span>`;
    }
    progreso.style.display = 'none';
  }
}

function esc(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;');
}

// ---- Barra de filtros activos (chips con "x" removible) — reutilizable en toda la app ----
// chips: [{ id, label, valor }]
function renderBarraFiltros(chips) {
  // Expande cada filtro: si c.valor es un array con 2+ elementos, genera un chip por cada valor (removible individualmente).
  // Si es un solo valor (string/number) o array de 1, se comporta como chip único (compatibilidad con vistas ya existentes).
  const piezas = [];
  (chips || []).forEach(c => {
    if (Array.isArray(c.valor)) {
      if (c.valor.length === 0) return;
      c.valor.forEach(v => {
        const etiqueta = (c.etiquetaDe ? c.etiquetaDe(v) : v);
        piezas.push({ id: c.id, subId: v, label: c.label, valorMostrar: etiqueta, multi: true });
      });
    } else {
      if (c.valor === null || c.valor === undefined || c.valor === '') return;
      piezas.push({ id: c.id, subId: null, label: c.label, valorMostrar: c.valorMostrar || c.valor, multi: false });
    }
  });
  if (!piezas.length) return '';
  return `<div class="card barra-filtros-activos" style="padding:10px 20px;margin-bottom:16px;border-color:var(--neon);display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
    <span style="font-size:11px;color:var(--text-dim);">Filtros activos:</span>
    ${piezas.map(p => `<span class="chip-filtro" style="background:#2a2e24;border:1px solid var(--neon);border-radius:14px;padding:3px 6px 3px 12px;font-size:12px;display:inline-flex;align-items:center;gap:8px;">
      ${esc(p.label)}: <b style="color:var(--neon);">${esc(p.valorMostrar)}</b>
      <span class="btn-quitar-chip" data-clear-id="${esc(p.id)}" ${p.subId!==null?`data-clear-sub="${esc(p.subId)}"`:''} style="cursor:pointer;color:#ff6b6b;font-weight:700;padding:0 4px;">✕</span>
    </span>`).join('')}
    ${piezas.length > 1 ? `<span class="chip-filtro-limpiar-todo" style="cursor:pointer;color:var(--text-dim);font-size:11px;text-decoration:underline;margin-left:6px;">Quitar todos</span>` : ''}
  </div>`;
}

// handlers: { [id]: fn(valorSub) } — fn recibe el valor específico a quitar (o undefined si el chip era single-value).
function activarBarraFiltros(el, handlers, limpiarTodoFn) {
  el.querySelectorAll('.btn-quitar-chip').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.clearId;
      const sub = btn.dataset.clearSub;
      if (handlers && handlers[id]) handlers[id](sub);
    });
  });
  // Una vista puede tener varias barras de filtros activos (ej. Cartera): se enlaza el "Quitar todos" de CADA barra.
  // limpiarTodoFn recibe los ids de filtro de la barra pulsada, por si la vista quiere limpiar solo esa barra.
  el.querySelectorAll('.chip-filtro-limpiar-todo').forEach(btnTodo => {
    if (!limpiarTodoFn) return;
    btnTodo.addEventListener('click', (e) => {
      e.stopPropagation();
      const barra = btnTodo.closest('.barra-filtros-activos');
      const ids = barra ? [...new Set([...barra.querySelectorAll('.btn-quitar-chip')].map(b => b.dataset.clearId))] : [];
      limpiarTodoFn(ids);
    });
  });
}

// ---- Selector de selección múltiple reutilizable (checkboxes con resumen) ----
// opciones: [{value, label}]. seleccionados: array de values ya elegidos.
function renderMultiSelect(idBase, opciones, seleccionados, placeholder) {
  seleccionados = seleccionados || [];
  const resumen = seleccionados.length === 0 ? (placeholder || 'Todos')
    : seleccionados.length === 1 ? (opciones.find(o => String(o.value) === String(seleccionados[0]))?.label || seleccionados[0])
    : `${seleccionados.length} seleccionados`;
  return `<div class="ms-wrap" id="ms-wrap-${idBase}">
    <button type="button" class="ms-btn" id="ms-btn-${idBase}">${esc(resumen)}</button>
    <div class="ms-panel hidden" id="ms-panel-${idBase}">
      <input type="text" class="ms-buscar" id="ms-buscar-${idBase}" placeholder="Buscar..." autocomplete="off">
      <div class="ms-opciones" id="ms-opciones-${idBase}">
        ${opciones.map(o => `<label data-texto="${esc(String(o.label).toLowerCase())}"><input type="checkbox" value="${esc(o.value)}" ${seleccionados.map(String).includes(String(o.value))?'checked':''}><span>${esc(o.label)}</span></label>`).join('')}
      </div>
      <div class="ms-actions"><span data-accion="todos">Todos</span><span data-accion="ninguno">Ninguno</span></div>
    </div>
  </div>`;
}

// Activa apertura/cierre + checkboxes + búsqueda por texto. onChange(nuevoArrayDeValues) se llama en cada cambio.
function activarMultiSelect(idBase, onChange) {
  const btn = document.getElementById(`ms-btn-${idBase}`);
  const panel = document.getElementById(`ms-panel-${idBase}`);
  if (!btn || !panel) return;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    document.querySelectorAll('.ms-panel').forEach(p => { if (p !== panel) p.classList.add('hidden'); });
    panel.classList.toggle('hidden');
    if (!panel.classList.contains('hidden')) {
      const buscar = document.getElementById(`ms-buscar-${idBase}`);
      if (buscar) { buscar.value = ''; setTimeout(() => buscar.focus(), 0); }
      panel.querySelectorAll('label').forEach(l => l.style.display = '');
    }
  });
  panel.addEventListener('click', (e) => e.stopPropagation());
  const leerSeleccion = () => Array.from(panel.querySelectorAll('input[type="checkbox"]:checked')).map(c => c.value);
  panel.querySelectorAll('input[type="checkbox"]').forEach(chk => {
    chk.addEventListener('change', () => onChange(leerSeleccion()));
  });
  panel.querySelectorAll('.ms-actions span').forEach(span => {
    span.addEventListener('click', () => {
      // "Todos"/"Ninguno" solo afecta las opciones visibles (respeta un filtro de búsqueda activo)
      const marcar = span.dataset.accion === 'todos';
      panel.querySelectorAll('label').forEach(l => {
        if (l.style.display !== 'none') {
          const chk = l.querySelector('input[type="checkbox"]');
          if (chk) chk.checked = marcar;
        }
      });
      onChange(leerSeleccion());
    });
  });
  const buscar = document.getElementById(`ms-buscar-${idBase}`);
  if (buscar) {
    buscar.addEventListener('click', (e) => e.stopPropagation());
    buscar.addEventListener('input', () => {
      const q = buscar.value.trim().toLowerCase();
      panel.querySelectorAll('label').forEach(l => {
        l.style.display = !q || (l.dataset.texto || '').includes(q) ? '' : 'none';
      });
    });
  }
}
// Cierra cualquier panel abierto al hacer clic fuera
document.addEventListener('click', () => {
  document.querySelectorAll('.ms-panel').forEach(p => p.classList.add('hidden'));
});

function titleCase(s) {
  return (s||'').toLowerCase().split(' ').map(palabra =>
    palabra ? palabra.charAt(0).toUpperCase() + palabra.slice(1) : palabra
  ).join(' ');
}

// Ajusta el "pegado" del header/tabs al alto REAL (evita desalineación en móvil)
function ajustarStickyResponsive() {
  const header = document.querySelector('header');
  const fila1 = document.querySelector('.tabs-fila1');
  if (!header) return;
  const alturaHeader = header.offsetHeight;
  document.documentElement.style.setProperty('--header-h', alturaHeader + 'px');
  if (fila1) {
    document.documentElement.style.setProperty('--header-fila1-bottom', (alturaHeader + fila1.offsetHeight) + 'px');
  }
}
window.addEventListener('load', ajustarStickyResponsive);
window.addEventListener('resize', ajustarStickyResponsive);
window.addEventListener('orientationchange', ajustarStickyResponsive);
// Vuelve a medir cada vez que cambia de pestaña (el contenido puede cambiar el alto del header en pantallas angostas)
const _observadorHeader = new MutationObserver(ajustarStickyResponsive);
document.addEventListener('DOMContentLoaded', () => {
  const header = document.querySelector('header');
  if (header) _observadorHeader.observe(header, { childList: true, subtree: true, attributes: true });
});

// Auto-login si hay token guardado
if (TOKEN) { showApp(); }

// Registro de Service Worker para instalación como PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./service-worker.js').catch(() => {});
  });
}

// ======================= RUTA (pestaña Ruta 2027) =======================
let RUTA_KAM_SEL = 'TOTAL';

function rutaMesesCerrados() {
  // Meses completos del año seleccionado: el mes en curso no cuenta para cumplimiento
  if (ANIO < ANIO_ACTUAL) return 12;
  if (ANIO > ANIO_ACTUAL) return 0;
  return new Date().getMonth(); // enero=0 -> ningún mes cerrado todavía
}

function rutaFM(n) { return Math.round((n || 0) / 1e6).toLocaleString('es-CO'); }
function rutaPct(n) { return (n >= 0 ? '+' : '') + n.toFixed(1).replace('.', ',') + '%'; }
function rutaColor(p) { return p >= 100 ? '#4ade80' : (p >= 90 ? '#ff9f43' : '#ff6b6b'); }
function rutaEstado(p) { return p >= 100 ? 'En ruta' : (p >= 90 ? 'Atención' : 'Fuera de ruta'); }
function rutaSumar(a, desde, hasta, campo) {
  let t = 0;
  for (let i = desde; i < hasta; i++) t += (a[i] && a[i][campo]) || 0;
  return t;
}

function rutaSerieTotal(kams) {
  const meses = [];
  for (let m = 0; m < 12; m++) {
    meses.push({ mes: m + 1,
      presupuesto: kams.reduce((s, k) => s + k.meses[m].presupuesto, 0),
      venta: kams.reduce((s, k) => s + k.meses[m].venta, 0),
      venta_prev: kams.reduce((s, k) => s + k.meses[m].venta_prev, 0) });
  }
  return meses;
}

function rutaGrafica(meses, n) {
  const W = 900, H = 260, x0 = 54, x1 = 770, yb = 220, yt = 20;
  const cum = c => { let t = 0; return meses.map(m => (t += m[c])); };
  const cPres = cum('presupuesto'), cPrev = cum('venta_prev');
  const c18 = (() => { let t = 0; return meses.map(m => (t += m.venta_prev * 1.18)); })();
  const cReal = []; let t = 0;
  for (let i = 0; i < n; i++) { t += meses[i].venta; cReal.push(t); }
  const cumpl = n > 0 ? cReal[n - 1] / cPres[n - 1] : null;
  const proy = cReal.slice();
  if (n > 0) for (let i = n; i < 12; i++) proy.push((i === n ? cReal[n - 1] : proy[i - 1]) + meses[i].presupuesto * cumpl);
  const mx = Math.max(cPres[11], c18[11], cPrev[11], proy.length ? proy[11] : 0, 1) * 1.05;
  const X = i => x0 + (x1 - x0) * i / 11, Y = v => yb - (yb - yt) * v / mx;
  const path = (a, len) => a.slice(0, len).map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join(' ');
  const paso = Math.pow(10, Math.floor(Math.log10(mx / 4))) * (mx / 4 / Math.pow(10, Math.floor(Math.log10(mx / 4))) > 5 ? 5 : (mx / 4 / Math.pow(10, Math.floor(Math.log10(mx / 4))) > 2 ? 2 : 1));
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Acumulado del año contra la ruta"><title>Acumulado del año contra la ruta</title>`;
  for (let v = 0; v <= mx; v += paso) s += `<line x1="${x0}" x2="${x1}" y1="${Y(v)}" y2="${Y(v)}" stroke="#596B63" stroke-width="0.5" opacity="0.5"/><text x="${x0 - 6}" y="${Y(v) + 4}" font-size="10" text-anchor="end" fill="#b9b9b0">${rutaFM(v)}</text>`;
  MESES.forEach((m, i) => { s += `<text x="${X(i)}" y="${yb + 18}" font-size="10" text-anchor="middle" fill="#b9b9b0">${m}</text>`; });
  s += `<path d="${path(cPrev, 12)}" fill="none" stroke="#9A979F" stroke-width="1.5"/>`;
  s += `<path d="${path(c18, 12)}" fill="none" stroke="#ff9f43" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  s += `<path d="${path(cPres, 12)}" fill="none" stroke="#f1f1ec" stroke-width="2"/>`;
  if (n > 0) {
    s += `<path d="${path(proy, 12)}" fill="none" stroke="#F1FE34" stroke-width="2" stroke-dasharray="5 4"/>`;
    s += `<path d="${path(cReal, n)}" fill="none" stroke="#F1FE34" stroke-width="3"/>`;
  }
  const etiq = [{ y: Y(cPres[11]), t: 'Meta ' + rutaFM(cPres[11]), c: '#f1f1ec' }, { y: Y(cPrev[11]), t: (ANIO - 1) + ': ' + rutaFM(cPrev[11]), c: '#9A979F' }];
  etiq.push({ y: Y(c18[11]), t: '+18%: ' + rutaFM(c18[11]), c: '#ff9f43' });
  if (n > 0) etiq.push({ y: Y(proy[11]), t: 'Proyección ' + rutaFM(proy[11]), c: '#F1FE34' });
  etiq.sort((p, q) => p.y - q.y);
  for (let i = 1; i < etiq.length; i++) if (etiq[i].y - etiq[i - 1].y < 15) etiq[i].y = etiq[i - 1].y + 15;
  etiq.forEach(e => { s += `<text x="${x1 + 4}" y="${e.y + 4}" font-size="11" fill="${e.c}">${e.t}</text>`; });
  s += '</svg>';
  s += `<div style="font-size:11px;color:var(--text-dim);margin-top:4px;">Blanco: meta (presupuesto) · Naranja punteado: ${ANIO - 1} +18% · Gris: ${ANIO - 1} · Amarillo: real, punteado = proyección al ritmo de cumplimiento actual. Cifras en $ millones.</div>`;
  return { svg: s, proyeccion: n > 0 ? proy[11] : null, cumpl: cumpl, meta18: c18[11] };
}

function rutaMatriz(meses, n, mesActualAbierto) {
  const celda = (txt, color, extra) => `<td class="num" style="${color ? 'color:' + color + ';font-weight:700;' : ''}${extra || ''}">${txt}</td>`;
  let h = '<tr><th style="position:sticky;left:0;background:var(--card);"></th>' + MESES.map(m => `<th class="num">${m}</th>`).join('') + '<th class="num">Acum.</th></tr>';
  const fila = (titulo, fn, acum) => `<tr><td style="position:sticky;left:0;background:var(--card);white-space:nowrap;font-weight:700;">${titulo}</td>${meses.map((m, i) => fn(m, i)).join('')}${acum}</tr>`;
  h += fila('Presupuesto', m => celda(rutaFM(m.presupuesto)), celda(rutaFM(meses.reduce((s, m) => s + m.presupuesto, 0)), null, 'font-weight:700;'));
  const abierto = i => mesActualAbierto && i === n;
  h += fila('Venta ' + ANIO, (m, i) => i < n ? celda(rutaFM(m.venta)) : (abierto(i) && m.venta ? celda(rutaFM(m.venta) + '*', '#b9b9b0') : celda('—', '#596B63')),
    celda(rutaFM(rutaSumar(meses, 0, n, 'venta')), null, 'font-weight:700;'));
  const pAc = rutaSumar(meses, 0, n, 'presupuesto'), vAc = rutaSumar(meses, 0, n, 'venta');
  h += fila('Cumplimiento', (m, i) => { if (i >= n) return celda('—', '#596B63'); const p = m.presupuesto ? m.venta / m.presupuesto * 100 : 0; return celda(Math.round(p) + '%', rutaColor(p)); },
    pAc ? celda(Math.round(vAc / pAc * 100) + '%', rutaColor(vAc / pAc * 100)) : celda('—'));
  h += fila('Venta ' + (ANIO - 1), m => celda(rutaFM(m.venta_prev)), celda(rutaFM(rutaSumar(meses, 0, n, 'venta_prev')), null, 'font-weight:700;'));
  const pvAc = rutaSumar(meses, 0, n, 'venta_prev');
  h += fila('Crecimiento', (m, i) => { if (i >= n || !m.venta_prev) return celda('—', '#596B63'); const g = (m.venta / m.venta_prev - 1) * 100; return celda(rutaPct(g), g >= 0 ? '#4ade80' : '#ff6b6b'); },
    pvAc ? celda(rutaPct((vAc / pvAc - 1) * 100), vAc >= pvAc ? '#4ade80' : '#ff6b6b') : celda('—'));
  return h;
}

function rutaResumen(kams, total, n) {
  const filas = [{ nombre: 'TOTAL', meses: total, total: true }].concat(kams.map(k => ({ nombre: titleCase(k.kam), kam: k.kam, meses: k.meses })));
  let h = '<tr><th>KAM</th><th class="num">Meta año</th><th class="num">Presup. acum.</th><th class="num">Venta acum.</th><th class="num">Cumpl.</th><th class="num">vs ' + (ANIO - 1) + '</th><th class="num">Cierre proy.</th><th>Estado</th></tr>';
  filas.forEach(f => {
    const meta = rutaSumar(f.meses, 0, 12, 'presupuesto'), pAc = rutaSumar(f.meses, 0, n, 'presupuesto'), vAc = rutaSumar(f.meses, 0, n, 'venta'), pvAc = rutaSumar(f.meses, 0, n, 'venta_prev');
    const cu = pAc ? vAc / pAc * 100 : null;
    const proy = cu !== null ? vAc + (meta - pAc) * cu / 100 : null;
    h += `<tr style="${f.total ? 'font-weight:700;' : ''}"><td>${esc(f.nombre)}</td><td class="num">${rutaFM(meta)}</td><td class="num">${n ? rutaFM(pAc) : '—'}</td><td class="num">${n ? rutaFM(vAc) : '—'}</td>
      <td class="num" style="color:${cu !== null ? rutaColor(cu) : 'var(--text)'};font-weight:700;">${cu !== null ? Math.round(cu) + '%' : '—'}</td>
      <td class="num" style="color:${pvAc && vAc >= pvAc ? '#4ade80' : '#ff6b6b'};">${pvAc ? rutaPct((vAc / pvAc - 1) * 100) : '—'}</td>
      <td class="num">${proy !== null ? rutaFM(proy) : '—'}</td>
      <td>${cu !== null ? `<span style="color:${rutaColor(cu)};font-weight:700;">${rutaEstado(cu)}</span>` : '—'}</td></tr>`;
  });
  return h;
}

function rutaPalancas(pal, corte) {
  if (!pal || !pal.length) return '';
  const metaTot = pal.reduce((s, p) => s + p.meta_anual, 0);
  const W = 800, sc = v => 230 + v / (Math.max(metaTot, 1) * 1.1) * 540;
  let acc = 0, accAv = 0, s = `<svg viewBox="0 0 ${W} ${pal.length * 32 + 50}" width="100%" role="img" aria-label="Puente de palancas"><title>Puente de palancas</title>`;
  pal.forEach((p, i) => {
    const y = 10 + i * 32, av = Math.max(0, p.avance || 0);
    s += `<text x="0" y="${y + 14}" font-size="11" fill="#f1f1ec">${esc(p.nombre)}</text>`;
    s += `<rect x="${sc(acc)}" y="${y}" width="${sc(acc + p.meta_anual) - sc(acc)}" height="20" fill="#596B63" opacity="0.6"/>`;
    if (av > 0) s += `<rect x="${sc(acc)}" y="${y}" width="${Math.max(2, sc(acc + Math.min(av, p.meta_anual)) - sc(acc))}" height="20" fill="#4ade80"/>`;
    s += `<text x="${sc(acc + p.meta_anual) + 6}" y="${y + 14}" font-size="11" fill="#f1f1ec">+${rutaFM(p.meta_anual)}</text>`;
    acc += p.meta_anual; accAv += p.avance || 0;
  });
  const yt = 10 + pal.length * 32;
  s += `<text x="0" y="${yt + 14}" font-size="11" font-weight="700" fill="#f1f1ec">Total palancas</text><rect x="${sc(0)}" y="${yt}" width="${sc(acc) - sc(0)}" height="20" fill="#9A979F" opacity="0.5"/><text x="${sc(acc) + 6}" y="${yt + 14}" font-size="11" fill="#f1f1ec">+${rutaFM(acc)}</text>`;
  s += '</svg><div style="font-size:11px;color:var(--text-dim);margin:2px 0 8px;">Verde: lo logrado a la fecha · gris: meta anual de la palanca. Cifras en $ millones.</div>';
  let t = '<tr><th>Palanca</th><th class="num">Meta año</th><th class="num">Esperado a la fecha</th><th class="num">Logrado</th><th class="num">% de lo esperado</th><th>Dueño</th><th>Fuente</th></tr>';
  pal.forEach(p => {
    const esp = p.meta_anual * corte / 12, ok = p.avance !== null && p.avance !== undefined;
    const pc = ok && esp ? p.avance / esp * 100 : null;
    t += `<tr><td>${esc(p.nombre)}</td><td class="num">${rutaFM(p.meta_anual)}</td><td class="num">${rutaFM(esp)}</td><td class="num">${ok ? rutaFM(p.avance) : 'Sin dato'}</td>
      <td class="num" style="color:${pc !== null ? rutaColor(pc) : 'var(--text-dim)'};font-weight:700;">${pc !== null ? Math.round(pc) + '%' : '—'}</td>
      <td>${p.dueno ? esc(p.dueno) : 'Por asignar'}</td><td style="color:var(--text-dim);font-size:11px;">${p.auto ? 'Calculado' : 'Manual'}</td></tr>`;
  });
  return `<div class="card" style="margin-top:16px;"><h2>Puente de la meta: seis palancas</h2>${s}<div style="overflow-x:auto;"><table>${t}</table></div>
    <div style="font-size:11px;color:var(--text-dim);margin-top:6px;">Logrado = venta incremental contra el mismo período del año anterior (discos, complementarias, Macrollantas, López Álvarez). Embudo nuevo = ventas del año a clientes (NIT) que no compraron el año anterior. Arrastre se registra manualmente.</div></div>`;
}

function rutaAlertas(kams, n, pal, corte, proy, meta, ex, mref) {
  const a = [];
  kams.forEach(k => {
    if (n >= 2) {
      const c = i => k.meses[i].presupuesto ? k.meses[i].venta / k.meses[i].presupuesto * 100 : 100;
      if (c(n - 1) < 90 && c(n - 2) < 90) a.push(['Alta', `${titleCase(k.kam)}: cumplimiento bajo 90% dos meses seguidos (${Math.round(c(n - 2))}% y ${Math.round(c(n - 1))}%)`]);
    }
  });
  (pal || []).forEach(p => {
    const esp = p.meta_anual * corte / 12;
    if (corte > 0 && p.avance !== null && p.avance !== undefined && esp && p.avance / esp < 0.7) a.push(['Media', `Palanca "${p.nombre}" lleva ${Math.round(p.avance / esp * 100)}% de lo esperado`]);
  });
  if (ex && ex.ok) {
    // Tipo A: crecimiento acumulado (ene a mes cerrado) contra el mismo período del año anterior; alerta si < 10%
    (ex.tipo_a || []).forEach(c => {
      if (!mref) return;
      let va = 0, vp = 0;
      for (let i = 0; i < mref; i++) { va += c.meses[i].venta || 0; vp += c.meses[i].venta_prev || 0; }
      if (vp > 0 && (va / vp - 1) < 0.10) a.push(['Media', `Tipo A ${titleCase(c.cliente)}: crece ${rutaPct((va / vp - 1) * 100)} acumulado ene-${MESES[mref - 1].toLowerCase()} vs ${ANIO - 1} (mínimo +10%)`]);
    });
    (ex.cartera || []).forEach(k => {
      // Cartera vencida > 25% de la cartera del KAM
      if (k.total > 0 && k.vencida / k.total > 0.25) a.push(['Media', `Cartera vencida de ${titleCase(k.vendedor)}: ${Math.round(k.vencida / k.total * 100)}% de su cartera (máximo 25%)`]);
      // Cartera con más de 60 días: no debería existir, cualquier monto alerta (se muestra el monto total)
      if (k.vencido_60 > 0) a.push(['Alta', `Cartera con más de 60 días de ${titleCase(k.vendedor)}: $${rutaFM(k.vencido_60)} M`]);
    });
    if (ex.embudo && ex.embudo.ganadas_sin_compra > 0) a.push(['Media', `${ex.embudo.ganadas_sin_compra} cuenta(s) ganada(s) en el CRM sin primera compra`]);
    if (ex.planes && ex.planes.vencidos_30 > 0) a.push(['Media', `${ex.planes.vencidos_30} planes de acción pendientes hace más de 30 días ($${rutaFM(ex.planes.potencial_vencidos_30)} M/mes de potencial)`]);
  }
  if (proy !== null && proy < meta * 0.97) a.push(['Alta', `Cierre proyectado ${rutaFM(proy)} M, ${rutaFM(meta - proy)} M bajo la meta`]);
  if (!a.length) return '<div style="color:var(--text-dim);font-size:12px;">Sin alertas activas.</div>';
  return '<table>' + a.map(x => `<tr><td style="white-space:nowrap;font-weight:700;color:${x[0] === 'Alta' ? '#ff6b6b' : '#ff9f43'};">${x[0]}</td><td>${esc(x[1])}</td></tr>`).join('') + '</table>';
}

function rutaBloques(ex, mref, n) {
  if (!ex || !ex.ok) return '<div class="card" style="margin-top:16px;color:var(--text-dim);font-size:12px;">No se pudieron cargar Tipo A, cartera, embudo y planes.</div>';
  const th = (...c) => '<tr>' + c.map((x, i) => `<th${i ? ' class="num"' : ''}>${x}</th>`).join('') + '</tr>';
  // Tipo A
  let ta;
  if (!(ex.tipo_a || []).length) ta = '<div style="font-size:12px;color:var(--text-dim);">Disponible desde 2027: compara contra el año anterior en SIESA.</div>';
  else if (!mref) ta = '<div style="font-size:12px;color:var(--text-dim);">Sin ventas del año todavía.</div>';
  else {
    let t = th('Cliente', 'Meta ' + MESES[mref - 1], 'Real', '% mes', 'vs ' + (ANIO - 1), '% acum.');
    ex.tipo_a.forEach(c => {
      const m = c.meses[mref - 1], mt = m.meta, p = mt ? m.venta / mt * 100 : null;
      let ma = 0, va = 0; for (let i = 0; i < mref; i++) { ma += c.meses[i].meta; va += c.meses[i].venta; }
      const pa = ma ? va / ma * 100 : null, g = m.venta_prev ? (m.venta / m.venta_prev - 1) * 100 : null;
      t += `<tr><td>${esc(titleCase(c.cliente))}</td><td class="num">${rutaFM(mt)}</td><td class="num">${rutaFM(m.venta)}</td>
        <td class="num" style="color:${p !== null ? rutaColor(p) : 'var(--text)'};font-weight:700;">${p !== null ? Math.round(p) + '%' : '—'}</td>
        <td class="num" style="color:${g !== null && g < 0 ? '#ff6b6b' : '#4ade80'};">${g !== null ? rutaPct(g) : '—'}</td>
        <td class="num" style="color:${pa !== null ? rutaColor(pa) : 'var(--text)'};">${pa !== null ? Math.round(pa) + '%' : '—'}</td></tr>`;
    });
    ta = `<div style="overflow-x:auto;"><table style="min-width:520px;">${t}</table></div><div style="font-size:11px;color:var(--text-dim);margin-top:6px;">Meta del cliente = presupuesto total del mes × su participación en la venta de ${ANIO - 1}. Cifras en $ millones.</div>`;
  }
  // Cartera
  // Recaudo del mes en curso (sin IVA = ÷1,19) contra la venta del KAM el mes anterior.
  // El mes está a medias: el color compara el % de meta contra el ritmo esperado por días hábiles transcurridos.
  const dh = ex.dias_habiles || {};
  const ritmo = dh.totales ? (dh.corridos || 0) / dh.totales : 0;
  const colorMeta = (pct) => rutaColor(ritmo > 0 ? pct / ritmo : pct);
  let ct = th('KAM', 'Cartera', 'Vencida', '% venc.', '+60 días', 'Recaudo ' + ANIO, 'Recaudo mes sin IVA', 'Meta: venta mes ant.', '% meta'), tt = [0, 0, 0, 0, 0, 0];
  (ex.cartera || []).forEach(k => {
    const pv = k.total ? k.vencida / k.total * 100 : 0;
    const neto = (k.recaudo_mes || 0) / 1.19, metaR = k.venta_mes_ant || 0, pm = metaR ? neto / metaR * 100 : null;
    tt[0] += k.total; tt[1] += k.vencida; tt[2] += k.vencido_60; tt[3] += k.recaudo_anio; tt[4] += neto; tt[5] += metaR;
    ct += `<tr><td>${esc(titleCase(k.vendedor))}</td><td class="num">${rutaFM(k.total)}</td><td class="num">${rutaFM(k.vencida)}</td><td class="num" style="color:${pv > 30 ? '#ff6b6b' : (pv > 15 ? '#ff9f43' : '#4ade80')};">${Math.round(pv)}%</td><td class="num" style="color:${k.vencido_60 > 0 ? '#ff6b6b' : 'var(--text)'};">${rutaFM(k.vencido_60)}</td><td class="num">${rutaFM(k.recaudo_anio)}</td>
      <td class="num">${rutaFM(neto)}</td><td class="num">${rutaFM(metaR)}</td><td class="num" style="color:${pm !== null ? colorMeta(pm) : 'var(--text)'};font-weight:700;">${pm !== null ? Math.round(pm) + '%' : '—'}</td></tr>`;
  });
  const pmT = tt[5] ? tt[4] / tt[5] * 100 : null;
  ct += `<tr style="font-weight:700;"><td>TOTAL</td><td class="num">${rutaFM(tt[0])}</td><td class="num">${rutaFM(tt[1])}</td><td class="num">${tt[0] ? Math.round(tt[1] / tt[0] * 100) : 0}%</td><td class="num">${rutaFM(tt[2])}</td><td class="num">${rutaFM(tt[3])}</td><td class="num">${rutaFM(tt[4])}</td><td class="num">${rutaFM(tt[5])}</td><td class="num" style="color:${pmT !== null ? colorMeta(pmT) : 'var(--text)'};">${pmT !== null ? Math.round(pmT) + '%' : '—'}</td></tr>`;
  // Embudo
  const e = ex.embudo || {};
  let et = th('Etapa', 'Cuentas', '$/mes potencial');
  (e.etapas || []).forEach(x => { et += `<tr><td>${esc(x.etapa)}</td><td class="num">${x.cuentas}</td><td class="num">${rutaFM(x.valor)}</td></tr>`; });
  const mot = (e.motivos_perdida || []).map(m => `${esc(String(m.motivo).replace(/_/g, ' '))}: ${m.cuentas}`).join(' · ');
  // Planes
  const pl = ex.planes || {};
  let pt = th('Estado', 'Planes', '$/mes potencial');
  (pl.estados || []).forEach(x => { pt += `<tr><td>${esc(x.estado)}</td><td class="num">${x.planes}</td><td class="num">${rutaFM(x.potencial)}</td></tr>`; });
  const cardCartera = `<div class="card"><h2>Cartera y recaudo por KAM</h2><div style="overflow-x:auto;"><table style="min-width:760px;">${ct}</table></div>
      <div style="font-size:11px;color:var(--text-dim);margin-top:6px;">Cartera: foto actual (sin histórico). Recaudo mes sin IVA = recaudo del mes en curso ÷ 1,19. Meta = venta del KAM el mes anterior. % meta = recaudo sin IVA ÷ meta; el mes está a medias, así que el color compara contra el ritmo esperado por días hábiles${dh.totales ? ` (${dh.corridos} de ${dh.totales} = ${Math.round(ritmo * 100)}%)` : ''}. Cifras en $ millones.</div></div>`;
  if (ex.restringido) return `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px;margin-top:16px;">${cardCartera}</div><div style="font-size:11px;color:var(--text-dim);margin-top:8px;">Estás viendo solo tus KAM asignados. Tipo A, embudo CRM y planes de acción son visibles para administración y gerencia.</div>`;
  return `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px;margin-top:16px;">
    <div class="card"><h2>Aliados Tipo A${mref ? ' · ' + MESES[mref - 1] : ''}</h2>${ta}</div>
    ${cardCartera}
    <div class="card"><h2>Embudo CRM</h2><table>${et}</table>
      <div style="font-size:12px;margin-top:8px;">Ganadas sin primera compra: <b style="color:${e.ganadas_sin_compra > 0 ? '#ff9f43' : '#4ade80'};">${e.ganadas_sin_compra ?? '—'}</b></div>
      <div style="font-size:11px;color:var(--text-dim);margin-top:4px;">Motivos de pérdida: ${mot || '—'}</div></div>
    <div class="card"><h2>Planes de acción</h2><table>${pt}</table>
      <div style="font-size:12px;margin-top:8px;">Pendientes hace más de 30 días: <b style="color:${pl.vencidos_30 > 0 ? '#ff9f43' : '#4ade80'};">${pl.vencidos_30 ?? '—'}</b> ($${rutaFM(pl.potencial_vencidos_30)} M/mes)</div></div>
  </div>`;
}

async function loadRuta() {
  const el = document.getElementById('view-ruta');
  el.innerHTML = '<div class="loading">Cargando ruta...</div>';
  const [r, ex] = await Promise.all([rpc('dash_ruta', { p_token: TOKEN, p_anio: ANIO }), rpc('dash_ruta_extra', { p_token: TOKEN, p_anio: ANIO }).catch(() => null)]);
  if (!r.ok) { el.innerHTML = `<div class="loading">${esc(r.error || 'No se pudo cargar')}</div>`; return; }
  const kams = (r.kams || []).filter(k => k.meses.some(m => m.presupuesto || m.venta));
  if (!kams.length) { el.innerHTML = '<div class="loading">Sin presupuesto cargado para este año.</div>'; return; }
  const total = rutaSerieTotal(kams);
  const n = Math.min(rutaMesesCerrados(), 12);
  const abierto = ANIO === ANIO_ACTUAL;
  const g = rutaGrafica(total, n);
  const meta = rutaSumar(total, 0, 12, 'presupuesto');
  const pAc = rutaSumar(total, 0, n, 'presupuesto'), vAc = rutaSumar(total, 0, n, 'venta'), pvAc = rutaSumar(total, 0, n, 'venta_prev');
  const cu = n && pAc ? vAc / pAc * 100 : null;
  const prevAnio = rutaSumar(total, 0, 12, 'venta_prev');

  if (RUTA_KAM_SEL !== 'TOTAL' && !kams.some(k => k.kam === RUTA_KAM_SEL)) RUTA_KAM_SEL = 'TOTAL';
  const selKam = RUTA_KAM_SEL === 'TOTAL' ? null : kams.find(k => k.kam === RUTA_KAM_SEL);
  const botones = [['TOTAL', 'Total']].concat(kams.map(k => [k.kam, titleCase(k.kam)])).map(b =>
    `<button class="ruta-kam" data-kam="${esc(b[0])}" style="width:auto;padding:5px 12px;font-size:12px;margin:0 6px 6px 0;${b[0] === RUTA_KAM_SEL ? '' : 'background:transparent;color:var(--text-dim);border:1px solid var(--dust);'}">${esc(b[1])}</button>`).join('');

  const kpi = (l, v, c) => `<div class="kpi"><div class="label">${l}</div><div class="value"${c ? ` style="color:${c};"` : ''}>${v}</div></div>`;
  let html = `<div class="card" style="padding:12px 20px;margin-bottom:16px;display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
    <span style="font-weight:700;font-size:14px;color:${cu !== null ? rutaColor(cu) : 'var(--text-dim)'};">${cu !== null ? rutaEstado(cu) : 'Sin meses cerrados todavía'}</span>
    <span style="font-size:12px;color:var(--text-dim);">${cu !== null ? `Acumulado ${Math.round(cu)}% de la ruta (${n} ${n === 1 ? 'mes cerrado' : 'meses cerrados'}); al ritmo actual el año cerraría en $${rutaFM(g.proyeccion)} M, ${g.proyeccion >= meta ? 'sobre' : '$' + rutaFM(meta - g.proyeccion) + ' M bajo'} la meta.` : 'El semáforo se activa al cerrar el primer mes.'}</span></div>`;
  html += `<div class="kpis">
    ${kpi('Cumplimiento a la fecha', cu !== null ? Math.round(cu) + '%' : '—', cu !== null ? rutaColor(cu) : '')}
    ${kpi('Venta vs ruta', n ? (vAc - pAc >= 0 ? '+' : '−') + '$' + rutaFM(Math.abs(vAc - pAc)) + ' M' : '—', n ? (vAc >= pAc ? '#4ade80' : '#ff6b6b') : '')}
    ${kpi('Crecimiento vs ' + (ANIO - 1), n && pvAc ? rutaPct((vAc / pvAc - 1) * 100) : '—', n && pvAc ? (vAc >= pvAc ? '#4ade80' : '#ff6b6b') : '')}
    ${kpi('Cierre proyectado', g.proyeccion !== null ? '$' + rutaFM(g.proyeccion) + ' M' : '—')}
    ${kpi('Meta oficial', '$' + rutaFM(meta) + ' M')}
    ${kpi('+18% sobre ' + (ANIO - 1), '$' + rutaFM(prevAnio * 1.18) + ' M')}
  </div>`;
  html += `<div class="card" style="margin-top:16px;"><h2>¿Vamos en ruta? Acumulado del año</h2>${g.svg}</div>`;
  html += `<div class="card" style="margin-top:16px;"><h2>Matriz mensual: presupuesto, venta, cumplimiento y crecimiento</h2>
    <div id="rutaSel">${botones}</div>
    <div style="overflow-x:auto;"><table style="min-width:900px;" id="rutaMatriz">${rutaMatriz(selKam ? selKam.meses : total, n, abierto)}</table></div>
    <div style="font-size:11px;color:var(--text-dim);margin-top:6px;">Cifras en $ millones. Verde 100% o más · naranja 90–99% · rojo menos de 90%. Crecimiento contra el mismo mes de ${ANIO - 1}.${abierto ? ' * Mes en curso: no cuenta en el cumplimiento acumulado hasta que cierre.' : ''}</div></div>`;
  html += `<div class="card" style="margin-top:16px;"><h2>Resumen por KAM, acumulado a la fecha</h2><div style="overflow-x:auto;"><table style="min-width:720px;">${rutaResumen(kams, total, n)}</table></div></div>`;
  html += rutaPalancas(r.palancas, r.mes_corte);
  const mref = n > 0 ? n : (r.mes_corte || 0);
  html += rutaBloques(ex, mref, n);
  html += `<div class="card" style="margin-top:16px;"><h2>Alertas activas</h2>${rutaAlertas(kams, n, r.palancas, r.mes_corte, g.proyeccion, meta, ex, n > 0 ? n : 0)}</div>`;
  el.innerHTML = html;
  el.querySelectorAll('.ruta-kam').forEach(b => b.addEventListener('click', () => { RUTA_KAM_SEL = b.dataset.kam; loadRuta(); }));
}
