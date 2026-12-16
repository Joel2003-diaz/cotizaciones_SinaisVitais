/* =========================================================
   Conexión Cotizaciones <-> Gestiones   (cargar DESPUÉS de script.js)
   - Busca el CUPS en la hoja de Gestiones (solo lectura)
   - Rellena la observación del PDF con el "Paquete Qx"
   - Si el CUPS no existe para esa EPS, ofrece guardarlo en Gestiones
     pidiendo solo quién dio el visto bueno
   ========================================================= */
(function () {
    if (typeof window.enviarAHoja !== 'function' || typeof norm !== 'function' || typeof mostrarMensaje !== 'function') {
        console.error('gestiones-lookup.js debe cargarse DESPUÉS de script.js');
        return;
    }

    const GESTIONES_URL = 'https://script.google.com/macros/s/AKfycbw-XAPza_WBcWtC8h3rSmhHDlILbtdPGw7LyCib_Qp4A0PJDxfgPkrotaFOG-GJeAQh/exec';
    const EPS_TODAS = 'todas las eps';
    const VIGENCIA_MS = 60000; // la caché se refresca si tiene más de 1 minuto

    let gestiones = null, cargadoEn = 0, cargando = null;

    const cups6 = v => { const s = String(v ?? '').trim().toUpperCase(); return /^\d{1,6}$/.test(s) ? s.padStart(6, '0') : s; };
    const eps = v => norm(String(v ?? '').replace(/\s+/g, ' '));

    async function cargarGestiones(forzar) {
        if (gestiones && !forzar && Date.now() - cargadoEn < VIGENCIA_MS) return gestiones;
        if (cargando) return cargando;
        cargando = (async () => {
            const res = await fetch(GESTIONES_URL + '?action=listar', { cache: 'no-store' });
            if (!res.ok) throw new Error('Error ' + res.status);
            const json = await res.json();
            if (json.error) throw new Error(json.error);
            gestiones = (json.data || []).map(r => ({ ...r, cups: cups6(r.cups) }));
            cargadoEn = Date.now();
            return gestiones;
        })();
        try { return await cargando; } finally { cargando = null; }
    }

    // { origen: 'eps' | 'todas', filas } o null
    function buscar(cups, empresa) {
        const c = cups6(cups), e = eps(empresa);
        const delCups = (gestiones || []).filter(g => g.cups === c);
        const propias = delCups.filter(g => eps(g.empresa) === e);
        if (propias.length) return { origen: 'eps', filas: propias };
        const todas = delCups.filter(g => eps(g.empresa) === EPS_TODAS);
        return todas.length ? { origen: 'todas', filas: todas } : null;
    }

    /* ---------- Interfaz ---------- */
    const css = document.createElement('style');
    css.textContent = `
      .producto-cups { grid-column: 1 / -1; }
      .cups-row { display: flex; gap: 8px; max-width: 380px; }
      .cups-row input { flex: 1; min-width: 0; }
      a.tab { text-decoration: none; }
      #cupsDialog { border: 1px solid var(--line-strong); border-radius: var(--r-lg); background: var(--surface); color: var(--ink); padding: 22px; width: min(560px, 92vw); margin: auto; }
      #cupsDialog::backdrop { background: rgba(8,16,24,.55); }
      #cupsDialog h3 { font-family: var(--font-display); margin-bottom: 6px; }
      #cupsDialog p, #cupsDialog small.nota { color: var(--ink-soft); font-size: .88rem; margin-bottom: 10px; display: block; }
      #cupsDialog ul { padding-left: 18px; margin: 0 0 14px; font-size: .9rem; }
      .cups-opt { display: block; width: 100%; text-align: left; margin-bottom: 8px; padding: 10px 12px; border: 1px solid var(--line-strong); border-radius: var(--r-sm); background: var(--surface-2); color: var(--ink); }
      .cups-opt:hover { border-color: var(--brand); }
      .cups-opt small { display: block; color: var(--ink-soft); }
      .cups-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; flex-wrap: wrap; }
    `;
    document.head.appendChild(css);

    const dlg = document.createElement('dialog');
    dlg.id = 'cupsDialog';
    document.body.appendChild(dlg);

    function abrirDialogo(html, onSubmit) {
        dlg.innerHTML = html;
        dlg.onclick = null; dlg.oncancel = null;
        return new Promise(resolve => {
            const cerrar = v => { if (dlg.open) dlg.close(); resolve(v); };
            dlg.oncancel = () => resolve(null);
            dlg.onclick = e => {
                const b = e.target.closest('[data-r]');
                if (b) cerrar(onSubmit ? null : b.dataset.r);
            };
            const form = $('form', dlg);
            if (form) form.onsubmit = e => { e.preventDefault(); const v = onSubmit(form); if (v) cerrar(v); };
            dlg.showModal();
            const foco = $('input', dlg); if (foco) foco.focus();
        });
    }

    async function elegir(filas, cups) {
        const html = `<h3>CUPS ${esc(cups)}: hay ${filas.length} gestiones</h3><p>Elige la que corresponde a esta cotización.</p>` +
            filas.map((g, i) => `<button type="button" class="cups-opt" data-r="${i}"><strong>${esc(g.descripcion)}</strong>
                <small>${esc(String(g.empresa).trim())} · ${fmtCOP(Number(g.valor) || 0)}</small><small>${esc(String(g.paquete).slice(0, 140))}</small></button>`).join('') +
            `<div class="cups-actions"><button type="button" class="btn btn-ghost" data-r="x">Cancelar</button></div>`;
        const r = await abrirDialogo(html, null);
        return r !== null && filas[Number(r)] ? filas[Number(r)] : null;
    }

    function pedirVistoBueno(pendientes, empresa) {
        const conocidos = [...new Set((gestiones || []).map(g => String(g.visto || '').trim()).filter(v => v && eps(v) !== 'pendiente'))].sort();
        const html = `<form novalidate>
            <h3>¿Guardarlo ahora para que la próxima vez se autorrellene?</h3>
            <p>No hay gestión para <strong>${esc(empresa)}</strong> con:</p>
            <ul>${pendientes.map(p => `<li>${esc(p.cups)} · ${esc(p.descripcion || 'sin descripción')}</li>`).join('')}</ul>
            <div class="field req"><label for="vbNombre">Visto bueno por</label>
                <input id="vbNombre" list="vbLista" placeholder="Nombre de quien dio el visto bueno" autocomplete="off">
                <datalist id="vbLista">${conocidos.map(n => `<option value="${esc(n)}"></option>`).join('')}</datalist></div>
            <small class="nota" style="margin-top:8px">Se guarda con el paquete = observación de esta cotización, y con el nombre y documento del paciente de la cotización.</small>
            <div class="cups-actions">
                <button type="button" class="btn btn-ghost" data-r="no">Ahora no</button>
                <button type="submit" class="btn btn-primary">Guardar en Gestiones</button>
            </div></form>`;
        return abrirDialogo(html, form => {
            const input = $('#vbNombre', form);
            const v = input.value.trim().toUpperCase();
            if (!v) { input.focus(); mostrarMensaje('error', 'Escribe quién dio el visto bueno'); return null; }
            return v;
        });
    }

    const disparar = el => el.dispatchEvent(new Event('input', { bubbles: true }));

    async function alBuscar(btn) {
        if (!btn || btn.disabled) return;
        const item = btn.closest('.producto-item');
        const inputCups = $('.cups', item);
        const cups = cups6(inputCups.value);
        if (!cups) { mostrarMensaje('error', 'Escribe el código CUPS'); inputCups.focus(); return; }
        inputCups.value = cups;

        const ed = btn.closest('#editorBody');
        const selEps = ed ? $('[data-f="empresa"]', ed) : $('#EMPRESA');
        const obs = ed ? $('[data-f="observacionGeneral"]', ed) : $('#OBSERVACION_GENERAL');
        if (!selEps || !obs) return;
        if (!selEps.value) { mostrarMensaje('error', 'Primero selecciona la Empresa / EPS'); selEps.focus(); return; }

        btn.disabled = true;
        let g, origen;
        try {
            try { await cargarGestiones(false); }
            catch (e) {
                if (!gestiones) { mostrarMensaje('error', 'No se pudo leer Gestiones: ' + e.message); return; }
            }
            const r = buscar(cups, selEps.value);
            if (!r) {
                mostrarMensaje('info', `CUPS ${cups} no está en Gestiones para esta EPS. Escribe la observación y al guardar podrás registrarlo.`);
                return;
            }
            origen = r.origen;
            g = r.filas.length === 1 ? r.filas[0] : await elegir(r.filas, cups);
        } finally { btn.disabled = false; }
        if (!g) return;

        const paquete = String(g.paquete || '').trim();
        if (paquete && !norm(obs.value).includes(norm(paquete))) {
            obs.value = obs.value.trim() ? obs.value.trim() + '\n' + paquete : paquete;
            disparar(obs);
        }
        const desc = $('.servicio-cotizado', item), val = $('.valor-unitario', item);
        if (!desc.value.trim() && g.descripcion) { desc.value = g.descripcion; disparar(desc); }
        if (!val.value && Number(g.valor)) { val.value = Number(g.valor); disparar(val); }

        mostrarMensaje('success', origen === 'eps'
            ? `Paquete Qx cargado en la observación (CUPS ${cups})`
            : `Sin gestión propia de esta EPS: se usó «TODAS LAS EPS» (CUPS ${cups})`);
    }

    document.addEventListener('click', e => {
        const b = e.target.closest('.btn-buscar-cups');
        if (b) alBuscar(b);
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Enter' && e.target.matches && e.target.matches('.cups')) {
            e.preventDefault();
            alBuscar($('.btn-buscar-cups', e.target.closest('.producto-item')));
        }
    });

    /* ---------- Guardar en Gestiones lo que nunca se había cotizado ---------- */
    async function ofrecerGuardar(payload) {
        const paquete = String(payload.OBSERVACION_GENERAL || '').trim();
        if (!paquete) return;
        let detalle;
        try { detalle = JSON.parse(payload.DETALLE_JSON || '{}'); } catch (e) { return; }

        try { await cargarGestiones(true); } catch (e) { if (!gestiones) throw e; }

        const empresa = String(payload.EMPRESA || '').trim();
        const candidatos = (detalle.productos || []).map(p => ({ ...p, cups: cups6(p.cups) }))
            .filter(p => /^\d{6}$/.test(p.cups) && !buscar(p.cups, empresa));
        const pendientes = candidatos.filter((p, i) => candidatos.findIndex(q => q.cups === p.cups) === i);
        if (!pendientes.length) return;

        const visto = await pedirVistoBueno(pendientes, empresa);
        if (!visto) return;

        for (const p of pendientes) {
            const nueva = {
                action: 'crear', cups: p.cups, descripcion: p.descripcion, empresa,
                valor: p.valorUnitario, paquete, visto,
                documento: String(payload.DOCUMENTO || ''), nombre: String(payload.NOMBRES || ''),
                especialidad: payload.ESPECIALIDAD || ''
            };
            const res = await fetch(GESTIONES_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(nueva) });
            if (!res.ok) throw new Error('Error ' + res.status);
            const json = await res.json();
            if (json.error) throw new Error(json.error);
            gestiones.push({ ...nueva, rowId: json.data && json.data.rowId });
            mostrarMensaje('success', `CUPS ${p.cups} guardado en Gestiones`);
        }
    }

    // Se engancha al guardado de cotizaciones sin cambiar su lógica
    const original = window.enviarAHoja;
    window.enviarAHoja = async function (payload) {
        const r = await original.apply(this, arguments);
        try { await ofrecerGuardar(payload); }
        catch (e) { console.warn('Gestiones:', e); mostrarMensaje('error', 'La cotización se guardó, pero no se pudo registrar en Gestiones: ' + e.message); }
        return r;
    };

    cargarGestiones(false).catch(() => {}); // precarga silenciosa
})();
