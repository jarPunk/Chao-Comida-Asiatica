/* CHAO · Borrador del pedido — si el modal de pedido se cierra sin guardar
   (por accidente, recarga o cierre del navegador), lo llenado se recupera al volver a abrirlo. */
const orderDraftStoragePrefix = 'chao.order-draft:';
// Un borrador por pedido: "nuevo" para el pedido sin crear, o el ID del pedido que se edita.
const orderDraftStorageKey = (id) => `${orderDraftStoragePrefix}${id || 'nuevo'}`;
const orderDraftMaxAgeMs = 12 * 60 * 60 * 1000;
let orderDraftBaseline = '';
let orderDraftTimer = null;

function readOrderDraft(id = '') {
  try {
    const draft = JSON.parse(localStorage.getItem(orderDraftStorageKey(id)) || 'null');
    if (!draft || typeof draft !== 'object') return null;
    if (!draft.savedAt || Date.now() - draft.savedAt > orderDraftMaxAgeMs) {
      localStorage.removeItem(orderDraftStorageKey(id));
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

function clearOrderDraft(id = '') {
  window.clearTimeout(orderDraftTimer);
  orderDraftTimer = null;
  orderDraftBaseline = '';
  try { localStorage.removeItem(orderDraftStorageKey(id)); } catch { /* Sin almacenamiento no hay borrador. */ }
  document.querySelector('.order-draft-banner')?.remove();
}

// Lee el estado actual del formulario de pedido.
function collectOrderDraft() {
  const form = document.querySelector('#order-form');
  if (!form?.querySelector('.selected-order-items')) return null;
  const tipo = form.elements.tipo_pedido;
  return {
    id: String(form.elements.id?.value || ''),
    clienteId: String(form.elements.cliente_id?.value || ''),
    clientText: form.querySelector('[data-client-search]')?.value || '',
    tipo: tipo?.value || 'Para llevar',
    pagado: Boolean(form.elements.pagado?.checked),
    notas: form.querySelector('textarea')?.value || '',
    items: [...form.querySelectorAll('.selected-order-item:not(.is-removing)')].map((item) => ({
      productId: item.dataset.productId || '',
      sizeId: item.dataset.sizeId || '',
      variationId: item.dataset.variationId || '',
      quantity: Number(item.dataset.quantity) || 1,
      price: Number(item.dataset.price) || 0
    }))
  };
}

function orderDraftKey(draft) {
  if (!draft) return '';
  const { savedAt, ...rest } = draft;
  return JSON.stringify(rest);
}

function saveOrderDraft() {
  window.clearTimeout(orderDraftTimer);
  orderDraftTimer = null;
  if (!orderDraftBaseline) return; // El modal de pedido no se ha abierto todavía.
  const draft = collectOrderDraft();
  if (!draft) return;
  try {
    // Si el formulario está igual que al abrirlo, no hay nada que rescatar.
    if (orderDraftKey(draft) === orderDraftBaseline) localStorage.removeItem(orderDraftStorageKey(draft.id));
    else localStorage.setItem(orderDraftStorageKey(draft.id), JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch { /* Almacenamiento lleno o bloqueado: se sigue sin borrador. */ }
}

function scheduleOrderDraftSave() {
  window.clearTimeout(orderDraftTimer);
  // 300 ms: deja terminar la animación de quitar un producto antes de leer la comanda.
  orderDraftTimer = window.setTimeout(saveOrderDraft, 300);
}

// Se llama al terminar de abrir el modal (nuevo pedido: id vacío; edición: id del pedido).
function restoreOrderDraft(orderId = '') {
  window.clearTimeout(orderDraftTimer);
  orderDraftTimer = null;
  document.querySelector('.order-draft-banner')?.remove();
  orderDraftBaseline = orderDraftKey(collectOrderDraft()) || 'empty';
  const draft = readOrderDraft(orderId);
  if (!draft || String(draft.id || '') !== String(orderId || '')) return false;
  if (orderDraftKey(draft) === orderDraftBaseline) return false;
  const form = document.querySelector('#order-form');
  if (!form) return false;

  // Cliente
  const picker = form.querySelector('[data-client-picker]');
  if (picker) {
    const clientExists = !draft.clienteId || clients.some((client) => String(client.id) === draft.clienteId);
    picker.querySelector('[name="cliente_id"]').value = clientExists ? draft.clienteId : '';
    const search = picker.querySelector('[data-client-search]');
    if (search) search.value = clientExists ? draft.clientText : '';
    syncClientClear(picker);
  }
  // Tipo, pago y notas
  if (form.elements.tipo_pedido) form.elements.tipo_pedido.value = draft.tipo || 'Para llevar';
  if (form.elements.pagado) form.elements.pagado.checked = Boolean(draft.pagado);
  const notes = form.querySelector('textarea');
  if (notes) notes.value = draft.notas || '';
  form.querySelector('.order-notes').open = Boolean(draft.notas);

  // Comanda: solo productos que siguen existiendo.
  const container = form.querySelector('.selected-order-items');
  container.innerHTML = '';
  let skipped = 0;
  (draft.items || []).forEach((entry) => {
    const product = products.find((item) => String(item.id) === String(entry.productId));
    if (!product) { skipped += 1; return; }
    const item = document.createElement('div');
    item.className = 'selected-order-item';
    item.dataset.productId = product.id;
    item.dataset.sizeId = entry.sizeId || '';
    item.dataset.variationId = entry.variationId || '';
    item.dataset.quantity = orderQuantity(entry.quantity);
    item.dataset.price = entry.price;
    container.appendChild(item);
    enhanceOrderItem(item);
  });
  updateOrderTotal();
  renderOrderCatalog();
  updateOrderDetailsSummary();
  updateDialogSelectLabels(document.querySelector('#order-modal'));
  refreshIcons();

  const banner = document.createElement('div');
  banner.className = 'order-draft-banner';
  banner.setAttribute('role', 'status');
  banner.innerHTML = `<span><strong>Recuperamos el pedido que no se guardó.</strong>${skipped ? ` ${skipped === 1 ? 'Un producto ya no está' : `${skipped} productos ya no están`} en el menú.` : ''}</span><button type="button" class="secondary-button" data-discard-order-draft="${menuEscape(orderId || '')}">Empezar de nuevo</button>`;
  form.querySelector('.modal-body').prepend(banner);
  return true;
}

function discardOrderDraft(id = '') {
  clearOrderDraft(id);
  if (id) openEditOrderModal(id);
  else openModal();
}

// Limpia borradores viejos (más de 12 horas) que hayan quedado de otros pedidos.
try {
  Object.keys(localStorage).filter((key) => key.startsWith(orderDraftStoragePrefix)).forEach((key) => {
    readOrderDraft(key.slice(orderDraftStoragePrefix.length).replace(/^nuevo$/, ''));
  });
  localStorage.removeItem('chao.order-draft');
} catch { /* Sin almacenamiento no hay nada que limpiar. */ }

function orderModalIsInUse() {
  return Boolean(document.querySelector('#order-modal.open, #quick-client-modal.open'));
}

document.addEventListener('click', (event) => {
  const discard = event.target.closest('[data-discard-order-draft]');
  if (discard) { discardOrderDraft(discard.dataset.discardOrderDraft); return; }
  if (orderModalIsInUse()) scheduleOrderDraftSave();
});
['input', 'change'].forEach((type) => document.addEventListener(type, () => {
  if (orderModalIsInUse()) scheduleOrderDraftSave();
}));
// Guardar de inmediato si la pestaña se oculta o se cierra.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && orderDraftTimer) saveOrderDraft();
});
window.addEventListener('pagehide', () => { if (orderDraftTimer) saveOrderDraft(); });
