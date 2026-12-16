/* =========================================================
   Gestiones dentro de Cotizaciones   (cargar DESPUÉS de script.js)
   1) Pestaña "Gestiones": listar, filtrar por EPS, crear, editar, eliminar
   2) Botón "Buscar" de cada producto: por CUPS o por palabra clave
      -> rellena la observación del PDF con el Paquete Qx
   3) Al guardar una cotización nueva, ofrece registrar en Gestiones
      lo que no existía (pidiendo solo el visto bueno)
   ========================================================= */
(function () {
    const necesarias = ['enviarAHoja', 'norm', 'esc', 'mostrarMensaje', 'fmtCOP', 'setSelect', 'ocupado'];
    if (necesarias.some(n => typeof window[n] !== 'function')) {
        console.error('gestiones.js debe cargarse DESPUÉS de script.js');
        return;
    }

    const GESTIONES_URL = 'https://script.google.com/macros/s/AKfycbzcptd-Ql6p1FNv2WWHDtsKRiZTDLvHAUlt6q2ykfTfdIPbcTYQ4ty0akgu888kjFLF/exec';
    const EPS_TODAS = 'todas las eps';
    const VIGENCIA_MS = 60000;
    const PAGINA = 20;

    const EPS_LISTA = ['EPS NO CONVENIO', 'TODAS LAS EPS', 'DUSAKAWI EPS-I', 'ENTIDAD PROMOTORA DE SALUD SANITAS S.A.S', 'EPS SURAMERICANA S.A',
        'COLMENA RIESGOS PROFESIONALES S.A.', 'FIDEICOMISOS PATRIMONIOS AUTONÓMOS FIDUCIARIA LA PREVISORA S.A.', 'GOBERNACION DEL CESAR (SEC DE SALUD)',
        'AXA COLPATRIA SEGUROS DE VIDA S.A', 'EPS Familiar De Colombia S.A.S', 'SUMIMEDICAL SAS', 'MUTUAL SER', 'PARTICULAR', 'ASMET SALUD',
        'COOSALUD ENTIDAD PROMOTORA DE SALUD S.A', 'SALUD TOTAL EPS - S.SA.', 'PROTEGER EPS S.A.S.', 'NUEVA EPS', 'REGIONAL DE ASEGURAMIENTO Nº 8',
        'POSITIVA COMPAÑÍA DE SEGUROS S.A. (ARL)', 'CAPITAL SALUD EPS-S', 'SAVIA SALUD', 'EPS FAMISANAR SAS'];
    const ESP_LISTA = ['CIRUGIA MAXILOFACIAL', 'ORTOPEDIA', 'CIRUGIA PLASTICA', 'NEUROCIRUGIA', 'CIRUGIA DE TORAX', 'CIRUGIA GENERAL', 'GASTROENTEROLOGIA',
        'UROLOGIA', 'GINECOLOGIA', 'INTENSIVISTA', 'MEDICINA INTERNA', 'RADIOLOGÍA INTERVENCIONISTA', 'NEONATOLOGIA', 'PEDIATRIA', 'INFECTOLOGIA',
        'NEFROLOGIA', 'CARDIOLOGIA', 'OFTALMOLOGIA', 'NEUROLOGIA', 'OTORRINOLARINGOLOGIA'];

    /* ---------- Utilidades ---------- */
    const cups6 = v => { const s = String(v ?? '').trim().toUpperCase(); return /^\d{1,6}$/.test(s) ? s.padStart(6, '0') : s; };
    const eps = v => norm(String(v ?? '').replace(/\s+/g, ' '));
    const limpiar = s => norm(s).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const nombreEps = g => String(g.empresa || '').trim() || 'Sin empresa';
    const lista = () => datos || [];

    /* ---------- Datos (caché compartida por toda la página) ---------- */
    let datos = null, cargadoEn = 0, pendiente = null, errorCarga = null;

    async function cargar(forzar) {
        if (datos && !forzar && Date.now() - cargadoEn < VIGENCIA_MS) return datos;
        if (pendiente) return pendiente;
        errorCarga = null;
        if (!datos) renderTodo();
        pendiente = (async () => {
            try {
                const res = await fetch(GESTIONES_URL + '?action=listar', { cache: 'no-store' });
                if (!res.ok) throw new Error('Error ' + res.status);
                const fin = '…' + GESTIONES_URL.slice(-10);
                let json;
                try { json = await res.json(); }
                catch (e) { throw new Error('La URL (' + fin + ') no devolvió datos JSON. Revisa que la implementación tenga acceso para «Cualquier persona».'); }
                if (Array.isArray(json)) throw new Error('La URL (' + fin + ') devuelve COTIZACIONES, no gestiones. Es la URL de otro script.');
                if (json.error) throw new Error(json.error);
                if (!Array.isArray(json.data)) throw new Error('La URL (' + fin + ') no devolvió la lista de gestiones.');
                datos = json.data.map(r => ({ ...r, cups: cups6(r.cups) }));
                cargadoEn = Date.now();
                return datos;
            } catch (e) { errorCarga = e.message; throw e; }
            finally { pendiente = null; renderTodo(); }
        })();
        return pendiente;
    }

    async function post(cuerpo) {
        const res = await fetch(GESTIONES_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(cuerpo) });
        if (!res.ok) throw new Error('Error ' + res.status);
        const json = await res.json();
        if (json.error) throw new Error(json.error);
        return json.data;
    }

    /* ---------- Búsquedas ---------- */
    // Por CUPS: { origen: 'eps' | 'todas', filas } o null
    function buscar(cups, empresa) {
        const c = cups6(cups), e = eps(empresa);
        const delCups = lista().filter(g => g.cups === c);
        const propias = delCups.filter(g => eps(g.empresa) === e);
        if (propias.length) return { origen: 'eps', filas: propias };
        const todas = delCups.filter(g => eps(g.empresa) === EPS_TODAS);
        return todas.length ? { origen: 'todas', filas: todas } : null;
    }
    // Por palabra clave: las de esa EPS; si no hay ninguna, las de "TODAS LAS EPS"
    function buscarPalabra(texto, empresa) {
        const ws = limpiar(texto).split(' ').filter(Boolean);
        if (!ws.length) return [];
        const e = eps(empresa);
        const evaluar = esDeLaEps => lista()
            .filter(g => esDeLaEps(eps(g.empresa)))
            .map(g => {
                const d = limpiar(g.descripcion), todo = d + ' ' + limpiar(g.cups + ' ' + g.paquete);
                return ws.every(w => todo.includes(w)) ? { g, puntos: ws.every(w => d.includes(w)) ? 0 : 1 } : null;
            })
            .filter(Boolean).sort((a, b) => a.puntos - b.puntos).map(x => x.g);
        const propias = evaluar(x => x === e);
        return (propias.length ? propias : evaluar(x => x === EPS_TODAS)).slice(0, 30);
    }
    // Valor de respaldo: si la gestión de la EPS no trae valor, se toma el de "TODAS LAS EPS"
    function valorDe(g) {
        if (Number(g.valor)) return Number(g.valor);
        const alt = lista().find(x => eps(x.empresa) === EPS_TODAS && Number(x.valor) &&
            (g.cups ? x.cups === g.cups : limpiar(x.descripcion) === limpiar(g.descripcion)));
        return alt ? Number(alt.valor) : 0;
    }
    function existeDescripcion(desc, empresa) {
        const e = eps(empresa), d = limpiar(desc);
        return lista().some(g => { const ge = eps(g.empresa); return (ge === e || ge === EPS_TODAS) && limpiar(g.descripcion) === d; });
    }

    /* ---------- Estilos y ventana de selección ---------- */
    const css = document.createElement('style');
    css.textContent = `
      .producto-cups { grid-column: 1 / -1; }
      .cups-row { display: flex; gap: 8px; max-width: 460px; }
      .cups-row input { flex: 1; min-width: 0; }
      #cupsDialog { border: 1px solid var(--line-strong); border-radius: var(--r-lg); background: var(--surface); color: var(--ink); padding: 22px; width: min(600px, 92vw); margin: auto; }
      #cupsDialog::backdrop { background: rgba(8,16,24,.55); }
      #cupsDialog h3 { font-family: var(--font-display); margin-bottom: 6px; }
      #cupsDialog p, #cupsDialog small.nota { color: var(--ink-soft); font-size: .88rem; margin-bottom: 10px; display: block; }
      #cupsDialog ul { padding-left: 18px; margin: 0 0 14px; font-size: .9rem; }
      .cups-lista { max-height: 52vh; overflow-y: auto; }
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

    async function elegir(filas, titulo) {
        const html = `<h3>${esc(titulo)}</h3><p>Elige la gestión que corresponde a esta cotización.</p><div class="cups-lista">` +
            filas.map((g, i) => `<button type="button" class="cups-opt" data-r="${i}"><strong>${esc(g.descripcion)}</strong>
                <small>${g.cups ? 'CUPS ' + esc(g.cups) + ' · ' : 'Sin CUPS · '}${eps(g.empresa) === EPS_TODAS ? 'TODAS LAS EPS' : esc(nombreEps(g))} · ${fmtCOP(Number(g.valor) || 0)}</small>
                <small>${esc(String(g.paquete || '').slice(0, 140))}</small></button>`).join('') +
            `</div><div class="cups-actions"><button type="button" class="btn btn-ghost" data-r="x">Cancelar</button></div>`;
        const r = await abrirDialogo(html, null);
        return r !== null && filas[Number(r)] ? filas[Number(r)] : null;
    }

    function pedirVistoBueno(pendientes, empresa) {
        const conocidos = [...new Set(lista().map(g => String(g.visto || '').trim()).filter(v => v && eps(v) !== 'pendiente'))].sort();
        const html = `<form novalidate>
            <h3>¿Guardarlo ahora para que la próxima vez se autorrellene?</h3>
            <p>No hay gestión para <strong>${esc(empresa)}</strong> con:</p>
            <ul>${pendientes.map(p => `<li>${p.cups ? esc(p.cups) + ' · ' : ''}${esc(p.descripcion)}</li>`).join('')}</ul>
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

    /* =====================================================
       Botón "Buscar" de cada producto
       ===================================================== */
    const disparar = el => el.dispatchEvent(new Event('input', { bubbles: true }));

    async function alBuscar(btn) {
        if (!btn || btn.disabled) return;
        const item = btn.closest('.producto-item');
        const entrada = $('.cups', item);
        const texto = entrada.value.trim();
        if (!texto) { mostrarMensaje('error', 'Escribe un CUPS o una palabra clave (ej: clavo, balón)'); entrada.focus(); return; }

        const ed = btn.closest('#editorBody');
        const selEps = ed ? $('[data-f="empresa"]', ed) : $('#EMPRESA');
        const obs = ed ? $('[data-f="observacionGeneral"]', ed) : $('#OBSERVACION_GENERAL');
        if (!selEps || !obs) return;
        if (!selEps.value) { mostrarMensaje('error', 'Primero selecciona la Empresa / EPS'); selEps.focus(); return; }

        btn.disabled = true;
        let g, aviso = '';
        try {
            try { await cargar(false); }
            catch (e) { if (!datos) { mostrarMensaje('error', 'No se pudo leer Gestiones: ' + e.message); return; } }

            let filas, titulo;
            if (/^\d{1,6}$/.test(texto)) {
                const cups = cups6(texto);
                entrada.value = cups;
                const r = buscar(cups, selEps.value);
                if (!r) { mostrarMensaje('info', `CUPS ${cups} no está en Gestiones para esta EPS. Escribe la observación y al guardar podrás registrarlo.`); return; }
                filas = r.filas; titulo = `CUPS ${cups}: hay ${filas.length} gestiones`;
                if (r.origen === 'todas') aviso = ' (de «TODAS LAS EPS»)';
            } else {
                filas = buscarPalabra(texto, selEps.value);
                if (!filas.length) { mostrarMensaje('info', `Sin resultados para «${texto}» en esta EPS. Prueba con otra palabra o escribe la observación a mano.`); return; }
                titulo = `${filas.length} resultado${filas.length > 1 ? 's' : ''} para «${texto}»` +
                    (filas.every(x => eps(x.empresa) === EPS_TODAS) ? ' (sin gestión propia de esta EPS: se usa «TODAS LAS EPS»)' : '');
            }
            g = filas.length === 1 ? filas[0] : await elegir(filas, titulo);
        } finally { btn.disabled = false; }
        if (!g) return;

        entrada.value = /^\d{6}$/.test(g.cups) ? g.cups : '';   // solo se guarda un CUPS real, nunca la palabra buscada
        const paquete = String(g.paquete || '').trim();
        if (paquete && !norm(obs.value).includes(norm(paquete))) {
            obs.value = obs.value.trim() ? obs.value.trim() + '\n' + paquete : paquete;
            disparar(obs);
        }
        const desc = $('.servicio-cotizado', item), val = $('.valor-unitario', item);
        if (!desc.value.trim() && g.descripcion) { desc.value = g.descripcion; disparar(desc); }
        const valorFinal = valorDe(g);
        if (!val.value && valorFinal) { val.value = valorFinal; disparar(val); }

        const deTodas = eps(g.empresa) === EPS_TODAS && eps(g.empresa) !== eps(selEps.value);
        mostrarMensaje('success', deTodas ? 'Paquete Qx cargado (gestión de «TODAS LAS EPS»)' : 'Paquete Qx cargado en la observación' + aviso);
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

    /* ---------- Ofrecer guardar en Gestiones lo que no existía ---------- */
    async function ofrecerGuardar(payload) {
        if (payload.action === 'UPDATE') return;   // solo en cotizaciones nuevas
        const paquete = String(payload.OBSERVACION_GENERAL || '').trim();
        if (!paquete) return;
        let detalle;
        try { detalle = JSON.parse(payload.DETALLE_JSON || '{}'); } catch (e) { return; }

        try { await cargar(true); } catch (e) { if (!datos) throw e; }

        const empresa = String(payload.EMPRESA || '').trim();
        const candidatos = (detalle.productos || [])
            .map(p => ({ ...p, cups: /^\d{6}$/.test(cups6(p.cups)) ? cups6(p.cups) : '', descripcion: String(p.descripcion || '').trim() }))
            .filter(p => p.descripcion && !(p.cups ? buscar(p.cups, empresa) : existeDescripcion(p.descripcion, empresa)));
        const pendientes = candidatos.filter((p, i) => candidatos.findIndex(q => (q.cups || q.descripcion) === (p.cups || p.descripcion)) === i);
        if (!pendientes.length) return;

        const visto = await pedirVistoBueno(pendientes, empresa);
        if (!visto) return;

        for (const p of pendientes) {
            await post({
                action: 'crear', cups: p.cups, descripcion: p.descripcion, empresa, valor: p.valorUnitario, paquete, visto,
                documento: String(payload.DOCUMENTO || ''), nombre: String(payload.NOMBRES || ''), especialidad: payload.ESPECIALIDAD || ''
            });
            mostrarMensaje('success', 'Guardado en Gestiones: ' + (p.cups || p.descripcion));
        }
        await cargar(true).catch(() => {});
    }

    const original = window.enviarAHoja;
    window.enviarAHoja = async function (payload) {
        const r = await original.apply(this, arguments);
        try { await ofrecerGuardar(payload); }
        catch (e) { console.warn('Gestiones:', e); mostrarMensaje('error', 'La cotización se guardó, pero no se pudo registrar en Gestiones: ' + e.message); }
        return r;
    };

    /* =====================================================
       Pestaña "Gestiones"
       ===================================================== */
    const hayPanel = !!document.getElementById('gLista');
    const ui = { eps: 'Todas', q: '', limite: PAGINA };
    let ultimoVisto = '';

    function filtrar() {
        const ws = limpiar(ui.q).split(' ').filter(Boolean);
        return lista().filter(g =>
            (ui.eps === 'Todas' || nombreEps(g) === ui.eps) &&
            (!ws.length || ws.every(w => limpiar([g.cups, g.descripcion, g.empresa, g.especialidad, g.paquete].join(' ')).includes(w)))
        ).reverse(); // las más recientes primero
    }

    function renderMenu() {
        const cuenta = {};
        lista().forEach(g => { const n = nombreEps(g); cuenta[n] = (cuenta[n] || 0) + 1; });
        if (ui.eps !== 'Todas' && !cuenta[ui.eps]) ui.eps = 'Todas';
        const item = (valor, texto, n) => `<button type="button" class="g-item${ui.eps === valor ? ' active' : ''}" data-eps="${esc(valor)}">
            <span class="g-item__txt">${esc(texto)}</span><span class="g-count">${n}</span></button>`;
        $('#gMenu').innerHTML = item('Todas', 'Todas las empresas', lista().length) +
            Object.keys(cuenta).sort((a, b) => a.localeCompare(b, 'es')).map(n => item(n, n, cuenta[n])).join('');
    }

    function renderTodo() {
        if (!hayPanel) return;
        const badge = $('#gBadge');
        badge.hidden = !datos; badge.textContent = lista().length;

        const cont = $('#gLista'), estado = $('#gEstado'), conteo = $('#gConteo'), mas = $('#gMas');
        estado.hidden = true; mas.hidden = true; cont.hidden = false;

        if (!datos && pendiente) { conteo.textContent = 'Cargando gestiones...'; cont.innerHTML = ''; return; }
        if (!datos && errorCarga) {
            conteo.textContent = ''; cont.hidden = true;
            estado.className = 'state state--error';
            estado.innerHTML = `<strong>No se pudieron cargar las gestiones</strong>${esc(errorCarga)}<br>
                Verifica que la URL de Gestiones en gestiones.js sea la correcta.<br>
                <button type="button" class="btn btn-secondary" id="gReintentar"><i class="fas fa-rotate"></i> Reintentar</button>`;
            estado.hidden = false;
            $('#gReintentar').onclick = () => cargar(true).catch(() => {});
            return;
        }
        if (!datos) { conteo.textContent = ''; cont.innerHTML = ''; return; }

        renderMenu();
        const filas = filtrar();
        conteo.textContent = filas.length === lista().length ? `${lista().length} gestiones` : `${filas.length} de ${lista().length} gestiones`;

        if (!filas.length) {
            cont.hidden = true;
            estado.className = 'state';
            estado.innerHTML = lista().length
                ? '<strong>Ninguna gestión coincide</strong>Cambia la búsqueda o el filtro de EPS.'
                : '<strong>Aún no hay gestiones</strong>Pulsa «Nueva gestión» para registrar la primera.';
            estado.hidden = false;
            return;
        }
        const visibles = filas.slice(0, ui.limite);
        cont.innerHTML = visibles.map(g => `
        <article class="g-card" data-id="${esc(g.rowId)}">
            <div class="g-grid">
                <div class="g-f g-cups"><span>CUPS</span><b>${esc(g.cups) || '—'}</b></div>
                <div class="g-f g-desc"><span>Descripción</span>${esc(g.descripcion) || '—'}</div>
                <div class="g-f g-esp"><span>Especialidad</span>${esc(g.especialidad) || '—'}</div>
                <div class="g-f g-eps"><span>Empresa</span>${esc(nombreEps(g))}</div>
                <div class="g-f g-val"><span>Valor</span><b>${fmtCOP(Number(g.valor) || 0)}</b></div>
                <div class="g-f g-paq" title="Clic para ver completo"><span>Paquete Qx</span><div class="g-clamp">${esc(g.paquete) || '—'}</div></div>
                <div class="g-f g-vis"><span>Visto bueno</span>${esc(g.visto) || '—'}</div>
                <div class="g-f g-doc"><span>Documento</span>${esc(g.documento) || '—'}</div>
                <div class="g-f g-pac"><span>Paciente</span>${esc(g.nombre) || '—'}</div>
            </div>
            <div class="g-card__foot">
                <button type="button" class="btn btn-secondary" data-act="editar"><i class="fas fa-pen"></i> Editar</button>
                <button type="button" class="btn btn-ghost g-del" data-act="eliminar"><i class="fas fa-trash-alt"></i> Eliminar</button>
            </div>
        </article>`).join('');
        mas.hidden = filas.length <= visibles.length;
        mas.textContent = `Mostrar más (${filas.length - visibles.length} restantes)`;
    }

    /* ---------- Formulario nueva / editar ---------- */
    function abrirForm(g) {
        const set = (id, v) => { $('#' + id).value = v ?? ''; };
        $('#gTitulo').textContent = g ? 'Editar gestión' : 'Nueva gestión';
        set('gRowId', g ? g.rowId : '');
        set('gCups', g ? g.cups : '');
        setSelect($('#gEmpresa'), g ? String(g.empresa).trim() : (EPS_LISTA.includes(ui.eps) ? ui.eps : ''));
        setSelect($('#gEspecialidad'), g ? String(g.especialidad).trim() : '');
        set('gDescripcion', g ? g.descripcion : '');
        set('gValor', g && g.valor !== '' ? g.valor : '');
        set('gPaquete', g ? g.paquete : '');
        set('gVisto', g ? g.visto : ultimoVisto);
        set('gDocumento', g ? g.documento : '123456');
        set('gNombre', g ? g.nombre : 'NO REGISTRA');
        $('#gDialog').showModal();
        $('.drawer__body', $('#gDialog')).scrollTop = 0;
    }

    async function guardarForm() {
        const f = $('#gForm'), c = $('#gCups');
        c.value = cups6(c.value);
        if (!f.checkValidity()) { f.reportValidity(); return; }
        const v = id => $('#' + id).value.trim();
        const data = {
            cups: v('gCups'), descripcion: v('gDescripcion'), empresa: v('gEmpresa'), valor: v('gValor'), paquete: v('gPaquete'),
            visto: v('gVisto').toUpperCase(), documento: v('gDocumento'), nombre: v('gNombre'), especialidad: v('gEspecialidad')
        };
        const id = v('gRowId');
        const btn = $('#gGuardar');
        ocupado(btn, true);
        try {
            if (id) await post({ action: 'actualizar', rowId: id, ...data });
            else await post({ action: 'crear', ...data });
            ultimoVisto = data.visto;
            $('#gDialog').close();
            mostrarMensaje('success', id ? 'Gestión actualizada' : 'Gestión guardada');
            await cargar(true).catch(() => {});
        } catch (e) {
            console.error(e);
            mostrarMensaje('error', 'No se pudo guardar: ' + e.message);
        } finally { ocupado(btn, false); }
    }

    async function eliminar(g) {
        if (!confirm(`¿Eliminar definitivamente la gestión «${g.descripcion}» de ${nombreEps(g)}?`)) return;
        try {
            await post({ action: 'eliminar', rowId: g.rowId });
            mostrarMensaje('success', 'Gestión eliminada');
            await cargar(true).catch(() => {});
        } catch (e) { mostrarMensaje('error', 'No se pudo eliminar: ' + e.message); }
    }

    if (hayPanel) {
        // Selectores del formulario
        $('#gEmpresa').innerHTML = '<option value="">Selecciona una EPS</option>' + EPS_LISTA.map(e => `<option value="${esc(e)}">${esc(e)}</option>`).join('');
        $('#gEspecialidad').innerHTML = '<option value="">Selecciona una especialidad</option>' + ESP_LISTA.map(e => `<option value="${esc(e)}">${esc(e)}</option>`).join('');

        $('#gForm').addEventListener('submit', e => e.preventDefault());
        $('#gNueva').addEventListener('click', () => abrirForm(null));
        $('#gRefrescar').addEventListener('click', () => cargar(true).catch(e => mostrarMensaje('error', 'No se pudo actualizar: ' + e.message)));
        $('#gGuardar').addEventListener('click', guardarForm);
        $('#gCancelar').addEventListener('click', () => $('#gDialog').close());
        $('#gCerrar').addEventListener('click', () => $('#gDialog').close());
        $('#gDialog').addEventListener('click', e => { if (e.target === $('#gDialog')) $('#gDialog').close(); });

        let espera;
        $('#gBuscar').addEventListener('input', e => {
            clearTimeout(espera);
            espera = setTimeout(() => { ui.q = e.target.value; ui.limite = PAGINA; renderTodo(); }, 150);
        });
        $('#gMenu').addEventListener('click', e => {
            const b = e.target.closest('[data-eps]');
            if (!b) return;
            ui.eps = b.dataset.eps; ui.limite = PAGINA; renderTodo();
        });
        $('#gMas').addEventListener('click', () => { ui.limite += PAGINA; renderTodo(); });
        $('#gLista').addEventListener('click', e => {
            const card = e.target.closest('.g-card');
            if (!card) return;
            const g = lista().find(x => String(x.rowId) === card.dataset.id);
            const btn = e.target.closest('[data-act]');
            if (btn && g) { if (btn.dataset.act === 'editar') abrirForm(g); else eliminar(g); return; }
            if (e.target.closest('.g-paq')) card.classList.toggle('g-open');
        });

        const tabBtn = document.querySelector('[data-tab="gestiones"]');
        if (tabBtn) tabBtn.addEventListener('click', () => { renderTodo(); cargar(false).catch(() => {}); });
    }

    cargar(false).catch(() => {});   // precarga silenciosa
})();
