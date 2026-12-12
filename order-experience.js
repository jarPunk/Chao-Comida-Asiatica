function setupOrderTypeSelection() {
  const select = document.querySelector('#order-form select[name="tipo_pedido"]');
  if (!select) return;
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'order-type-selection';
  fieldset.innerHTML = '<legend>Tipo de pedido</legend><div class="order-type-options"><label class="order-type-option option-takeout" title="Para llevar"><input type="radio" name="tipo_pedido" form="order-form" value="Para llevar" checked><i class="order-type-icon" data-lucide="shopping-bag" aria-hidden="true"></i><span><strong>Para llevar</strong><small>Recoger en el local</small></span></label><label class="order-type-option option-dinein" title="En mesa"><input type="radio" name="tipo_pedido" form="order-form" value="En mesa"><i class="order-type-icon" data-lucide="armchair" aria-hidden="true"></i><span><strong>En mesa</strong><small>Servir en el local</small></span></label></div>';
  select.closest('label').replaceWith(fieldset);
  const form = document.querySelector('#order-form');
  const paid = form.querySelector('.payment-check');
  const header = document.querySelector('#order-modal .modal-header');
  const footer = form.querySelector('.modal-footer');
  if (!paid || !header || !footer || form.querySelector('.order-sticky-bar')) return;
  const bar = document.createElement('div');
  bar.className = 'order-sticky-bar';
  header.append(bar);
  bar.append(fieldset, paid);
  paid.insertAdjacentHTML('afterbegin', '<i class="payment-icon" data-lucide="badge-check" aria-hidden="true"></i>');
  paid.querySelector('input').setAttribute('form', 'order-form');
  window.refreshIcons && window.refreshIcons();
}

setupOrderTypeSelection();

function orderQuantity(value) {
  return Math.min(9999, Math.max(1, Math.floor(Number(value) || 1)));
}

function showOrderReading(id) {
  const order = orders.find(o => o.id === id);
  if (!order) return;
  let backdrop = document.querySelector('#order-reading-modal');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'order-reading-modal';
    backdrop.className = 'modal-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="order-reading-title" tabindex="-1"><header class="modal-header"><button class="modal-close" type="button" aria-label="Cerrar detalle">×</button><p class="eyebrow">Detalle del pedido</p><h2 id="order-reading-title"></h2></header><dl class="reading-status-bar" aria-label="Entrega y pago"></dl><div class="modal-body"></div><footer class="modal-footer"><div class="reading-total"><span>Total del pedido</span><strong></strong></div><button type="button" class="primary-button" data-modal-cancel>Cerrar</button></footer></div>';
    document.body.append(backdrop);
  }
  backdrop.querySelector('h2').textContent = `Pedido #${order.id}`;
  const isDineIn = isDineInType(order.type);
  const serviceClass = serviceClassForType(order.type);
  const serviceLabel = isDineIn ? (order.type === 'Mesa' ? 'En mesa' : order.type) : order.type;
  const paid = order.payment === 'PAGADO';
  const serviceIcon = isDineIn ? '<path d="M4 10h16M6 10v10m12-10v10M8 10V4h8v6"/>' : '<path d="M5 7h14l1 13H4L5 7Zm4 0V5a3 3 0 0 1 6 0v2"/>';
  const paymentIcon = paid ? '<path d="m7 12 3 3 7-7"/>' : '<path d="M12 7v6m0 3h.01"/>';
  backdrop.querySelector('.reading-status-bar').innerHTML = `<div class="reading-status reading-service ${serviceClass}"><dt>Tipo de pedido</dt><dd><svg viewBox="0 0 24 24" aria-hidden="true">${serviceIcon}</svg><span>${menuEscape(serviceLabel)}</span></dd></div><div class="reading-status ${paid ? 'reading-paid' : 'reading-unpaid'}"><dt>Estado de pago</dt><dd><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/>${paymentIcon}</svg><span>${paid ? 'Pagado' : 'Sin pagar'}</span></dd></div>`;
  const lines = order.details?.length ? (() => {
    const itemMarkup = (detail) => {
      const productName = detail.productos?.nombre || 'Producto';
      const product = productForDetail(detail);
      const size = findOrderSize(product, detail);
      const kind = product?.tipo === 'BEBIDA' ? 'drink' : 'dish';
      return `<li class="reading-item is-${kind}"><strong>${menuEscape(detail.cantidad)} × ${menuEscape(productName)}${size?.nombre ? ` · ${menuEscape(size.nombre)}` : ''}</strong>${detail.variaciones?.nombre ? `<span>${menuEscape(detail.variaciones.nombre)}</span>` : ''}${detail.precio_unitario != null ? `<span class="reading-item-price">Bs ${(Number(detail.cantidad) * Number(detail.precio_unitario)).toFixed(2)}</span>` : ''}</li>`;
    };
    const isDrink = isDrinkDetail;
    const dishes = order.details.filter(detail => !isDrink(detail)).map(itemMarkup).join('');
    const drinks = order.details.filter(isDrink).map(itemMarkup).join('');
    return drinks
      ? `<li class="reading-items-divider is-dish" role="separator"><span>Platos</span></li>${dishes}<li class="reading-items-divider is-drink" role="separator"><span>Refrescos</span></li>${drinks}`
      : `<li class="reading-items-divider is-dish" role="separator"><span>Platos</span></li>${dishes}`;
  })() : `<li>${menuEscape(order.items)}</li>`;
  backdrop.querySelector('.modal-body').innerHTML = `<div class="reading-customer"><strong>${menuEscape(order.customer)}</strong><p>Estado de cocina: <strong>${menuEscape(order.label)}</strong></p></div><ul class="reading-items">${lines}</ul>${order.notes ? `<section class="reading-notes"><h3>Notas</h3><p>${menuEscape(order.notes)}</p></section>` : ''}`;
  backdrop.querySelector('.reading-total strong').textContent = order.total;
  showDialog('order-reading-modal');
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-read-order]');
  if (button) showOrderReading(button.dataset.readOrder);
});

function orderCardKind(p) {
  if (p.tipo === 'BEBIDA') return 'drink';
  if (p.tipo === 'EXTRA' || isChickenExtra(p)) return 'extra';
  return 'dish';
}

function renderOrderCatalog() {
  const grid = document.querySelector('.order-catalog-grid');
  if (!grid) return;
  const category = document.querySelector('[data-order-category].active')?.dataset.orderCategory || 'platos';
  const list = sortProductsBySavedOrder(products.filter(p => p.activo && !p.menuOnly && (category === 'bebidas' ? p.tipo === 'BEBIDA' : category === 'extras' ? p.tipo === 'EXTRA' || isChickenExtra(p) : p.tipo === 'PLATO' && !isChickenExtra(p))));
  const selectedItems = [...document.querySelectorAll('.selected-order-item')];
  const counts = selectedItems.reduce((result, item) => {
    const key = String(item.dataset.productId);
    result[key] = (result[key] || 0) + Number(item.dataset.quantity || 0);
    return result;
  }, {});
  grid.innerHTML = list.map(p => {
    const count = counts[String(p.id)] || 0;
    const badge = count ? `<span class="order-card-count" aria-label="${count} en la comanda">${count}</span>` : '';
    const removeButton = count ? `<button type="button" class="order-card-remove" data-order-remove="${menuEscape(p.id)}" title="Quitar una unidad de ${menuEscape(p.nombre)}" aria-label="Quitar una unidad de ${menuEscape(p.nombre)}">−</button>` : '';
    return `<article class="order-product-card${count ? ' has-selection' : ''}" data-kind="${orderCardKind(p)}" data-order-card="${menuEscape(p.id)}">${badge}<button type="button" class="order-card-select" data-order-add="${menuEscape(p.id)}" aria-label="Añadir ${menuEscape(p.nombre)}"></button>${menuIllustration(p)}<span class="order-card-name">${menuEscape(p.nombre)}</span><span class="order-card-price">${!quantityOnlyProduct(p) && p.producto_tamanos?.length ? 'Desde ' : ''}Bs ${Number(!quantityOnlyProduct(p) && p.producto_tamanos?.length ? Math.min(...p.producto_tamanos.map(s => Number(s.precio))) : p.precio).toFixed(2)} <span class="order-card-add" aria-hidden="true">＋</span></span>${removeButton}</article>`;
  }).join('') || '<p class="catalog-empty">No hay productos disponibles en esta categoría.</p>';
}

function setupOrderCatalog(field) {
  field.insertAdjacentHTML('afterbegin', '<div class="order-catalog"><div class="order-category-filters" role="group" aria-label="Categorías">'+[['platos','Platos'],['bebidas','Bebidas'],['extras','Extras']].map(([key,label])=>`<button type="button" data-order-category="${key}" class="${key==='platos'?'active':''}" aria-pressed="${key==='platos'}">${label}</button>`).join('')+'</div><div class="order-catalog-grid" aria-live="polite"></div><p class="order-catalog-hint">Elige un plato, bebida o extra. Ajusta sus opciones en la comanda.</p></div><h3 class="comanda-title">Tu comanda</h3>');
  field.querySelector('.order-item-row').hidden = true;
  renderOrderCatalog();
}

let orderOptionGroup = 0;

function enhanceOrderItem(item) {
  const product = products.find(p => String(p.id) === item.dataset.productId);
  if (!product) return;
  const choices = preparationOptions(product);
  const sizes = quantityOnlyProduct(product) ? [] : product.producto_tamanos || [];
  const quantity = orderQuantity(item.dataset.quantity);
  const group = ++orderOptionGroup;
  item.dataset.quantity = quantity;
  if (quantityOnlyProduct(product)) { item.dataset.sizeId = ''; item.dataset.variationId = ''; }
  const selectedSize = sizes.find(s => String(s.id) === String(item.dataset.sizeId));
  const selectedPreparation = choices.find(p => String(p.id) === item.dataset.variationId) || (!item.dataset.variationId ? choices[0] : null);
  const sizeOptions = sizes.length ? `<fieldset class="order-option-group"><legend>Tamaño</legend><div class="order-option-buttons">${sizes.map(s => `<label class="order-option-button"><input class="order-option-input selected-order-size" type="radio" name="order-size-${group}" value="${menuEscape(s.id)}" data-size-price="${Number(s.precio)}" ${String(s.id) === String(selectedSize?.id) ? 'checked' : ''}><span class="order-option-label"><span class="order-option-text">${menuEscape(s.nombre)}<span class="order-option-price">Bs ${Number(s.precio).toFixed(2)}</span></span></span></label>`).join('')}</div></fieldset>` : '';
  const preparationOptionsMarkup = choices.length > 1 ? `<fieldset class="order-option-group"><legend>Preparación</legend><div class="order-option-buttons">${choices.map(p => `<label class="order-option-button"><input class="order-option-input selected-order-preparation" type="radio" name="order-preparation-${group}" value="${menuEscape(p.id)}" data-preparation-name="${menuEscape(p.nombre)}" ${p === selectedPreparation ? 'checked' : ''}><span class="order-option-label"><span class="order-option-text">${menuEscape(p.nombre)}</span></span></label>`).join('')}</div></fieldset>` : '';
  const kind = orderCardKind(product);
  const kindLabel = kind === 'drink' ? 'Bebida' : kind === 'extra' ? 'Extra' : 'Plato';
  item.classList.remove('is-drink', 'is-dish', 'is-extra');
  item.classList.add(`is-${kind}`);
  item.innerHTML = `<span class="selected-order-label"><span class="line-name"></span><span class="line-kind">${kindLabel}</span></span><div class="quantity-stepper"><button type="button" data-quantity-step="-1" aria-label="Reducir cantidad de ${menuEscape(product.nombre)}">−</button><input class="selected-order-quantity" type="text" inputmode="numeric" pattern="[0-9]+" maxlength="4" required value="${quantity}" aria-label="Cantidad de ${menuEscape(product.nombre)}"><button type="button" data-quantity-step="1" aria-label="Aumentar cantidad de ${menuEscape(product.nombre)}">+</button></div><div class="order-line-options">${sizeOptions}${preparationOptionsMarkup}</div><span class="line-total"></span><button type="button" class="remove-order-item" title="Eliminar ${menuEscape(product.nombre)}" aria-label="Eliminar ${menuEscape(product.nombre)}"><i data-lucide="trash-2"></i></button>`;
  updateEditableOrderItem(item);
}

document.addEventListener('click', event => {
  const removeCard = event.target.closest('[data-order-remove]');
  if (removeCard) {
    const item = [...document.querySelectorAll('.selected-order-item')].find(entry => String(entry.dataset.productId) === String(removeCard.dataset.orderRemove));
    if (item) {
      const input = item.querySelector('.selected-order-quantity');
      if (Number(input?.value || item.dataset.quantity) <= 1) item.remove();
      else {
        input.value = orderQuantity(Number(input.value) - 1);
        updateEditableOrderItem(item);
      }
      updateOrderTotal();
      renderOrderCatalog();
    }
    return;
  }
  const card = event.target.closest('[data-order-add]');
  if (card) {
    const select = document.querySelector('.order-product');
    select.value = card.dataset.orderAdd;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('.order-quantity').value = '1';
    addSelectedOrderItem();
    showOrderError('');
    showToast('Producto añadido a la comanda');
  }
  const category = event.target.closest('[data-order-category]');
  if (category) {
    document.querySelectorAll('[data-order-category]').forEach(b=> { b.classList.toggle('active', b===category); b.setAttribute('aria-pressed', String(b===category)); });
    renderOrderCatalog();
  }
  const step = event.target.closest('[data-quantity-step]');
  if (step) {
    const item = step.closest('.selected-order-item');
    const input = item.querySelector('.selected-order-quantity');
    input.value = orderQuantity(Number(input.value) + Number(step.dataset.quantityStep));
    updateEditableOrderItem(item);
  }
  const quickClient = event.target.closest('[data-quick-client]');
  if (quickClient) {
    const quickForm = document.querySelector('#quick-client-form');
    quickForm.reset();
    document.querySelector('#quick-client-error').textContent = '';
    // Si viene del buscador, se aprovecha lo escrito: celular, o nombre + apellidos.
    const prefill = (quickClient.dataset.quickClientPrefill || '').trim();
    if (prefill) {
      if (/^[\d\s+-]+$/.test(prefill)) quickForm.elements.telefono.value = prefill;
      else {
        const [first, ...rest] = prefill.split(/\s+/);
        quickForm.elements.nombres.value = first;
        quickForm.elements.apellidos.value = rest.join(' ');
      }
    }
    showDialog('quick-client-modal', { nested: true });
    const firstEmpty = [...quickForm.querySelectorAll('input')].find((input) => !input.value);
    (firstEmpty || quickForm.elements.nombres).focus({ preventScroll: true });
  }
});
document.addEventListener('input', event => {
  if (event.target.form?.getAttribute('id') === 'order-form') updateOrderDetailsSummary();
  if (event.target.matches('.selected-order-quantity, .order-quantity')) {
    event.target.value = event.target.value.replace(/[^0-9]/g, '').slice(0,4);
    const item = event.target.closest('.selected-order-item');
    if (item) updateEditableOrderItem(item);
  }
});
document.addEventListener('beforeinput', event => {
  if (event.target.matches('.selected-order-quantity, .order-quantity') && event.data && /[^0-9]/.test(event.data)) event.preventDefault();
});
document.addEventListener('focusout', event => {
  if (event.target.matches('.selected-order-quantity, .order-quantity')) event.target.value = orderQuantity(event.target.value);
});
document.addEventListener('change', event => {
  if (event.target.matches('.selected-order-size:checked')) {
    const item = event.target.closest('.selected-order-item');
    const p = products.find(p=>String(p.id)===item.dataset.productId);
    const size = p?.producto_tamanos?.find(s=>String(s.id)===event.target.value);
    if (size) { item.dataset.sizeId = String(size.id); item.dataset.price = size.precio; updateEditableOrderItem(item); }
  }
});

document.addEventListener('submit', async event => {
  if (event.target.id !== 'quick-client-form') return;
  event.preventDefault();
  const form = event.target, button = form.querySelector('[type="submit"]'), error = document.querySelector('#quick-client-error');
  if (button.disabled) return;
  error.textContent = '';
  if (!supabaseClient) { error.textContent = 'Conecta la base de datos para guardar el cliente.'; return; }
  button.disabled = true;
  try {
    const nombre = form.elements.nombres.value.trim();
    if (!nombre) throw new Error('Escribe el nombre del cliente.');
    const apellidos = form.elements.apellidos.value.trim();
    if (!apellidos) throw new Error('Escribe los apellidos del cliente.');
    const duplicate = typeof findDuplicateClient === 'function' ? findDuplicateClient(nombre, apellidos) : null;
    if (duplicate) throw new Error(`Ya existe un cliente registrado como "${duplicate.nombres} ${duplicate.apellidos}".`);
    const payload = { nombres: nombre, apellidos, telefono: form.elements.telefono.value.trim() || null, activo: true };
    const response = await supabaseClient.from('clientes').insert(payload).select('id, nombres, apellidos, telefono, activo').single();
    if (response.error) throw new Error('No se pudo guardar el cliente. Revisa tu conexión y permisos e intenta otra vez.');
    if (!response.data?.id) throw new Error('No se recibió el cliente guardado. Revisa la lista de clientes antes de reintentar.');
    clients = clients.filter(client => String(client.id) !== String(response.data.id));
    clients.push(response.data);
    renderClients(); renderClientPicker();
    const order = document.querySelector('#order-form');
    order.elements.cliente_id.value = response.data.id;
    order.querySelector('[data-client-search]').value = `${nombre} ${apellidos}`;
    hideDialog('quick-client-modal');
    const search = order.querySelector('[data-client-search]');
    search.dispatchEvent(new Event('input', { bubbles: true }));
    search.focus({ preventScroll: true });
    order.querySelector('.client-results').classList.remove('open');
    updateOrderDetailsSummary();
    showSuccessConfirmation('¡Cliente registrado!', 'Ya está seleccionado en tu pedido.', { brief: true });
  } catch (err) { error.textContent = err.message; }
  finally { button.disabled = false; }
});

function updateOrderDetailsSummary() {
  const form = document.querySelector('#order-form');
  if (!form?.querySelector('[data-order-summary]')) return;
  const picker = form.querySelector('[data-client-picker]');
  const name = (picker && selectedClientName(picker)) || (form.elements.cliente_id?.value ? 'Cliente registrado' : 'Cliente ocasional');
  form.querySelector('[data-order-summary]').textContent = `${name} · ${form.elements.tipo_pedido.value}${form.elements.pagado.checked ? ' · Pagado' : ''}`;
  form.querySelector('[data-notes-summary]').textContent = form.querySelector('textarea').value.trim() ? 'Con indicaciones' : 'Opcional';
}
document.addEventListener('change', event => {
  if (event.target.form?.getAttribute('id') === 'order-form') updateOrderDetailsSummary();
});
