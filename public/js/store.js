import { api } from './api.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const CART_KEY = 'stockflow_store_cart_v1';
const CUSTOMER_KEY = 'stockflow_store_customer_v1';
const LAST_ORDER_KEY = 'stockflow_store_last_order_v1';

const state = {
  products: [],
  categories: [],
  category: 'All',
  search: '',
  sort: 'featured',
  cart: new Map(),
  meta: {
    freeShippingThreshold: 50,
    shippingFee: 5,
  },
  loading: true,
};

/* =========================================================
   Helpers
   ========================================================= */

const currency = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const money = (value) => currency.format(Number(value) || 0);

const quantity = (value) => {
  const number = Number(value) || 0;
  return Number.isInteger(number)
    ? String(number)
    : number.toLocaleString('en-US', { maximumFractionDigits: 3 });
};

const escapeHTML = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const icon = (name) =>
  `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;

const toneFor = (product) => {
  const seed = `${product.category || ''}${product.name || ''}`;
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 997;
  }
  return `t${hash % 6}`;
};

const showToast = (message, type = 'success') => {
  const container = $('#toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <span class="toast-icon">${icon(type === 'error' ? 'alert' : type === 'info' ? 'clock' : 'check')}</span>
    <div class="toast-content">${escapeHTML(message)}</div>
  `;
  container.appendChild(toast);

  const remove = () => {
    toast.classList.add('removing');
    setTimeout(() => toast.remove(), 220);
  };

  setTimeout(remove, type === 'error' ? 5200 : 3400);
  toast.addEventListener('click', remove);
};

const readStorage = (key, fallback) => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

const writeStorage = (key, value) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable in private mode; the cart still works in memory.
  }
};

const loadCart = () => {
  const saved = readStorage(CART_KEY, {});
  const cart = new Map();

  if (saved && typeof saved === 'object') {
    Object.entries(saved).forEach(([productId, value]) => {
      const amount = Number(value);
      if (Number.isFinite(amount) && amount > 0) cart.set(productId, amount);
    });
  }

  return cart;
};

const persistCart = () => {
  writeStorage(CART_KEY, Object.fromEntries(state.cart));
};

const cartLines = () => {
  const lines = [];
  state.cart.forEach((amount, productId) => {
    const product = state.products.find((item) => String(item._id) === String(productId));
    if (!product || amount <= 0) return;
    lines.push({ product, quantity: amount });
  });
  return lines;
};

const cartSummary = () => {
  const lines = cartLines();
  const subtotal = round2(
    lines.reduce((total, line) => total + line.product.price * line.quantity, 0)
  );
  const threshold = Number(state.meta.freeShippingThreshold) || 0;
  const fee = Number(state.meta.shippingFee) || 0;
  const shipping = subtotal > 0 && subtotal < threshold ? round2(fee) : 0;
  const total = round2(subtotal + shipping);

  return { lines, subtotal, shipping, total, threshold, fee };
};

/* =========================================================
   Header & shared chrome
   ========================================================= */

const bindChrome = () => {
  const header = $('#storeHeader');
  const updateHeader = () => header.classList.toggle('scrolled', window.scrollY > 8);
  window.addEventListener('scroll', updateHeader, { passive: true });
  updateHeader();

  $('#footerYear').textContent = String(new Date().getFullYear());

  $('#cartButton').addEventListener('click', openCart);
  $('#closeDrawer').addEventListener('click', closeCart);
  $('#drawerBackdrop').addEventListener('click', closeCart);
  $('#continueShopping').addEventListener('click', () => {
    closeCart();
    $('#shop').scrollIntoView({ behavior: 'smooth' });
  });
  $('#clearCartButton').addEventListener('click', () => {
    if (!state.cart.size) return;
    state.cart.clear();
    persistCart();
    renderCart();
    renderProducts();
    showToast('Cart cleared.', 'info');
  });
  $('#checkoutButton').addEventListener('click', openCheckout);
  $('#closeCheckout').addEventListener('click', closeCheckout);
  $('#checkoutBackdrop').addEventListener('click', (event) => {
    if (event.target === event.currentTarget) closeCheckout();
  });
  $('#confirmationClose').addEventListener('click', closeConfirmation);
  $('#confirmationBackdrop').addEventListener('click', (event) => {
    if (event.target === event.currentTarget) closeConfirmation();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeConfirmation();
      closeCheckout();
      closeCart();
    }
  });
};

const openCart = () => {
  renderCart();
  $('#drawerBackdrop').hidden = false;
  $('#cartDrawer').classList.add('open');
  $('#cartDrawer').setAttribute('aria-hidden', 'false');
  document.body.classList.add('no-scroll');
  setTimeout(() => $('#closeDrawer').focus(), 120);
};

const closeCart = () => {
  if (!$('#cartDrawer').classList.contains('open')) return;
  $('#cartDrawer').classList.remove('open');
  $('#cartDrawer').setAttribute('aria-hidden', 'true');
  $('#drawerBackdrop').hidden = true;
  if ($('#checkoutBackdrop').hidden) document.body.classList.remove('no-scroll');
};

const openCheckout = () => {
  if (!state.cart.size) {
    showToast('Add a product to your cart before checking out.', 'info');
    return;
  }

  closeCart();
  renderCheckoutSummary();
  $('#checkoutError').classList.remove('visible');
  $('#checkoutError').textContent = '';
  $('#checkoutBackdrop').hidden = false;
  document.body.classList.add('no-scroll');

  const saved = readStorage(CUSTOMER_KEY, null);
  if (saved) {
    if (saved.name) $('#customerName').value = saved.name;
    if (saved.email) $('#customerEmail').value = saved.email;
    if (saved.phone) $('#customerPhone').value = saved.phone;
    if (saved.address) $('#customerAddress').value = saved.address;
    if (saved.city) $('#customerCity').value = saved.city;
    if (saved.postalCode) $('#customerPostal').value = saved.postalCode;
  }

  setTimeout(() => $('#customerName').focus(), 150);
};

const closeCheckout = () => {
  if ($('#checkoutBackdrop').hidden) return;
  $('#checkoutBackdrop').hidden = true;
  if ($('#cartDrawer').classList.contains('open') === false) {
    document.body.classList.remove('no-scroll');
  }
};

const closeConfirmation = () => {
  if ($('#confirmationBackdrop').hidden) return;
  $('#confirmationBackdrop').hidden = true;
  document.body.classList.remove('no-scroll');
};

/* =========================================================
   Catalogue
   ========================================================= */

const loadProducts = async () => {
  state.loading = true;

  try {
    const response = await api.get('/store/products');
    state.products = Array.isArray(response.data) ? response.data : [];
    state.categories = [
      'All',
      ...(Array.isArray(response.meta?.categories) ? response.meta.categories : []),
    ];

    const threshold = Number(response.meta?.freeShippingThreshold);
    const fee = Number(response.meta?.shippingFee);
    if (Number.isFinite(threshold) && threshold >= 0) {
      state.meta.freeShippingThreshold = threshold;
    }
    if (Number.isFinite(fee) && fee >= 0) state.meta.shippingFee = fee;
    $('#announcementText').textContent = `Free delivery on orders over ${money(
      state.meta.freeShippingThreshold
    )} · Secure checkout`;

    // Reconcile the saved cart with live products and stock levels.
    state.cart.forEach((amount, productId) => {
      const product = state.products.find((item) => String(item._id) === String(productId));
      if (!product || Number(product.stock) <= 0) {
        state.cart.delete(productId);
        return;
      }
      state.cart.set(productId, Math.min(amount, Number(product.stock)));
    });
    persistCart();

    state.loading = false;
    renderCategories();
    renderProducts();
    renderCart();
  } catch (error) {
    state.loading = false;
    $('#productGrid').innerHTML = `
      <div class="error-shop" style="grid-column:1/-1">
        <span class="empty-shop-icon">${icon('alert')}</span>
        <h3>Could not load the store</h3>
        <p>${escapeHTML(error.message || 'Please check the connection and try again.')}</p>
        <button class="btn btn-secondary" type="button" id="retryProducts">Try again</button>
      </div>
    `;
    $('#retryProducts')?.addEventListener('click', () => {
      $('#productGrid').innerHTML = `
        <div class="product-card skeleton-card"></div>
        <div class="product-card skeleton-card"></div>
        <div class="product-card skeleton-card"></div>
        <div class="product-card skeleton-card"></div>
      `;
      loadProducts();
    });
  }
};

const renderCategories = () => {
  const bar = $('#categoryBar');
  const counts = new Map();
  state.products.forEach((product) => {
    counts.set(product.category, (counts.get(product.category) || 0) + 1);
  });

  bar.innerHTML = state.categories
    .map((category) => {
      const count = category === 'All' ? state.products.length : counts.get(category) || 0;
      return `
        <button class="category-chip ${state.category === category ? 'active' : ''}"
          type="button" data-category="${escapeHTML(category)}" role="tab"
          aria-selected="${state.category === category}">
          ${escapeHTML(category)}
          <span class="count">${count}</span>
        </button>
      `;
    })
    .join('');
};

const visibleProducts = () => {
  const search = state.search.trim().toLowerCase();
  let products = state.products.filter((product) => {
    if (state.category !== 'All' && product.category !== state.category) return false;
    if (!search) return true;

    return [product.name, product.sku, product.category, product.description]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(search));
  });

  if (state.sort === 'price-asc') {
    products = [...products].sort((a, b) => Number(a.price) - Number(b.price));
  } else if (state.sort === 'price-desc') {
    products = [...products].sort((a, b) => Number(b.price) - Number(a.price));
  } else if (state.sort === 'name') {
    products = [...products].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }

  return products;
};

const stockMarkup = (product) => {
  const stock = Number(product.stock) || 0;
  if (stock <= 0) return '<span class="stock-pill out">Sold out</span>';
  if (stock <= 8) return `<span class="stock-pill low">Only ${quantity(stock)} left</span>`;
  return '<span class="stock-pill in">In stock</span>';
};

const renderProducts = () => {
  const grid = $('#productGrid');
  const empty = $('#emptyShop');
  const products = visibleProducts();

  if (!products.length) {
    grid.innerHTML = '';
    empty.hidden = false;
    return;
  }

  empty.hidden = true;

  grid.innerHTML = products
    .map((product) => {
      const inCart = state.cart.get(String(product._id)) || 0;
      const available = Number(product.stock) > 0;
      const remaining = Math.max(0, Number(product.stock) - inCart);
      return `
        <article class="product-card">
          <div class="product-thumb ${toneFor(product)}">
            <div class="thumb-top">
              <span class="thumb-category">${escapeHTML(product.category || 'General')}</span>
              <span class="thumb-sku">${escapeHTML(product.sku || '')}</span>
            </div>
            <span class="thumb-letter">${escapeHTML(
              String(product.name || '?').trim().charAt(0).toUpperCase()
            )}</span>
            <span class="thumb-unit">per ${escapeHTML(product.unit || 'pcs')}</span>
          </div>
          <div class="product-body">
            <h3>${escapeHTML(product.name)}</h3>
            <p class="product-desc">${escapeHTML(
              product.description || 'A shop favourite, packed with care.'
            )}</p>
            <div class="product-meta">
              <span class="product-price">${money(product.price)} <small>/ ${
                escapeHTML(product.unit || 'pcs')
              }</small></span>
              ${stockMarkup(product)}
            </div>
            <button class="add-button" type="button" data-add="${product._id}"
              ${available && remaining > 0 ? '' : 'disabled'}>
              ${icon('plus')}
              ${
                !available
                  ? 'Sold out'
                  : remaining <= 0
                  ? 'Max in cart'
                  : 'Add to cart'
              }
            </button>
          </div>
        </article>
      `;
    })
    .join('');
};

const addToCart = (productId) => {
  const product = state.products.find((item) => String(item._id) === String(productId));
  if (!product) return;

  const stock = Number(product.stock) || 0;
  const current = state.cart.get(String(productId)) || 0;

  if (stock <= 0) {
    showToast(`${product.name} is sold out.`, 'error');
    return;
  }
  if (current >= stock) {
    showToast(`Only ${quantity(stock)} ${product.unit} of ${product.name} are available.`, 'info');
    return;
  }

  state.cart.set(String(productId), Math.min(stock, current + 1));
  persistCart();
  renderCart();
  renderProducts();
  openCart();
};

const changeQuantity = (productId, delta) => {
  const product = state.products.find((item) => String(item._id) === String(productId));
  if (!product) return;

  const current = state.cart.get(String(productId)) || 0;
  const next = current + delta;
  const stock = Number(product.stock) || 0;

  if (next <= 0) {
    state.cart.delete(String(productId));
  } else if (next > stock) {
    showToast(`Only ${quantity(stock)} ${product.unit} are available.`, 'info');
    return;
  } else {
    state.cart.set(String(productId), next);
  }

  persistCart();
  renderCart();
  renderProducts();
};

const removeFromCart = (productId) => {
  state.cart.delete(String(productId));
  persistCart();
  renderCart();
  renderProducts();
};

/* =========================================================
   Cart drawer
   ========================================================= */

const renderCart = () => {
  const { lines, subtotal, shipping, total, threshold } = cartSummary();
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const itemCount = Math.round(count * 1000) / 1000;

  $('#cartBadge').textContent = String(itemCount);
  $('#cartBadge').style.display = itemCount > 0 ? '' : 'none';
  $('#drawerCount').textContent = `${quantity(itemCount)} item${itemCount === 1 ? '' : 's'}`;

  const empty = $('#drawerEmpty');
  const items = $('#drawerItems');
  const footer = $('#drawerFooter');

  if (!lines.length) {
    empty.hidden = false;
    items.innerHTML = '';
    footer.hidden = true;
    return;
  }

  empty.hidden = true;
  footer.hidden = false;

  items.innerHTML = lines
    .map(
      (line) => `
        <div class="drawer-line-item">
          <span class="drawer-thumb ${toneFor(line.product)}">${escapeHTML(
            String(line.product.name || '?').charAt(0).toUpperCase()
          )}</span>
          <div class="drawer-item-copy">
            <strong>${escapeHTML(line.product.name)}</strong>
            <span>${money(line.product.price)} / ${escapeHTML(line.product.unit || 'pcs')}</span>
            <div class="qty-control">
              <button type="button" data-cart-minus="${line.product._id}" aria-label="Decrease quantity">
                ${icon('minus')}
              </button>
              <span>${quantity(line.quantity)}</span>
              <button type="button" data-cart-plus="${line.product._id}" aria-label="Increase quantity">
                ${icon('plus')}
              </button>
            </div>
          </div>
          <div class="drawer-item-total">
            <strong>${money(line.product.price * line.quantity)}</strong>
            <button type="button" data-cart-remove="${line.product._id}" aria-label="Remove item">
              ${icon('trash')}
            </button>
          </div>
        </div>
      `
    )
    .join('');

  $('#drawerSubtotal').textContent = money(subtotal);
  $('#drawerShipping').textContent = shipping > 0 ? money(shipping) : 'Free';
  $('#drawerTotal').textContent = money(total);
  $('#drawerShippingNote').textContent =
    subtotal >= threshold
      ? 'Free delivery unlocked.'
      : `Add ${money(Math.max(0, threshold - subtotal))} more for free delivery.`;

  if ($('#checkoutBackdrop').hidden === false) renderCheckoutSummary();
};

/* =========================================================
   Checkout
   ========================================================= */

const renderCheckoutSummary = () => {
  const { lines, subtotal, shipping, total } = cartSummary();

  $('#checkoutSummaryItems').innerHTML = lines
    .map(
      (line) => `
        <div class="summary-item">
          <span class="summary-thumb ${toneFor(line.product)}">${escapeHTML(
            String(line.product.name || '?').charAt(0).toUpperCase()
          )}</span>
          <div class="summary-item-copy">
            <strong>${escapeHTML(line.product.name)}</strong>
            <span>${quantity(line.quantity)} × ${money(line.product.price)}</span>
          </div>
          <strong>${money(line.product.price * line.quantity)}</strong>
        </div>
      `
    )
    .join('');

  $('#checkoutSubtotal').textContent = money(subtotal);
  $('#checkoutShipping').textContent = shipping > 0 ? money(shipping) : 'Free';
  $('#checkoutTotal').textContent = money(total);
  $('#placeOrderTotal').textContent = money(total);
};

const setPaymentMethod = (method) => {
  $$('.payment-option').forEach((option) => {
    const input = $('input', option);
    option.classList.toggle('active', input.value === method);
  });
  $('#cardFields').hidden = method !== 'card';
};

const luhnValid = (number) => {
  let sum = 0;
  let double = false;

  for (let index = number.length - 1; index >= 0; index -= 1) {
    let digit = Number(number[index]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }

  return number.length >= 13 && sum % 10 === 0;
};

const showCheckoutError = (message) => {
  const box = $('#checkoutError');
  box.textContent = message;
  box.classList.add('visible');
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};

const clearCheckoutError = () => {
  const box = $('#checkoutError');
  box.textContent = '';
  box.classList.remove('visible');
};

const submitOrder = async (event) => {
  event.preventDefault();
  clearCheckoutError();

  const lines = cartLines();
  if (!lines.length) {
    showCheckoutError('Your cart is empty. Add a product before placing an order.');
    return;
  }

  const value = (selector) => String($(selector).value || '').trim();
  const customer = {
    name: value('#customerName'),
    email: value('#customerEmail'),
    phone: value('#customerPhone'),
    address: value('#customerAddress'),
    city: value('#customerCity'),
    postalCode: value('#customerPostal'),
    note: value('#customerNote'),
  };

  if (customer.name.length < 2) {
    showCheckoutError('Enter your full name.');
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) {
    showCheckoutError('Enter a valid email address so we can send order updates.');
    return;
  }
  if (customer.phone.length < 6) {
    showCheckoutError('Enter a valid phone number for the courier.');
    return;
  }
  if (customer.address.length < 5) {
    showCheckoutError('Enter a complete delivery address.');
    return;
  }

  const method = $('input[name="paymentMethod"]:checked')?.value || 'cod';
  const payload = {
    customer,
    items: lines.map((line) => ({
      product: line.product._id,
      quantity: line.quantity,
    })),
    paymentMethod: method,
  };

  if (method === 'card') {
    const cardNumber = value('#cardNumber').replace(/\s+/g, '');
    const cardName = value('#cardName');
    const expiry = value('#cardExpiry');
    const cvv = value('#cardCvv');

    if (!luhnValid(cardNumber)) {
      showCheckoutError('Enter a valid card number. Try 4242 4242 4242 4242 for the demo.');
      return;
    }
    if (cardName.length < 2) {
      showCheckoutError('Enter the name shown on the card.');
      return;
    }
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) {
      showCheckoutError('Enter the expiry as MM/YY.');
      return;
    }
    if (!/^\d{3,4}$/.test(cvv)) {
      showCheckoutError('Enter a valid CVV.');
      return;
    }

    payload.payment = { cardNumber, cardName, expiry, cvv };
  }

  const button = $('#placeOrderButton');
  const originalLabel = button.innerHTML;
  button.disabled = true;
  button.textContent = 'Placing your order…';

  try {
    const response = await api.post('/store/orders', payload);
    const order = response.data;

    writeStorage(CUSTOMER_KEY, {
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
      city: customer.city,
      postalCode: customer.postalCode,
    });
    writeStorage(LAST_ORDER_KEY, { orderNo: order.orderNo, email: customer.email });

    state.cart.clear();
    persistCart();
    renderCart();
    closeCheckout();
    showConfirmation(order);
    loadProducts();
  } catch (error) {
    showCheckoutError(error.message || 'Could not place the order. Please try again.');
    button.disabled = false;
    button.innerHTML = originalLabel;

    if (error.status === 409) {
      loadProducts();
    }
  }
};

const showConfirmation = (order) => {
  $('#confirmationOrderNo').textContent = order.orderNo;
  $('#confirmationTotal').textContent = money(order.total);
  $('#confirmationPayment').textContent =
    order.paymentMethod === 'card' ? 'Card (demo)' : 'Cash on delivery';
  $('#confirmationStatus').textContent = order.status || 'Pending';
  $('#confirmationCopy').textContent = `A confirmation for ${order.customer.email} is ready. We will let you know as your order moves through fulfilment.`;

  $('#trackOrderNo').value = order.orderNo;
  $('#trackEmail').value = order.customer.email;

  $('#confirmationBackdrop').hidden = false;
  document.body.classList.add('no-scroll');
  $('#confirmationClose').focus();
};

/* =========================================================
   Order tracking
   ========================================================= */

const trackStatusTone = (status) =>
  ['pending', 'processing', 'shipped', 'completed', 'cancelled'].includes(status)
    ? status
    : 'pending';

const handleTrack = async (event) => {
  event.preventDefault();

  const errorBox = $('#trackError');
  const result = $('#trackResult');
  const button = $('#trackSubmit');
  const orderNo = $('#trackOrderNo').value.trim();
  const email = $('#trackEmail').value.trim();

  errorBox.classList.remove('visible');
  errorBox.textContent = '';
  result.hidden = true;

  if (!orderNo || !email) {
    errorBox.textContent = 'Enter your order number and email address.';
    errorBox.classList.add('visible');
    return;
  }

  const originalLabel = button.innerHTML;
  button.disabled = true;
  button.innerHTML = 'Checking…';

  try {
    const response = await api.post('/store/track', { orderNo, email });
    const order = response.data;
    const itemCount = order.items.reduce(
      (total, item) => total + Number(item.quantity || 0),
      0
    );
    const lastUpdate = (order.statusHistory || []).slice(-1)[0];

    result.innerHTML = `
      <div class="track-result-head">
        <div>
          <strong>${escapeHTML(order.orderNo)}</strong>
          <span>Placed ${new Date(order.createdAt).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })}</span>
        </div>
        <span class="track-status ${trackStatusTone(order.status)}">${escapeHTML(order.status)}</span>
      </div>
      <ul class="track-lines">
        <li><span>Items</span><strong>${quantity(itemCount)}</strong></li>
        <li><span>Order total</span><strong>${money(order.total)}</strong></li>
        <li><span>Payment</span><strong>${escapeHTML(order.paymentStatus)}</strong></li>
        ${
          lastUpdate
            ? `<li><span>Latest update</span><strong>${escapeHTML(
                new Date(lastUpdate.changedAt).toLocaleString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })
              )}</strong></li>`
            : ''
        }
      </ul>
    `;
    result.hidden = false;
    writeStorage(LAST_ORDER_KEY, { orderNo: order.orderNo, email });
  } catch (error) {
    errorBox.textContent = error.message || 'No order was found with those details.';
    errorBox.classList.add('visible');
  } finally {
    button.disabled = false;
    button.innerHTML = originalLabel;
  }
};

/* =========================================================
   Event wiring & boot
   ========================================================= */

const bindCatalogue = () => {
  $('#categoryBar').addEventListener('click', (event) => {
    const chip = event.target.closest('[data-category]');
    if (!chip) return;
    state.category = chip.dataset.category;
    renderCategories();
    renderProducts();
  });

  const applySearch = (value) => {
    state.search = value;
    renderProducts();
  };

  $('#shopSearch').addEventListener('input', (event) => {
    $('#headerSearch').value = event.target.value;
    applySearch(event.target.value);
  });

  $('#headerSearch').addEventListener('input', (event) => {
    $('#shopSearch').value = event.target.value;
    applySearch(event.target.value);
    if (event.target.value.length === 1) {
      $('#shop').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  $('#shopSort').addEventListener('change', (event) => {
    state.sort = event.target.value;
    renderProducts();
  });

  $('#resetShopBtn').addEventListener('click', () => {
    state.search = '';
    state.category = 'All';
    state.sort = 'featured';
    $('#shopSearch').value = '';
    $('#headerSearch').value = '';
    $('#shopSort').value = 'featured';
    renderCategories();
    renderProducts();
  });

  $('#productGrid').addEventListener('click', (event) => {
    const button = event.target.closest('[data-add]');
    if (button) addToCart(button.dataset.add);
  });

  $('#drawerItems').addEventListener('click', (event) => {
    const minus = event.target.closest('[data-cart-minus]');
    if (minus) {
      changeQuantity(minus.dataset.cartMinus, -1);
      return;
    }

    const plus = event.target.closest('[data-cart-plus]');
    if (plus) {
      changeQuantity(plus.dataset.cartPlus, 1);
      return;
    }

    const remove = event.target.closest('[data-cart-remove]');
    if (remove) removeFromCart(remove.dataset.cartRemove);
  });
};

const bindCheckout = () => {
  $('#checkoutForm').addEventListener('submit', submitOrder);

  $$('.payment-option').forEach((option) => {
    option.addEventListener('click', () => {
      const input = $('input', option);
      input.checked = true;
      setPaymentMethod(input.value);
    });
  });

  $('#cardNumber').addEventListener('input', (event) => {
    const digits = event.target.value.replace(/\D/g, '').slice(0, 19);
    event.target.value = digits.replace(/(.{4})/g, '$1 ').trim();
  });

  $('#cardExpiry').addEventListener('input', (event) => {
    const digits = event.target.value.replace(/\D/g, '').slice(0, 4);
    event.target.value = digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
  });

  $('#cardCvv').addEventListener('input', (event) => {
    event.target.value = event.target.value.replace(/\D/g, '').slice(0, 4);
  });

  $('#trackForm').addEventListener('submit', handleTrack);

  $('#confirmationTrackLink').addEventListener('click', () => {
    closeConfirmation();
    setTimeout(() => {
      $('#track').scrollIntoView({ behavior: 'smooth' });
      $('#trackOrderNo').focus();
    }, 120);
  });
};

const boot = () => {
  state.cart = loadCart();
  setPaymentMethod('card');
  bindChrome();
  bindCatalogue();
  bindCheckout();

  const lastOrder = readStorage(LAST_ORDER_KEY, null);
  if (lastOrder?.orderNo) {
    $('#trackOrderNo').value = lastOrder.orderNo;
    $('#trackEmail').value = lastOrder.email || '';
  }

  renderCart();
  loadProducts();
};

boot();
