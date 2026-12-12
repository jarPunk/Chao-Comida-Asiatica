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

/* ---------- Buscador de cliente del pedido ---------- */
const clientPickerLimit = 40;

function clientDisplayName(client) {
  return `${client?.nombres || ''} ${client?.apellidos || ''}`.replace(/\s+/g, ' ').trim();
}

function clientSearchTokens(value) {
  return normalizeClientSearch(value).split(/\s+/).filter(Boolean);
}

// Nombre del cliente elegido para el pedido ('' si es cliente ocasional).
function selectedClientName(picker) {
  const id = picker?.querySelector('[name="cliente_id"]')?.value;
  if (!id) return '';
  const client = clients.find((item) => String(item.id) === String(id));
  return client ? clientDisplayName(client) : (picker.dataset.selectedName || '');
}

// Cada palabra buscada debe coincidir con el inicio de un nombre o apellido, o con parte del celular.
function clientPickerMatch(client, tokens) {
  if (!tokens.length) return { score: 3 };
  const nameWords = clientSearchTokens(client.nombres);
  const surnameWords = clientSearchTokens(client.apellidos);
  const phone = String(client.telefono || '').replace(/\D/g, '');
  let score = 2;
  for (const [index, token] of tokens.entries()) {
    const digits = token.replace(/\D/g, '');
    const inSurname = surnameWords.some((word) => word.startsWith(token));
    const inName = nameWords.some((word) => word.startsWith(token));
    const inPhone = digits.length >= 2 && digits === token && phone.includes(digits);
    if (!inSurname && !inName && !inPhone) return null;
    if (index === 0) score = inSurname ? 0 : inName ? 1 : 2;
  }
  return { score };
}

// Resalta en <mark> el inicio de cada palabra que coincide con lo buscado.
function highlightClientText(text, tokens, { phone = false } = {}) {
  const source = String(text || '');
  if (!tokens.length || !source) return menuEscape(source);
  if (phone) {
    const digits = tokens.map((token) => token.replace(/\D/g, '')).filter((token) => token.length >= 2 && tokens.includes(token));
    const target = digits.find((token) => source.includes(token));
    if (!target) return menuEscape(source);
    const at = source.indexOf(target);
    return `${menuEscape(source.slice(0, at))}<mark>${menuEscape(target)}</mark>${menuEscape(source.slice(at + target.length))}`;
  }
  return source.split(/(\s+)/).map((word) => {
    const normalized = normalizeClientSearch(word);
    const token = tokens.filter((item) => normalized.startsWith(item)).sort((a, b) => b.length - a.length)[0];
    if (!token) return menuEscape(word);
    // La normalización quita tildes sin cambiar la cantidad de letras base, así que se corta por posición.
    let cut = 0;
    let seen = 0;
    for (const char of word) {
      if (seen >= token.length) break;
      cut += char.length;
      seen += normalizeClientSearch(char).length;
    }
    return `<mark>${menuEscape(word.slice(0, cut))}</mark>${menuEscape(word.slice(cut))}`;
  }).join('');
}

function renderClientResults(picker) {
  const results = picker?.querySelector('.client-results');
  if (!results) return;
  const search = picker.querySelector('[data-client-search]');
  const selectedId = picker.querySelector('[name="cliente_id"]').value;
  const selectedName = selectedClientName(picker);
  // Si el texto es el del cliente ya elegido, se muestra toda la lista con ese cliente marcado.
  const showingSelection = selectedId && normalizeClientSearch(search.value) === normalizeClientSearch(selectedName);
  const tokens = showingSelection ? [] : clientSearchTokens(search.value);
  const matches = clients
    .filter((client) => client.activo || String(client.id) === String(selectedId))
    .map((client) => ({ client, match: clientPickerMatch(client, tokens) }))
    .filter((entry) => entry.match)
    // El cliente ya elegido va primero para que siempre se vea marcado.
    .sort((a, b) => (String(b.client.id) === String(selectedId)) - (String(a.client.id) === String(selectedId))
      || a.match.score - b.match.score
      || normalizeClientSearch(a.client.apellidos).localeCompare(normalizeClientSearch(b.client.apellidos))
      || normalizeClientSearch(a.client.nombres).localeCompare(normalizeClientSearch(b.client.nombres)));
  const visible = matches.slice(0, clientPickerLimit);
  const option = (id, inner, isSelected) => `<button type="button" role="option" class="client-option${isSelected ? ' is-selected' : ''}" data-client-id="${menuEscape(id)}" aria-selected="${isSelected}">${inner}${isSelected ? '<span class="client-option-check" aria-hidden="true">✓</span>' : ''}</button>`;
  let html = tokens.length ? '' : option('', '<strong>Cliente ocasional</strong><small>Sin registrar cliente</small>', !selectedId);
  html += visible.map(({ client }) => option(
    client.id,
    `<strong>${highlightClientText(client.nombres, tokens)} ${highlightClientText(client.apellidos, tokens)}</strong><small>${client.telefono ? highlightClientText(client.telefono, tokens, { phone: true }) : 'Sin celular registrado'}</small>`,
    String(client.id) === String(selectedId)
  )).join('');
  if (matches.length > visible.length) html += `<p class="client-results-note">${matches.length - visible.length} clientes más: escribe más letras para encontrarlo.</p>`;
  if (tokens.length && !matches.length) {
    html = `<p class="client-results-empty">No hay clientes que coincidan con “${menuEscape(search.value.trim())}”.</p><button type="button" class="client-option client-option-new" data-quick-client data-quick-client-prefill="${menuEscape(search.value.trim())}"><strong>＋ Registrar a “${menuEscape(search.value.trim())}”</strong><small>Se guarda y queda elegido en este pedido</small></button>`;
  }
  results.innerHTML = html;
  results.dataset.activeIndex = '-1';
}

function renderClientPicker() {
  const picker = document.querySelector('[data-client-picker]');
  if (!picker) return;
  syncClientClear(picker);
}

// Mantiene a la vista quién es el cliente del pedido.
function syncClientClear(picker) {
  if (!picker) return;
  const search = picker.querySelector('[data-client-search]');
  const clear = picker.querySelector('[data-client-clear]');
  const id = picker.querySelector('[name="cliente_id"]')?.value || '';
  const client = clients.find((item) => String(item.id) === String(id));
  if (!id) delete picker.dataset.selectedName;
  else if (!client && search?.value) picker.dataset.selectedName = search.value;
  if (search && clear) clear.hidden = !search.value;
  picker.classList.toggle('has-client', Boolean(id));
  const selection = picker.parentElement?.querySelector('[data-client-selection]');
  if (selection) {
    selection.hidden = !id;
    if (id) {
      selection.querySelector('strong').textContent = client ? clientDisplayName(client) : (picker.dataset.selectedName || 'Cliente registrado');
      selection.querySelector('small').textContent = client?.telefono ? `Cel. ${client.telefono}` : '';
    }
  }
  renderClientResults(picker);
}

function chooseOrderClient(picker, clientId) {
  const search = picker.querySelector('[data-client-search]');
  const client = clients.find((item) => String(item.id) === String(clientId));
  picker.querySelector('[name="cliente_id"]').value = clientId || '';
  search.value = clientId ? (client ? clientDisplayName(client) : search.value) : '';
  picker.querySelector('.client-results').classList.remove('open');
  syncClientClear(picker);
  updateOrderDetailsSummary();
}

function setupClientSearch() {
  const form = document.querySelector('#order-form');
  if (!form || form.querySelector('[data-client-picker]')) return;
  const clientLabel = form.querySelector('[data-client-label]') || form.querySelector('.order-details label');
  if (!clientLabel) return;
  const picker = document.createElement('div');
  picker.dataset.clientPicker = 'true';
  picker.className = 'client-picker';
  picker.innerHTML = '<input id="order-client-search" name="client_search" type="search" data-client-search placeholder="Nombre, apellido o celular" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="order-client-results" aria-autocomplete="list" enterkeyhint="search" /><button type="button" class="client-clear" data-client-clear aria-label="Quitar cliente" hidden>×</button><input type="hidden" name="cliente_id" value="" /><div class="client-results" id="order-client-results" role="listbox" aria-label="Clientes"></div>';
  const clientField = document.createElement('div');
  clientField.className = 'order-client-field';
  const label = document.createElement('label');
  label.htmlFor = 'order-client-search';
  label.textContent = 'Buscar cliente por nombre, apellido o celular';
  const selection = document.createElement('div');
  selection.className = 'client-selection';
  selection.dataset.clientSelection = 'true';
  selection.hidden = true;
  selection.setAttribute('role', 'status');
  selection.innerHTML = '<span class="client-selection-check" aria-hidden="true">✓</span><span class="client-selection-text"><span>Pedido para</span><strong></strong><small></small></span><button type="button" class="client-selection-change" data-client-clear-selection>Cambiar</button>';
  clientField.append(label, picker, selection);
  clientLabel.replaceWith(clientField);
  const search = picker.querySelector('[data-client-search]');
  const results = picker.querySelector('.client-results');
  const setOpen = (open) => {
    results.classList.toggle('open', open);
    search.setAttribute('aria-expanded', String(open));
  };
  const options = () => [...results.querySelectorAll('[data-client-id], [data-quick-client]')];
  const setActive = (index) => {
    const list = options();
    list.forEach((item, i) => item.classList.toggle('is-active', i === index));
    results.dataset.activeIndex = String(index);
    list[index]?.scrollIntoView({ block: 'nearest' });
  };
  const resetSelection = () => {
    chooseOrderClient(picker, '');
    setOpen(true);
    search.focus();
  };

  // Con un cliente ya elegido, la lista no se abre sola (taparía "Pedido para…"); se abre al escribir o con "Cambiar".
  search.addEventListener('focus', () => {
    renderClientResults(picker);
    setOpen(!picker.querySelector('[name="cliente_id"]').value);
  });
  search.addEventListener('click', () => setOpen(true));
  search.addEventListener('input', () => {
    // Si se cambia el texto, el cliente elegido antes deja de estar asignado al pedido.
    const hidden = picker.querySelector('[name="cliente_id"]');
    if (hidden.value && normalizeClientSearch(search.value) !== normalizeClientSearch(selectedClientName(picker))) {
      hidden.value = '';
      updateOrderDetailsSummary();
    }
    syncClientClear(picker);
    setOpen(true);
    if (clientSearchTokens(search.value).length) setActive(0);
  });
  search.addEventListener('keydown', (event) => {
    const list = options();
    const current = Number(results.dataset.activeIndex || -1);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (!list.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + list.length) % list.length);
    } else if (event.key === 'Enter') {
      // Enter elige el cliente resaltado; nunca envía el pedido desde el buscador.
      event.preventDefault();
      const target = list[current >= 0 ? current : 0];
      if (results.classList.contains('open') && target) target.click();
    }
  });
  picker.querySelector('[data-client-clear]').addEventListener('click', resetSelection);
  selection.querySelector('[data-client-clear-selection]').addEventListener('click', resetSelection);
  results.addEventListener('mousedown', (event) => event.preventDefault()); // Mantiene el foco en el buscador.
  results.addEventListener('click', (event) => {
    const optionButton = event.target.closest('[data-client-id]');
    if (!optionButton) return;
    chooseOrderClient(picker, optionButton.dataset.clientId);
    setOpen(false);
  });
  document.addEventListener('click', (event) => {
    if (!picker.contains(event.target) && !selection.contains(event.target)) setOpen(false);
  });
  if (!picker.querySelector('[data-quick-client]:not(.client-option)')) picker.insertAdjacentHTML('beforeend', '<button type="button" class="secondary-button quick-client-button" data-quick-client>＋ Nuevo cliente</button>');
  syncClientClear(picker);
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
