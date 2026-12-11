/* CHAO · Pedidos — comandas, tablero, constructor de pedido y cobros (antes en app.js) */
function mapOrder(row) {
  const customer = row.clientes ? `${row.clientes.nombres} ${row.clientes.apellidos}` : 'Cliente ocasional';
  const items = (row.detalle_pedido || []).map((detail) => {
    const product = detail.productos?.nombre || 'Producto';
    const productData = productForDetail(detail);
    const size = findOrderSize(productData, detail);
    const sizeLabel = size?.nombre ? ` · ${size.nombre}` : '';
    const variation = detail.variaciones?.nombre && detail.variaciones.nombre !== 'Normal' ? ` ${detail.variaciones.nombre}` : '';
    return `${detail.cantidad} ${product}${sizeLabel}${variation}`;
  }).join(' · ') || 'Sin productos registrados';
  const status = { PENDIENTE: 'pendiente', EN_PREPARACION: 'preparacion', LISTO: 'listo', ENTREGADO: 'entregado' }[row.estado] || 'pendiente';
  return {
    id: String(row.numero_ticket || row.id).padStart(6, '0'),
    databaseId: row.id,
    customer,
    type: row.tipo_pedido === 'MESA' ? `Mesa ${row.mesas?.numero || ''}`.trim() : 'Para llevar',
    items,
    details: row.detalle_pedido || [],
    notes: row.notas || '',
    total: `Bs ${Number(row.total || 0).toFixed(2)}`,
    status,
    label: statusLabels[status],
    payment: row.estado_pago
  };
}

// Busca el producto de una línea de pedido por ID (y por nombre solo como respaldo).
function productForDetail(detail) {
  const id = detail.producto_id ?? detail.productos?.id;
  if (id != null) {
    const byId = products.find((item) => String(item.id) === String(id));
    if (byId) return byId;
  }
  const name = detail.productos?.nombre;
  return name ? products.find((item) => item.nombre === name) : undefined;
}

function isDrinkDetail(detail) {
  return (productForDetail(detail)?.tipo || detail.productos?.tipo) === 'BEBIDA';
}

function findOrderSize(product, detail) {
  const sizes = product?.producto_tamanos || [];
  return sizes.find((item) => String(item.id) === String(detail.tamano_id))
    || sizes.find((item) => Number(item.precio) === Number(detail.precio_unitario));
}

let loadOrdersRequestId = 0;

async function loadOrders() {
  if (!supabaseClient || !isAuthenticated) return;
  selectedOrdersDate = selectedOrdersDate || getBoliviaDateValue();
  const requestId = ++loadOrdersRequestId;
  const { start, end } = getBoliviaDayRange();
  const orderQuery = (includeSize) => supabaseClient
    .from('pedidos')
    .select(`id, numero_ticket, tipo_pedido, estado, estado_pago, total, notas, created_at, clientes(nombres, apellidos), mesas(numero), detalle_pedido(cantidad, ${includeSize ? 'tamano_id, ' : ''}precio_unitario, producto_id, productos(id, nombre, tipo), variaciones(nombre))`)
    .gte('created_at', start)
    .lt('created_at', end)
    .order('created_at', { ascending: false });
  let { data, error } = await orderQuery(true);
  if (error) ({ data, error } = await orderQuery(false));
  // Si mientras tanto se pidió otra fecha, esta respuesta ya no sirve.
  if (requestId !== loadOrdersRequestId) return;
  if (error) { showToast('No se pudieron cargar los pedidos'); console.error(error); return; }
  orders = (data || []).map(mapOrder);
  renderHomeOrders();
  renderBoard();
  updateMetric();
}

function scheduleOrdersReload() {
  window.clearTimeout(ordersReloadTimer);
  ordersReloadTimer = window.setTimeout(() => loadOrders(), 250);
}

function stopOrdersRealtime() {
  if (ordersRealtimeChannel && supabaseClient) supabaseClient.removeChannel(ordersRealtimeChannel);
  ordersRealtimeChannel = null;
  window.clearTimeout(ordersReloadTimer);
  ordersReloadTimer = null;
}

function startOrdersRealtime() {
  if (!supabaseClient || !isAuthenticated) return;
  stopOrdersRealtime();
  ordersRealtimeChannel = supabaseClient
    .channel('orders-realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos' }, scheduleOrdersReload)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'detalle_pedido' }, scheduleOrdersReload)
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR') console.error('No se pudo conectar la actualización en tiempo real de pedidos.');
    });
}


function showOrderError(message) {
  const errorElement = document.querySelector('.order-form-error');
  if (errorElement) errorElement.textContent = message;
}

function addOrderBuilder(form) {
  if (form.querySelector('[data-order-items]')) return;
  const field = document.createElement('div');
  field.dataset.orderItems = 'true';
  field.className = 'order-items-builder';
  field.innerHTML = '<div class="order-item-row"><label>Producto<select class="order-product"><option value="">Selecciona un producto</option></select></label><label data-size-control hidden>Tamaño<select class="order-size" disabled><option>Selecciona</option></select></label><label data-preparation-control hidden>Preparación<select class="order-preparation"><option value="">Opcional</option></select></label><label>Cantidad<input class="order-quantity" type="number" min="1" value="1" /></label><button type="button" class="secondary-button add-order-item" aria-label="Añadir producto"><i data-lucide="plus"></i></button></div><div class="selected-order-items"></div><div class="order-total-box"><span>Total</span><strong>Bs 0.00</strong></div><p class="form-error order-form-error" role="alert"></p>';
  form.querySelector('.modal-body').insertBefore(field, form.querySelector('.order-notes'));
  const totalBox = field.querySelector('.order-total-box');
  const stickyBar = document.querySelector('#order-modal .order-sticky-bar');
  const paidToggle = document.querySelector('#order-modal .payment-check');
  if (totalBox && stickyBar && paidToggle) stickyBar.insertBefore(totalBox, paidToggle);
  setupOrderCatalog(field);
  renderOrderProductOptions();
  refreshIcons();
}

function renderOrderProductOptions() {
  const select = document.querySelector('.order-product');
  if (!select) return;
  renderOrderCatalog();
  const activeProducts = products.filter((product) => product.activo);
  const orderedProducts = sortProductsBySavedOrder(activeProducts);
  select.innerHTML = '<option value="">Selecciona un producto</option><optgroup label="Platos">' + orderedProducts.filter((product) => product.tipo === 'PLATO' || product.tipo === 'EXTRA').map((product) => `<option value="${menuEscape(product.id)}">${menuEscape(product.nombre)}</option>`).join('') + '</optgroup><optgroup label="Bebidas / refrescos">' + orderedProducts.filter((product) => product.tipo === 'BEBIDA').map((product) => `<option value="${menuEscape(product.id)}">${menuEscape(product.nombre)}</option>`).join('') + '</optgroup>';
}

function quantityOnlyProduct(product) {
  return product?.tipo === 'BEBIDA' || product?.tipo === 'EXTRA' || (product && isChickenExtra(product));
}

function databaseVariationId(value) {
  if (!value || value === 'null') return null;
  if (/^\d+$/.test(String(value))) return String(value);
  const found = variations.find(v => normalizeMenuText(v.nombre) === normalizeMenuText(value) && /^\d+$/.test(String(v.id)));
  if (found) return String(found.id);
  if (normalizeMenuText(value) === 'normal') return null;
  throw new Error('La preparación seleccionada no está disponible en la base de datos. Vuelve a seleccionar el producto.');
}

function preparationOptions(product) {
  if (quantityOnlyProduct(product) || isGyozaProduct(product)) return [];
  const names = isPlainFlavorProduct(product) ? ['Normal'] : defaultPreparations;
  return names.map(nombre => {
    const saved = variations.find(v => normalizeMenuText(v.nombre) === normalizeMenuText(nombre) && /^\d+$/.test(String(v.id)));
    return saved || (nombre === 'Normal' ? { id: '', nombre } : null);
  }).filter(Boolean);
}

function addSelectedOrderItem() {
  const productSelect = document.querySelector('.order-product');
  const product = products.find((item) => String(item.id) === productSelect.value);
  if (!product) { showOrderError('Selecciona un producto antes de añadirlo.'); return; }
  const sizeSelect = document.querySelector('.order-size');
  const size = quantityOnlyProduct(product) ? null : product.producto_tamanos?.find((item) => String(item.id) === sizeSelect.value);
  const preparationSelect = document.querySelector('.order-preparation');
  const preparation = isPlainFlavorProduct(product)
    ? preparationOptions(product)[0]
    : variations.find((item) => String(item.id) === preparationSelect.value || item.nombre === preparationSelect.options[preparationSelect.selectedIndex]?.textContent) || { id: null, nombre: preparationSelect.options[preparationSelect.selectedIndex]?.textContent || '' };
  const quantity = Number(document.querySelector('.order-quantity').value) || 1;
  const existingItem = [...document.querySelectorAll('.selected-order-item')].find((item) => (
    String(item.dataset.productId) === String(product.id)
    && String(item.dataset.sizeId || '') === String(size?.id || '')
    && String(item.dataset.variationId || '') === String(quantityOnlyProduct(product) ? '' : preparation?.id || '')
  ));
  if (existingItem) {
    const quantityInput = existingItem.querySelector('.selected-order-quantity');
    quantityInput.value = orderQuantity(Number(quantityInput.value) + quantity);
    updateEditableOrderItem(existingItem);
    existingItem.classList.add('quantity-updated');
    window.setTimeout(() => existingItem.classList.remove('quantity-updated'), 320);
    renderOrderCatalog();
    showToast('Cantidad actualizada');
    return;
  }
  const item = document.createElement('div');
  item.className = 'selected-order-item';
  item.dataset.productId = product.id;
  item.dataset.sizeId = size?.id || '';
  item.dataset.variationId = quantityOnlyProduct(product) ? '' : preparation?.id || '';
  item.dataset.quantity = quantity;
  item.dataset.price = size?.precio || product.precio || 0;
  item.innerHTML = `<span>${quantity} × ${menuEscape(product.nombre)}${size && !quantityOnlyProduct(product) ? ` · ${menuEscape(size.nombre)}` : ''}${preparation && !quantityOnlyProduct(product) ? ` · ${menuEscape(preparation.nombre)}` : ''}</span><button type="button" class="remove-order-item" aria-label="Quitar producto"><i data-lucide="x"></i></button>`;
  document.querySelector('.selected-order-items').appendChild(item);
  enhanceOrderItem(item);
  item.classList.add('just-added');
  window.setTimeout(() => item.classList.remove('just-added'), 650);
  document.querySelector('.order-quantity').value = '1';
  productSelect.value = '';
  sizeSelect.innerHTML = '<option>Tamaño</option>';
  sizeSelect.disabled = true;
  document.querySelector('[data-size-control]').hidden = true;
  document.querySelector('[data-preparation-control]').hidden = true;
  preparationSelect.innerHTML = preparationOptions(product).map((variation, index) => `<option value="${variation.id}" ${index === 0 ? 'selected' : ''}>${variation.nombre}</option>`).join('');
  refreshIcons();
  updateOrderTotal();
  renderOrderCatalog();
  const selectedCard = document.querySelector(`[data-order-card="${CSS.escape(String(product.id))}"]`);
  if (selectedCard) {
    selectedCard.classList.add('is-adding');
    window.setTimeout(() => selectedCard.classList.remove('is-adding'), 500);
  }
}

function updateOrderTotal() {
  const totalElement = document.querySelector('.order-total-box strong');
  if (!totalElement) return;
  const total = [...document.querySelectorAll('.selected-order-item')].reduce((sum, item) => sum + Number(item.dataset.quantity) * Number(item.dataset.price), 0);
  const nextTotal = `Bs ${total.toFixed(2)}`;
  if (totalElement.textContent !== nextTotal) {
    totalElement.textContent = nextTotal;
    totalElement.classList.remove('total-updated');
    void totalElement.offsetWidth;
    totalElement.classList.add('total-updated');
  }
  totalElement.closest('.order-total-box')?.setAttribute('aria-label', `Total del pedido: ${nextTotal}`);
}

function updateEditableOrderItem(item) {
  const product = products.find((entry) => String(entry.id) === String(item.dataset.productId));
  if (!product) return;
  const quantity = item.querySelector('.selected-order-quantity');
  const preparation = item.querySelector('.selected-order-preparation:checked');
  item.dataset.quantity = orderQuantity(quantity?.value);
  const minus = item.querySelector('[data-quantity-step="-1"]');
  if (minus) minus.disabled = Number(item.dataset.quantity) <= 1;
  if (preparation) item.dataset.variationId = preparation.value || '';
  const size = product.producto_tamanos?.find((entry) => String(entry.id) === String(item.dataset.sizeId));
  const variation = preparation?.dataset.preparationName || '';
  const nameEl = item.querySelector('.line-name') || item.querySelector('.selected-order-label');
  if (nameEl) nameEl.textContent = `${item.dataset.quantity} × ${product.nombre}${size ? ` · ${size.nombre}` : ''}${variation && variation !== 'Normal' ? ` · ${variation}` : ''}`;
  const totalEl = item.querySelector('.line-total');
  if (totalEl) totalEl.textContent = `Bs ${(Number(item.dataset.quantity) * Number(item.dataset.price || 0)).toFixed(2)}`;
  updateOrderTotal();
  renderOrderCatalog();
}

async function togglePayment(id) {
  const order = orders.find((item) => item.id === id);
  if (!order || !supabaseClient || busyOrders.has(`pay:${id}`)) return;
  busyOrders.add(`pay:${id}`);
  try {
  const paid = order.payment !== 'PAGADO';
  const { error } = await supabaseClient.from('pedidos').update({ estado_pago: paid ? 'PAGADO' : 'PENDIENTE', pagado_at: paid ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq('id', order.databaseId);
  if (error) { showToast('No se pudo actualizar el pago'); console.error(error); return; }
  order.payment = paid ? 'PAGADO' : 'PENDIENTE';
  renderHomeOrders();
  renderBoard(document.querySelector('.segmented-control button.active')?.dataset.filter || 'todos');
  showToast(paid ? `Pedido #${id} marcado como pagado` : `Pedido #${id} marcado como pendiente`);
  } finally {
    busyOrders.delete(`pay:${id}`);
  }
}


function orderItemsMarkup(order) {
  if (!order.details?.length) return `<span class="order-item-box"><span class="qty">•</span><span class="order-item-text"><strong>${menuEscape(order.items)}</strong></span></span>`;
  const itemMarkup = (detail) => {
    const productName = detail.productos?.nombre || 'Producto';
    const product = productForDetail(detail);
    const size = findOrderSize(product, detail);
    const sizeName = size?.nombre && !isDefaultSizeName(size.nombre) ? size.nombre : '';
    const variation = detail.variaciones?.nombre && detail.variaciones.nombre !== 'Normal' ? detail.variaciones.nombre : '';
    const kind = product?.tipo === 'BEBIDA' ? ' is-drink' : ' is-dish';
    const sizeBadge = sizeName ? `<small class="opt opt-size" title="Tamaño: ${menuEscape(sizeName)}">${menuEscape(sizeName)}</small>` : '';
    const prepSlug = variation.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-');
    const prepBadge = variation ? `<small class="opt opt-prep opt-${prepSlug}" title="Sabor: ${menuEscape(variation)}">${menuEscape(variation)}</small>` : '';
    return `<span class="order-item-box${kind}"><span class="qty">${menuEscape(detail.cantidad)}×</span><span class="order-item-text"><strong>${menuEscape(productName)}</strong>${sizeBadge}${prepBadge}</span></span>`;
  };
  const dishes = order.details.filter((detail) => !isDrinkDetail(detail));
  const drinks = order.details.filter(isDrinkDetail);
  const sections = [];
  if (dishes.length) {
    sections.push(`<div class="order-items-divider is-dish" role="separator"><span>Platos</span></div><div class="order-dishes">${dishes.map(itemMarkup).join('')}</div>`);
  }
  if (drinks.length) {
    sections.push(`<div class="order-items-divider is-drink" role="separator"><span>Refrescos</span></div><div class="order-drinks">${drinks.map(itemMarkup).join('')}</div>`);
  }
  return sections.join('');
}

function orderMarkup(order, compact = false) {
  const isDineIn = isDineInType(order.type);
  const serviceClass = serviceClassForType(order.type);
  const serviceIcon = iconForType(order.type);
  const serviceText = order.type;

  if (compact) {
    return `<article class="order-row ${serviceClass}" data-order-id="${order.id}" data-service="${isDineIn ? 'mesa' : 'llevar'}">
      <span class="order-number">#${order.id.slice(-3)}</span>
      <div class="order-customer"><strong>${menuEscape(order.customer)}</strong><div class="order-items">${orderItemsMarkup(order)}</div></div>
      <span class="order-type service-badge ${serviceClass}"><i data-lucide="${serviceIcon}"></i><span>${menuEscape(serviceText)}</span></span>
      <strong class="order-total">${order.total}</strong>
      <button type="button" class="order-status status-${order.status}" data-advance="${order.id}" aria-label="${menuEscape(order.label)}. Avanzar pedido #${menuEscape(order.id)}">${order.label}</button>
      <button type="button" class="payment-status ${order.payment === 'PAGADO' ? 'paid' : 'unpaid'}" data-payment="${order.id}" aria-pressed="${order.payment === 'PAGADO'}">${order.payment === 'PAGADO' ? 'Pagado' : 'Sin pagar'}</button>
      <div class="row-actions">
        <button type="button" class="btn-action" data-edit-order="${order.databaseId}" title="Editar pedido" aria-label="Editar pedido #${menuEscape(order.id)}"><i data-lucide="pencil"></i></button>
        <button type="button" class="btn-action danger" data-delete-order-id="${order.databaseId}" title="Eliminar pedido" aria-label="Eliminar pedido #${menuEscape(order.id)}"><i data-lucide="trash-2"></i></button>
      </div>
    </article>`;
  }
  if (order.status === 'listo') {
    return `<article class="board-card listo-mini status-${order.status} ${serviceClass}" data-order-id="${order.id}" data-service="${isDineIn ? 'mesa' : 'llevar'}">
    <button type="button" class="mini-main" data-read-order="${order.id}" aria-label="Ver pedido ${order.id} completo">
      <span class="mini-number">#${order.id}</span>
      <span class="service-pill-mini ${serviceClass}"><i data-lucide="${serviceIcon}"></i><span>${menuEscape(serviceText)}</span></span>
      <strong class="mini-customer">${menuEscape(order.customer)}</strong>
      <span class="mini-total">${order.total}</span>
    </button>
    <button type="button" class="payment-status mini ${order.payment === 'PAGADO' ? 'paid' : 'unpaid'}" data-payment="${order.id}" aria-pressed="${order.payment === 'PAGADO'}">${order.payment === 'PAGADO' ? 'Pagado' : 'Sin pagar'}</button>
    <button type="button" class="check-button mini" data-advance="${order.id}"><i data-lucide="check"></i>Entregado</button>
    <button type="button" class="btn-action mini" data-edit-order="${order.databaseId}" title="Editar pedido" aria-label="Editar pedido #${menuEscape(order.id)}"><i data-lucide="pencil"></i></button>
    <button type="button" class="btn-action danger mini" data-delete-order-id="${order.databaseId}" title="Eliminar pedido" aria-label="Eliminar pedido #${menuEscape(order.id)}"><i data-lucide="trash-2"></i></button>
  </article>`;
  }
  return `<article class="board-card status-${order.status} ${serviceClass}" data-order-id="${order.id}" data-service="${isDineIn ? 'mesa' : 'llevar'}">
    <div class="board-card-top">
      <div class="ticket-service-group">
        <span class="board-card-ticket">#${order.id}</span>
        <span class="service-pill ${serviceClass}"><i data-lucide="${serviceIcon}"></i><span>${menuEscape(serviceText)}</span></span>
      </div>
      <div class="card-actions">
        <button type="button" class="btn-action" data-edit-order="${order.databaseId}" title="Editar pedido" aria-label="Editar pedido #${menuEscape(order.id)}"><i data-lucide="pencil"></i></button>
        <button type="button" class="btn-action danger" data-delete-order-id="${order.databaseId}" title="Eliminar pedido" aria-label="Eliminar pedido #${menuEscape(order.id)}"><i data-lucide="trash-2"></i></button>
      </div>
    </div>
    <h4>${menuEscape(order.customer)}</h4><div class="order-items">${orderItemsMarkup(order)}</div><button type="button" class="order-open-button" data-read-order="${order.id}" aria-label="Ver pedido ${order.id} completo">Ver pedido completo</button>
    <div class="board-card-bottom">
      <strong>${order.total}</strong>
      <button type="button" class="payment-status ${order.payment === 'PAGADO' ? 'paid' : 'unpaid'}" data-payment="${order.id}" aria-pressed="${order.payment === 'PAGADO'}">${order.payment === 'PAGADO' ? 'Pagado' : 'Sin pagar'}</button>
      <button type="button" class="check-button" data-advance="${order.id}" aria-label="${order.status === 'pendiente' ? 'Pasar a preparación' : order.status === 'preparacion' ? 'Marcar como listo' : 'Marcar como entregado'} el pedido #${menuEscape(order.id)}"><i data-lucide="${order.status === 'pendiente' ? 'flame' : 'check'}"></i>${order.status === 'pendiente' ? 'Pasar a preparación' : order.status === 'preparacion' ? 'Marcar como listo' : 'Entregado'}</button>
    </div>
  </article>`;
}

function renderHomeOrders() {
  const active = orders.filter((order) => order.status !== 'entregado');
  document.querySelector('#orders-list').innerHTML = active.length
    ? active.slice(0, 5).map((order) => orderMarkup(order, true)).join('')
    : '<div class="empty-state"><i data-lucide="receipt-text"></i><strong>Aún no hay pedidos</strong><span>Registra el primero para verlo aquí.</span></div>';
  refreshIcons();
}

function renderBoard(filter = 'todos') {
  const visible = filter === 'todos' ? orders : orders.filter((order) => order.status === filter);
  const columns = filter === 'todos' ? statusOrder : [filter];
  document.querySelector('#orders-board').innerHTML = columns.map((status) => {
    const columnOrders = visible.filter((order) => order.status === status);
    return `<section class="order-column"><h3>${statusLabels[status]} <span>${columnOrders.length}</span></h3>${columnOrders.length ? columnOrders.map((order) => orderMarkup(order)).join('') : '<p class="empty-column">No hay pedidos aquí</p>'}</section>`;
  }).join('');
  const filterLabels = { todos: 'Todos', pendiente: 'Pendientes', preparacion: 'En preparación', listo: 'Listos' };
  document.querySelectorAll('.segmented-control button[data-filter]').forEach((button) => {
    const count = button.dataset.filter === 'todos' ? orders.filter((order) => order.status !== 'entregado').length : orders.filter((order) => order.status === button.dataset.filter).length;
    const isActive = button.dataset.filter === filter;
    button.setAttribute('aria-pressed', String(isActive));
    button.classList.toggle('active', isActive);
    button.innerHTML = `${filterLabels[button.dataset.filter]} <b>${count}</b>`;
  });
  refreshIcons();
}


const busyOrders = new Set();

async function advanceOrder(id) {
  const order = orders.find((item) => item.id === id);
  if (!order || !statusOrder.includes(order.status) || busyOrders.has(`adv:${id}`)) return;
  busyOrders.add(`adv:${id}`);
  try {
  const nextIndex = Math.min(statusOrder.indexOf(order.status) + 1, statusOrder.length - 1);
  if (order.status === 'listo') {
    if (supabaseClient) {
      let { error } = await supabaseClient.from('pedidos').update({ estado: 'ENTREGADO', entregado_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', order.databaseId);
      if (error?.message?.includes('entregado_at')) {
        ({ error } = await supabaseClient.from('pedidos').update({ estado: 'ENTREGADO', updated_at: new Date().toISOString() }).eq('id', order.databaseId));
      }
      if (error) { showToast('No se pudo marcar como entregado'); console.error(error); return; }
    }
    order.status = 'entregado';
    order.label = statusLabels.entregado;
    renderHomeOrders();
    renderBoard(document.querySelector('.segmented-control button.active')?.dataset.filter || 'todos');
    updateMetric();
    showToast(`Pedido #${id} entregado`);
    return;
  }
  const nextStatus = statusOrder[nextIndex];
  const databaseStatus = { pendiente: 'PENDIENTE', preparacion: 'EN_PREPARACION', listo: 'LISTO' }[nextStatus];
  if (supabaseClient) {
    const { error } = await supabaseClient.from('pedidos').update({ estado: databaseStatus, updated_at: new Date().toISOString() }).eq('id', order.databaseId);
    if (error) { showToast('No se pudo actualizar el pedido'); return; }
  }
  order.status = nextStatus;
  order.label = statusLabels[nextStatus];
  renderHomeOrders();
  renderBoard(document.querySelector('.segmented-control button.active')?.dataset.filter || 'todos');
  updateMetric();
  showToast(`Pedido #${id} ahora está ${order.label.toLowerCase()}`);
  } finally {
    busyOrders.delete(`adv:${id}`);
  }
}


function openModal() {
  const form = document.querySelector('#order-form');
  setupClientSearch();
  addOrderBuilder(form);
  form.reset();
  showOrderError('');
  delete form.dataset.originalPayment;
  const takeout = document.querySelector('#order-modal input[name="tipo_pedido"][value="Para llevar"]');
  if (takeout) takeout.checked = true;
  const paidToggle = document.querySelector('#order-modal .payment-check input[name="pagado"]');
  if (paidToggle) paidToggle.checked = false;
  form.elements.id.value = '';
  const clientPicker = form.querySelector('[data-client-picker]');
  if (clientPicker) {
    clientPicker.querySelector('[name="cliente_id"]').value = '';
    const search = clientPicker.querySelector('[data-client-search]');
    if (search) search.value = '';
    syncClientClear(clientPicker);
  }
  form.querySelector('.selected-order-items').innerHTML = '';
  renderOrderCatalog();
  updateOrderTotal();
  const titleEl = document.querySelector('#order-modal-title');
  const submitBtn = document.querySelector('#save-order-submit');
  const deleteBtn = form.querySelector('[data-delete-order]');
  if (titleEl) titleEl.textContent = 'Registrar pedido';
  if (submitBtn) submitBtn.innerHTML = '<i data-lucide="check"></i>Crear pedido';
  if (deleteBtn) deleteBtn.hidden = true;
  refreshIcons();
  updateOrderDetailsSummary();
  form.querySelector('.order-details').open = !form.elements.id.value;
  form.querySelector('.order-notes').open = false;
  if (typeof restoreOrderDraft === 'function') restoreOrderDraft('');
  showDialog('order-modal');
}

function closeModal() { hideDialog('order-modal'); }

async function openEditOrderModal(databaseId) {
  const form = document.querySelector('#order-form');
  setupClientSearch();
  addOrderBuilder(form);
  showOrderError('');

  const localOrder = orders.find((o) => String(o.databaseId) === String(databaseId));
  let orderRaw = null;
  if (supabaseClient) {
    const { data, error } = await supabaseClient
      .from('pedidos')
      .select('id, numero_ticket, cliente_id, tipo_pedido, estado, estado_pago, notas, total, clientes(id, nombres, apellidos)')
      .eq('id', databaseId)
      .single();
    if (!error && data) {
      let detailsResponse = await supabaseClient
        .from('detalle_pedido')
        .select('id, producto_id, tamano_id, variacion_id, cantidad, precio_unitario')
        .eq('pedido_id', databaseId);
      if (detailsResponse.error?.message?.includes('tamano_id')) {
        detailsResponse = await supabaseClient
          .from('detalle_pedido')
          .select('id, producto_id, variacion_id, cantidad, precio_unitario')
          .eq('pedido_id', databaseId);
      }
      const { data: details, error: detailsError } = detailsResponse;
      if (!detailsError) {
        data.detalle_pedido = details || [];
        orderRaw = data;
      } else {
        console.error('No se pudieron cargar los productos del pedido:', detailsError);
        showOrderError(`No se pudieron cargar los productos: ${detailsError.message || 'revisa los permisos de detalle_pedido en Supabase'}`);
      }
    } else if (error) {
      console.error('No se pudo cargar el pedido:', error);
      showOrderError('No se pudo cargar este pedido para modificarlo.');
    }
  }

  form.reset();
  form.elements.id.value = databaseId;
  form.dataset.originalPayment = orderRaw?.estado_pago || localOrder?.payment || '';

  const titleEl = document.querySelector('#order-modal-title');
  const submitBtn = document.querySelector('#save-order-submit');
  const deleteBtn = form.querySelector('[data-delete-order]');

  const ticketNumber = orderRaw?.numero_ticket || localOrder?.id || databaseId;
  if (titleEl) titleEl.textContent = `Editar pedido #${String(ticketNumber).padStart(6, '0')}`;
  if (submitBtn) submitBtn.innerHTML = '<i data-lucide="check"></i>Guardar cambios';
  if (deleteBtn) deleteBtn.hidden = false;

  const targetClientId = orderRaw?.cliente_id;
  const foundClient = clients.find((c) => String(c.id) === String(targetClientId));
  const clientObj = Array.isArray(orderRaw?.clientes) ? orderRaw.clientes[0] : orderRaw?.clientes;
  
  let clientDisplayName = '';
  if (foundClient) {
    clientDisplayName = `${foundClient.nombres} ${foundClient.apellidos}`;
  } else if (clientObj && clientObj.nombres) {
    clientDisplayName = `${clientObj.nombres} ${clientObj.apellidos}`;
  } else if (localOrder?.customer && localOrder.customer !== 'Cliente ocasional') {
    clientDisplayName = localOrder.customer;
  }

  const clientPicker = form.querySelector('[data-client-picker]');
  if (clientPicker) {
    clientPicker.querySelector('[name="cliente_id"]').value = targetClientId || foundClient?.id || '';
    const clientSearch = clientPicker.querySelector('[data-client-search]');
    if (clientSearch) {
      clientSearch.value = clientDisplayName;
    }
    syncClientClear(clientPicker);
  }

  const currentOrder = orderRaw || localOrder;
  if (currentOrder) {
    form.elements.pagado.checked = (orderRaw ? orderRaw.estado_pago : localOrder.payment) === 'PAGADO';
    const typeSelect = form.elements.tipo_pedido;
    if (typeSelect) {
      const isMesa = orderRaw ? orderRaw.tipo_pedido === 'MESA' : localOrder.type.startsWith('Mesa');
      typeSelect.value = isMesa ? 'En mesa' : 'Para llevar';
    }
    const notesTextarea = form.querySelector('textarea');
    if (notesTextarea) notesTextarea.value = orderRaw?.notas || '';

    const itemsContainer = form.querySelector('.selected-order-items');
    itemsContainer.innerHTML = '';

    if (orderRaw?.detalle_pedido && orderRaw.detalle_pedido.length) {
      orderRaw.detalle_pedido.forEach((detail) => {
        const product = products.find((p) => String(p.id) === String(detail.producto_id)) || { nombre: 'Producto', tipo: 'PLATO' };
        const size = quantityOnlyProduct(product) ? null : findOrderSize(product, detail);
        const sizeName = size?.nombre || '';
        const prepName = quantityOnlyProduct(product) ? '' : variations.find((variation) => String(variation.id) === String(detail.variacion_id))?.nombre || '';
        const item = document.createElement('div');
        item.className = 'selected-order-item';
        item.dataset.productId = detail.producto_id;
        item.dataset.sizeId = quantityOnlyProduct(product) ? '' : size?.id || detail.tamano_id || '';
        item.dataset.variationId = quantityOnlyProduct(product) ? '' : detail.variacion_id || '';
        item.dataset.quantity = detail.cantidad;
        item.dataset.price = detail.precio_unitario;
        const preparationChoices = preparationOptions(product);
        const preparationMarkup = preparationChoices.length
          ? `<select class="selected-order-preparation" aria-label="Preparación">${preparationChoices.map((preparation) => `<option value="${menuEscape(preparation.id)}" ${String(preparation.id) === String(detail.variacion_id) || preparation.nombre === prepName ? 'selected' : ''}>${menuEscape(preparation.nombre)}</option>`).join('')}</select>`
          : '';
        item.innerHTML = `<span class="selected-order-label">${menuEscape(detail.cantidad)} × ${menuEscape(product.nombre)}${sizeName ? ` · ${menuEscape(sizeName)}` : ''}${prepName && prepName !== 'Normal' ? ` · ${menuEscape(prepName)}` : ''}</span><input class="selected-order-quantity" type="number" min="1" value="${menuEscape(detail.cantidad)}" aria-label="Cantidad" />${preparationMarkup}<button type="button" class="remove-order-item" aria-label="Quitar producto"><i data-lucide="x"></i></button>`;
        itemsContainer.appendChild(item);
        enhanceOrderItem(item);
      });
    }
    updateOrderTotal();
  }

  refreshIcons();
  updateOrderDetailsSummary();
  form.querySelector('.order-details').open = !form.elements.id.value;
  form.querySelector('.order-notes').open = false;
  if (typeof restoreOrderDraft === 'function') restoreOrderDraft(String(databaseId));
  showDialog('order-modal');
}

async function deleteOrder(databaseId) {
  if (!databaseId) {
    showToast('No se encontró el ID del pedido');
    return;
  }
  const order = orders.find((o) => String(o.databaseId) === String(databaseId) || String(o.id) === String(databaseId));
  const targetId = order?.databaseId || databaseId;
  const ticketLabel = order ? `#${order.id}` : '';
  if (!window.confirm(`¿Estás seguro de que deseas eliminar permanentemente el pedido ${ticketLabel}?\n\nEsta acción eliminará el ticket y todos sus detalles.`)) return;
  if (!supabaseClient) return;

  try {
    // Copia del detalle para restaurarlo si el pedido no se puede borrar.
    const backup = await supabaseClient.from('detalle_pedido').select('*').eq('pedido_id', targetId);
    if (backup.error) { console.error(backup.error); showToast('No se pudieron leer los productos del pedido. No se eliminó nada.'); return; }

    const { error: detailErr } = await supabaseClient.from('detalle_pedido').delete().eq('pedido_id', targetId);
    if (detailErr) { console.error('Error al eliminar detalles:', detailErr); showToast('No se pudo eliminar el pedido. No se borró nada.'); return; }

    const { error: orderErr } = await supabaseClient.from('pedidos').delete().eq('id', targetId);
    if (orderErr) {
      console.error('Error al eliminar pedido:', orderErr);
      if (backup.data?.length) {
        let restore = await supabaseClient.from('detalle_pedido').insert(backup.data);
        if (restore.error) restore = await supabaseClient.from('detalle_pedido').insert(backup.data.map(({ id, ...detail }) => detail));
        if (restore.error) console.error('No se pudieron restaurar los productos del pedido:', restore.error, backup.data);
      }
      if (orderErr.code === '42501' || orderErr.message?.toLowerCase().includes('policy')) {
        alert('Supabase bloqueó la eliminación por políticas RLS.\n\nPor favor ejecuta en Supabase SQL Editor:\n\nCREATE POLICY "Permitir delete en pedidos" ON public.pedidos FOR DELETE USING (true);\nCREATE POLICY "Permitir delete en detalle_pedido" ON public.detalle_pedido FOR DELETE USING (true);');
      } else {
        alert(`No se pudo eliminar el pedido: ${orderErr.message || 'Error en la base de datos'}`);
      }
      return;
    }

    if (typeof clearOrderDraft === 'function') clearOrderDraft(String(targetId));
    closeModal();
    await loadOrders();
    showToast(`Pedido ${ticketLabel} eliminado permanentemente`);
  } catch (err) {
    console.error(err);
    showToast('Error al procesar la eliminación');
  }
}


document.querySelector('#order-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submitBtn = form.querySelector('[type="submit"]');
  if (submitBtn?.disabled) return;
  addOrderBuilder(form);
  if (!supabaseClient) {
    showOrderError('No hay conexión con la base de datos. El pedido no se guardó.');
    return;
  }
  const orderId = form.elements.id.value;
  if (supabaseClient) {
    const originalBtn = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) { submitBtn.disabled = true; submitBtn.innerHTML = 'Guardando…'; }
    try {
    const type = form.elements.tipo_pedido.value === 'En mesa' ? 'MESA' : 'PARA_LLEVAR';
    const selectedItems = [...form.querySelectorAll('.selected-order-item')];
    if (!selectedItems.length) { showOrderError('Añade al menos un producto al pedido.'); return; }
    try { selectedItems.forEach(item => { item.dataset.variationId = databaseVariationId(item.dataset.variationId) || ''; }); }
    catch (error) { showOrderError(error.message); return; }
    const subtotal = selectedItems.reduce((sum, item) => sum + Number(item.dataset.quantity) * Number(item.dataset.price), 0);
    const clientId = form.elements.cliente_id.value || null;
    const paid = form.elements.pagado.checked;
    const notesTextarea = form.querySelector('textarea');
    const notes = notesTextarea ? notesTextarea.value.trim() : null;

    if (orderId) {
      // Guarda los IDs del detalle actual: solo se borran cuando el nuevo detalle ya está guardado.
      const previousDetails = await supabaseClient.from('detalle_pedido').select('id').eq('pedido_id', orderId);
      if (previousDetails.error) { showOrderError(`No se pudieron leer los productos actuales del pedido: ${previousDetails.error.message}`); console.error(previousDetails.error); return; }
      const previousDetailIds = (previousDetails.data || []).map((detail) => detail.id);

      const orderUpdate = {
        cliente_id: clientId,
        tipo_pedido: type,
        estado_pago: paid ? 'PAGADO' : 'PENDIENTE',
        notas: notes,
        subtotal,
        total: subtotal,
        updated_at: new Date().toISOString()
      };
      // Solo cambia la hora de pago si el estado de pago cambió.
      const wasPaid = form.dataset.originalPayment === 'PAGADO';
      if (paid && !wasPaid) orderUpdate.pagado_at = new Date().toISOString();
      if (!paid) orderUpdate.pagado_at = null;
      const { error } = await supabaseClient.from('pedidos').update(orderUpdate).eq('id', orderId);

      if (error) { showOrderError(`No se pudo actualizar el pedido: ${error.message}`); console.error(error); return; }
      form.dataset.originalPayment = orderUpdate.estado_pago;

      const details = selectedItems.map((item) => ({
        pedido_id: orderId,
        producto_id: item.dataset.productId,
        tamano_id: item.dataset.sizeId || null,
        variacion_id: item.dataset.variationId || null,
        cantidad: Number(item.dataset.quantity),
        precio_unitario: Number(item.dataset.price),
        subtotal: Number(item.dataset.quantity) * Number(item.dataset.price)
      }));
      let detailResponse = await supabaseClient.from('detalle_pedido').insert(details);
      if (detailResponse.error?.message?.includes('tamano_id')) {
        detailResponse = await supabaseClient.from('detalle_pedido').insert(details.map(({ tamano_id, ...detail }) => detail));
      }
      if (detailResponse.error) { showOrderError(`El pedido se actualizó, pero no se guardaron los productos nuevos (se conservaron los anteriores): ${detailResponse.error.message}`); console.error(detailResponse.error); return; }
      if (previousDetailIds.length) {
        const oldDelete = await supabaseClient.from('detalle_pedido').delete().in('id', previousDetailIds);
        if (oldDelete.error) { showOrderError(`Se guardaron los productos nuevos, pero no se pudieron quitar los anteriores: ${oldDelete.error.message}`); console.error(oldDelete.error); loadOrders(); return; }
      }

    } else {
      const { data: order, error } = await supabaseClient.from('pedidos').insert({
        cliente_id: clientId,
        tipo_pedido: type,
        estado: 'PENDIENTE',
        estado_pago: paid ? 'PAGADO' : 'PENDIENTE',
        pagado_at: paid ? new Date().toISOString() : null,
        notas: notes,
        subtotal,
        total: subtotal
      }).select('id').single();

      if (error) { showOrderError(`No se pudo crear el pedido: ${error.message}`); console.error(error); return; }

      if (order?.id) form.elements.id.value = order.id;
      // El pedido ya existe: su borrador de "pedido nuevo" ya no debe recuperarse como otro pedido.
      if (order?.id && typeof clearOrderDraft === 'function') {
        clearOrderDraft('');
        if (typeof restoreOrderDraft === 'function') orderDraftBaseline = 'creado';
      }
      if (order && selectedItems.length) {
        const details = selectedItems.map((item) => ({
          pedido_id: order.id,
          producto_id: item.dataset.productId,
          tamano_id: item.dataset.sizeId || null,
          variacion_id: item.dataset.variationId || null,
          cantidad: Number(item.dataset.quantity),
          precio_unitario: Number(item.dataset.price),
          subtotal: Number(item.dataset.quantity) * Number(item.dataset.price)
        }));
        let detailResponse = await supabaseClient.from('detalle_pedido').insert(details);
        if (detailResponse.error?.message?.includes('tamano_id')) {
          detailResponse = await supabaseClient.from('detalle_pedido').insert(details.map(({ tamano_id, ...detail }) => detail));
        }
        if (detailResponse.error) { showOrderError(`El pedido se creó, pero no se guardaron sus productos: ${detailResponse.error.message}`); console.error(detailResponse.error); return; }
      }

    }
    loadOrders();
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.innerHTML = originalBtn; refreshIcons(); }
    }
  }
  if (typeof clearOrderDraft === 'function') {
    clearOrderDraft(orderId);
    if (form.elements.id.value && form.elements.id.value !== orderId) clearOrderDraft(form.elements.id.value);
  }
  closeModal();
  if (supabaseClient) showSuccessConfirmation(orderId ? '¡Pedido actualizado!' : '¡Pedido registrado!', '', { brief: true, messageOnly: true });
});
