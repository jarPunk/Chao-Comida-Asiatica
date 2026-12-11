/* CHAO · Clientes — carga, listado, buscador y modal de cliente (antes en app.js) */
let clientDateFilter = '';

const clientTable = document.querySelector('#view-clientes .table-panel table');
let clientTableScroller = clientTable?.parentElement;
if (clientTable && !clientTable.parentElement.classList.contains('client-table-scroll')) {
  const scroller = document.createElement('div');
  scroller.className = 'client-table-scroll';
  scroller.tabIndex = 0;
  scroller.setAttribute('role', 'region');
  scroller.setAttribute('aria-label', 'Tabla de clientes; desplázate horizontalmente para ver todas las columnas.');
  clientTable.before(scroller);
  scroller.append(clientTable);
  clientTableScroller = scroller;
}
if (clientTableScroller && !clientTableScroller.parentElement.querySelector('.client-table-hint')) {
  const hint = document.createElement('p');
  hint.className = 'client-table-hint';
  hint.textContent = 'Desliza la tabla horizontalmente para ver todas las columnas.';
  clientTableScroller.after(hint);
}

function normalizedClientName(nombres, apellidos) {
  return `${nombres} ${apellidos}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function findDuplicateClient(nombres, apellidos, currentId = '') {
  const name = normalizedClientName(nombres, apellidos);
  return clients.find((client) => String(client.id) !== String(currentId) && normalizedClientName(client.nombres, client.apellidos) === name);
}

function clientCreatedDay(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

async function loadClients() {
  if (!supabaseClient || !isAuthenticated) return;
  try {
    const [cliRes, famRes] = await Promise.all([
      supabaseClient.from('clientes').select('id, nombres, apellidos, telefono, familia_id, relacion_familiar, activo, created_at').order('apellidos'),
      supabaseClient.from('familias').select('id, nombre').order('nombre')
    ]);
    if (cliRes.error) throw cliRes.error;
    clients = cliRes.data || [];
    families = famRes.data || [];
  } catch (err) {
    console.error(err);
    showToast('No se pudieron cargar los clientes');
  } finally {
    renderClientPicker();
    renderClients();
  }
}

function renderClientPicker() {
  const picker = document.querySelector('[data-client-picker]');
  if (!picker) return;
  picker.querySelector('.client-results').innerHTML = '<button type="button" data-client-id="">Cliente ocasional</button>' + clients.filter((client) => client.activo).map((client) => `<button type="button" data-client-id="${menuEscape(client.id)}"><strong>${menuEscape(client.nombres)} ${menuEscape(client.apellidos)}</strong><small>${menuEscape(client.telefono || 'Sin celular registrado')}</small></button>`).join('');
}

function syncClientClear(picker) {
  const search = picker?.querySelector('[data-client-search]');
  const clear = picker?.querySelector('[data-client-clear]');
  if (search && clear) clear.hidden = !search.value;
}

function setupClientSearch() {
  const form = document.querySelector('#order-form');
  if (!form || form.querySelector('[data-client-picker]')) return;
  const clientLabel = form.querySelector('[data-client-label]') || form.querySelector('.order-details label');
  if (!clientLabel) return;
  const picker = document.createElement('div');
  picker.dataset.clientPicker = 'true';
  picker.className = 'client-picker';
  picker.innerHTML = '<input id="order-client-search" name="client_search" type="search" data-client-search placeholder="Ej. María Pérez" autocomplete="off" /><button type="button" class="client-clear" data-client-clear aria-label="Limpiar búsqueda" hidden>×</button><input type="hidden" name="cliente_id" value="" /><div class="client-results"></div>';
  const clientField = document.createElement('div');
  clientField.className = 'order-client-field';
  const label = document.createElement('label');
  label.htmlFor = 'order-client-search';
  label.textContent = 'Buscar cliente por nombre o celular';
  clientField.append(label, picker);
  clientLabel.replaceWith(clientField);
  const search = picker.querySelector('[data-client-search]');
  const clear = picker.querySelector('[data-client-clear]');
  search.addEventListener('focus', () => picker.querySelector('.client-results').classList.add('open'));
  search.addEventListener('input', (event) => {
    const term = normalizeClientSearch(event.target.value);
    picker.querySelector('.client-results').classList.add('open');
    picker.querySelectorAll('.client-results button').forEach((button) => { button.hidden = Boolean(term) && !normalizeClientSearch(button.textContent).includes(term); });
    syncClientClear(picker);
  });
  clear.addEventListener('click', () => {
    search.value = '';
    picker.querySelector('[name="cliente_id"]').value = '';
    picker.querySelectorAll('.client-results button').forEach((button) => { button.hidden = false; });
    picker.querySelector('.client-results').classList.add('open');
    search.focus();
    syncClientClear(picker);
    updateOrderDetailsSummary();
  });
  picker.querySelector('.client-results').addEventListener('click', (event) => {
    const option = event.target.closest('[data-client-id]');
    if (!option) return;
    picker.querySelector('[name="cliente_id"]').value = option.dataset.clientId;
    search.value = option.dataset.clientId ? option.querySelector('strong').textContent : '';
    picker.querySelector('.client-results').classList.remove('open');
    syncClientClear(picker);
    updateOrderDetailsSummary();
  });
  if (!picker.querySelector('[data-quick-client]')) picker.insertAdjacentHTML('beforeend', '<button type="button" class="secondary-button quick-client-button" data-quick-client>＋ Nuevo cliente</button>');
  renderClientPicker();
}

function formatClientDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-BO', { timeZone: 'America/La_Paz', day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
}

function normalizeClientSearch(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function clientMatchesSearch(client, term) {
  if (!term) return true;
  const nameParts = `${client.nombres} ${client.apellidos}`.split(/\s+/).map(normalizeClientSearch).filter(Boolean);
  const phone = normalizeClientSearch(client.telefono);
  return nameParts.some((part) => part.startsWith(term)) || phone.startsWith(term);
}

function renderClients() {
  const clientView = document.querySelector('#view-clientes');
  const body = clientView?.querySelector('table tbody');
  if (!body) return;
  const active = clients.filter((client) => client.activo).length;
  clientView.querySelector('.client-summary > div:first-child strong').textContent = active;
  clientView.querySelector('.client-summary > div:nth-child(2) strong').textContent = new Set(clients.filter((client) => client.familia_id).map((client) => client.familia_id)).size;
  clientView.querySelector('.client-summary > div:nth-child(3) strong').textContent = clients.filter((client) => String(client.telefono || '').trim()).length;
  const term = normalizeClientSearch(clientView.querySelector('.table-toolbar .search-field input')?.value);
  const searchClear = clientView.querySelector('[data-clear-client-search]');
  if (searchClear) searchClear.hidden = !term;
  const filtered = clients.filter((client) => {
    if (clientDateFilter && clientCreatedDay(client.created_at) !== clientDateFilter) return false;
    if (!clientMatchesSearch(client, term)) return false;
    return true;
  });
  const clearBtn = clientView.querySelector('[data-clear-client-date]');
  if (clearBtn) clearBtn.hidden = !clientDateFilter && !term;
  const table = clientView.querySelector('table');
  if (table) table.classList.toggle('is-empty', filtered.length === 0);
  body.innerHTML = filtered.length
    ? filtered.map((client) => `<tr>
        <td><div class="table-person"><span class="avatar peach">${menuEscape((client.nombres[0] || '').toUpperCase())}${menuEscape((client.apellidos[0] || '').toUpperCase())}</span><strong>${menuEscape(client.nombres)} ${menuEscape(client.apellidos)}</strong></div></td>
        <td>${menuEscape(families.find((family) => family.id === client.familia_id)?.nombre || '—')}</td>
        <td>${menuEscape(client.relacion_familiar || '—')}</td>
        <td>${menuEscape(client.telefono || '—')}</td>
        <td>${formatClientDate(client.created_at)}</td>
        <td><span class="status-tag ${client.activo ? 'active-tag' : 'inactive-tag'}">${client.activo ? 'Activo' : 'Inactivo'}</span></td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn-action" data-edit-client="${menuEscape(client.id)}" title="Editar cliente" aria-label="Editar cliente ${menuEscape(client.nombres)} ${menuEscape(client.apellidos)}"><i data-lucide="pencil"></i></button>
            <button type="button" class="btn-action danger" data-delete-client="${menuEscape(client.id)}" title="Eliminar permanentemente" aria-label="Eliminar permanentemente a ${menuEscape(client.nombres)} ${menuEscape(client.apellidos)}"><i data-lucide="trash-2"></i></button>
          </div>
        </td>
      </tr>`).join('')
    : clients.length
      ? '<tr><td colspan="7"><div class="empty-state"><i data-lucide="users"></i><strong>Sin resultados</strong><span>Ajusta la búsqueda o la fecha.</span></div></td></tr>'
      : '<tr><td colspan="7"><div class="empty-state"><i data-lucide="users"></i><strong>No hay clientes registrados</strong><span>Registra el primero para empezar.</span></div></td></tr>';
  refreshIcons();
}

function getClientFormError() {
  const form = document.querySelector('#client-form');
  let error = form.querySelector('#client-form-error');
  if (!error) {
    error = document.createElement('p');
    error.id = 'client-form-error';
    error.className = 'form-error';
    error.setAttribute('role', 'alert');
    form.querySelector('.modal-body').prepend(error);
  }
  return error;
}

function openClientModal(client = null) {
  const form = document.querySelector('#client-form');
  form.reset();
  getClientFormError().textContent = '';
  form.elements.id.value = client?.id || '';
  form.elements.nombres.value = client?.nombres || '';
  form.elements.apellidos.value = client?.apellidos || '';
  form.elements.telefono.value = client?.telefono || '';
  form.elements.familia.innerHTML = '<option value="">Sin familia</option>' + families.map((family) => `<option value="${menuEscape(family.id)}">${menuEscape(family.nombre)}</option>`).join('');
  form.elements.familia.value = client?.familia_id || '';
  form.elements.relacion_familiar.value = client?.relacion_familiar || '';
  form.elements.activo.checked = client?.activo ?? true;
  document.querySelector('#client-modal-title').textContent = client ? 'Editar cliente' : 'Nuevo cliente';
  const deactivate = document.querySelector('[data-deactivate-client]');
  const deletePerm = document.querySelector('[data-delete-client-perm]');
  if (deactivate) deactivate.hidden = !client || !client.activo;
  if (deletePerm) deletePerm.hidden = !client;
  showDialog('client-modal');
}

function closeClientModal() { hideDialog('client-modal'); }

async function deactivateClient(id) {
  if (!window.confirm('¿Cerrar/Desactivar este cliente? Se conservará su historial.')) return;
  const { error } = await supabaseClient.from('clientes').update({ activo: false, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) { showToast('No se pudo desactivar el cliente'); console.error(error); return; }
  closeClientModal();
  await loadClients();
  showToast('Cliente desactivado');
}

async function deleteClientPermanently(id) {
  const client = clients.find((c) => String(c.id) === String(id));
  const name = client ? `${client.nombres} ${client.apellidos}` : 'este cliente';
  if (!window.confirm(`¿Estás seguro de que deseas eliminar permanentemente a "${name}" de la base de datos?\n\nEsta acción no se puede deshacer.`)) return;
  if (!supabaseClient) return;
  const { error } = await supabaseClient.from('clientes').delete().eq('id', id);
  if (error) {
    console.error(error);
    if (error.code === '23503' || error.message?.includes('foreign key constraint')) {
      alert(`No se puede eliminar permanentemente a "${name}" porque tiene pedidos asociados en la base de datos.\n\nPuedes marcarlo como "Inactivo" en su lugar.`);
    } else {
      showToast('No se pudo eliminar el cliente. Revisa las políticas de permisos RLS.');
    }
    return;
  }
  closeClientModal();
  await loadClients();
  showToast('Cliente eliminado permanentemente');
}


document.querySelector('#client-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const errorElement = getClientFormError();
  const submitButton = form.querySelector('[type="submit"]');
  if (submitButton?.disabled) return;
  errorElement.textContent = '';
  if (!supabaseClient) {
    errorElement.textContent = 'No hay conexión con la base de datos. Revisa la configuración e inténtalo de nuevo.';
    return;
  }
  const nombres = form.elements.nombres.value.trim();
  const apellidos = form.elements.apellidos.value.trim();
  const id = form.elements.id.value;
  if (!nombres || !apellidos) {
    errorElement.textContent = 'Escribe el nombre y los apellidos del cliente.';
    (nombres ? form.elements.apellidos : form.elements.nombres).focus();
    return;
  }
  const duplicate = findDuplicateClient(nombres, apellidos, id);
  if (duplicate) {
    errorElement.textContent = `Ya existe un cliente registrado como "${duplicate.nombres} ${duplicate.apellidos}".`;
    return;
  }
  const payload = { nombres, apellidos, telefono: form.elements.telefono.value.trim() || null, familia_id: form.elements.familia.value.trim() || null, relacion_familiar: form.elements.relacion_familiar.value.trim() || null, activo: form.elements.activo.checked, updated_at: new Date().toISOString() };
  const originalButton = submitButton?.innerHTML || '';
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = 'Guardando…';
  }
  try {
    const response = id ? await supabaseClient.from('clientes').update(payload).eq('id', id) : await supabaseClient.from('clientes').insert(payload);
    if (response.error) throw response.error;
    closeClientModal();
    await loadClients();
    showSuccessConfirmation(id ? '¡Cliente actualizado!' : '¡Cliente registrado!', 'Los datos se guardaron correctamente.', { brief: !id });
  } catch (error) {
    console.error(error);
    errorElement.textContent = 'No se pudo guardar el cliente. Revisa la conexión y tus permisos.';
  } finally {
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.innerHTML = originalButton;
      refreshIcons();
    }
  }
});
