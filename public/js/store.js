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
  customer: null,
  pendingCheckout: false,
  meta: {
    freeShippingThreshold: 50,
    shippingFee: 5,
  },
  loading: true,
};

/* =========================================================
   Helpers
   ========================================================= */

const taka = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'BDT',
  currencyDisplay: 'narrowSymbol',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const money = (value) => taka.format(Number(value) || 0);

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
   Customer accounts
   ========================================================= */

const isCustomer = () => state.customer?.role === 'customer';

const initials = (value) =>
  String(value || '?')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
    .toUpperCase() || '?';

const renderAccount = () => {
  const customer = state.customer;
  const label = $('#accountButtonLabel');
  const avatar = $('#accountButtonAvatar');
  const menu = $('#accountMenu');

  if (!customer) {
    label.textContent = 'Sign in';
    avatar.innerHTML = `<svg class="icon"><use href="#i-user"></use></svg>`;
    avatar.classList.remove('has-user');
    menu.hidden = true;
    $('#accountButton').setAttribute('aria-expanded', 'false');
    return;
  }

  label.textContent = String(customer.name || customer.email || 'Account').split(' ')[0];
  avatar.textContent = initials(customer.name || customer.email);
  avatar.classList.add('has-user');
  $('#accountAvatar').textContent = initials(customer.name || customer.email);
  $('#accountName').textContent = customer.name || 'Customer';
  $('#accountEmail').textContent = customer.email || '';
};

const loadCustomer = async () => {
  try {
    const response = await api.get('/auth/me');
    state.customer = response.data?.role === 'customer' ? response.data : null;
  } catch {
    state.customer = null;
  }

  renderAccount();

  if (state.customer?.email) {
    const trackEmail = $('#trackEmail');
    if (trackEmail && !trackEmail.value) trackEmail.value = state.customer.email;
  }
};

const closeAccountMenu = () => {
  $('#accountMenu').hidden = true;
  $('#accountButton').setAttribute('aria-expanded', 'false');
};

const toggleAccountMenu = () => {
  if (!isCustomer()) {
    openCustomerAuth('login');
    return;
  }

  const menu = $('#accountMenu');
  const open = menu.hidden;
  menu.hidden = !open;
  $('#accountButton').setAttribute('aria-expanded', String(open));
};

const prefillCustomerFields = () => {
  const emailInput = $('#customerEmail');
  if (!emailInput) return;

  if (!state.customer) {
    emailInput.readOnly = false;
    emailInput.title = '';
    return;
  }

  emailInput.value = state.customer.email || '';
  emailInput.readOnly = true;
  emailInput.title = 'Orders are placed with your signed-in email address.';

  const saved = readStorage(CUSTOMER_KEY, null) || {};
  const fields = {
    '#customerName': state.customer.name || saved.name,
    '#customerPhone': state.customer.phone || saved.phone,
    '#customerAddress': state.customer.address || saved.address,
    '#customerCity': state.customer.city || saved.city,
    '#customerPostal': state.customer.postalCode || saved.postalCode,
  };

  Object.entries(fields).forEach(([selector, value]) => {
    const input = $(selector);
    if (input && !input.value && value) input.value = value;
  });
};

let pendingResetToken = '';

const clearCustomerResetToken = () => {
  pendingResetToken = '';
  if (window.location.search) {
    history.replaceState(null, '', window.location.pathname + window.location.hash);
  }
};

const showCustomerAuthError = (message) => {
  const box = $('#customerAuthError');
  box.textContent = message;
  box.classList.add('visible');
};

const clearCustomerAuthError = () => {
  const box = $('#customerAuthError');
  box.textContent = '';
  box.classList.remove('visible');
};

const showCustomerAuthSuccess = (element, message) => {
  element.textContent = message;
  element.classList.add('visible');
};

const setCustomerAuthTab = (tab = 'login') => {
  const panels = ['login', 'register', 'forgot', 'reset'];
  const active = panels.includes(tab) ? tab : 'login';

  $$('[data-customer-auth-tab]').forEach((button) => {
    const selected = button.dataset.customerAuthTab === active;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-selected', String(selected));
  });

  $('#customerLoginForm').hidden = active !== 'login';
  $('#customerRegisterForm').hidden = active !== 'register';
  $('#customerForgotForm').hidden = active !== 'forgot';
  $('#customerResetForm').hidden = active !== 'reset';

  const headings = {
    login: ['Welcome back', 'Sign in to place your order.'],
    register: ['Create your account', 'Sign up to check out and track your orders.'],
    forgot: ['Reset your password', 'We will create a secure, single-use reset link.'],
    reset: ['Choose a new password', 'Finish resetting access to your account.'],
  };
  const [title, subtitle] = headings[active];
  $('#customerAuthTitle').textContent = title;
  $('#customerAuthSubtitle').textContent = subtitle;

  clearCustomerAuthError();
  $('#customerResetSuccess').classList.remove('visible');
  $('#customerResetSuccess').textContent = '';
  $('#customerForgotDelivery').hidden = true;

  setTimeout(() => {
    if (active === 'login') $('#customerLoginEmail')?.focus();
    if (active === 'register') $('#customerRegisterName')?.focus();
    if (active === 'forgot') $('#customerForgotEmail')?.focus();
    if (active === 'reset') $('#customerResetPassword')?.focus();
  }, 60);
};

const openCustomerAuth = (tab = 'login', message = '') => {
  setCustomerAuthTab(tab);
  if (message) showCustomerAuthError(message);
  $('#customerAuthBackdrop').hidden = false;
  document.body.classList.add('no-scroll');
};

const closeCustomerAuth = () => {
  if ($('#customerAuthBackdrop').hidden) return;
  $('#customerAuthBackdrop').hidden = true;
  if ($('#myOrdersBackdrop').hidden && $('#checkoutBackdrop').hidden) {
    document.body.classList.remove('no-scroll');
  }
};

const finishCustomerAuth = (response) => {
  state.customer = response.data;
  renderAccount();
  closeCustomerAuth();
  showToast(response.message || 'You are signed in.');

  if (state.pendingCheckout && state.cart.size) {
    state.pendingCheckout = false;
    openCheckout();
  } else {
    state.pendingCheckout = false;
  }
};

const handleCustomerLogin = async (event) => {
  event.preventDefault();

  const form = event.currentTarget;
  const button = $('#customerLoginSubmit');
  const email = String(form.elements.namedItem('email').value || '').trim();
  const password = String(form.elements.namedItem('password').value || '');

  clearCustomerAuthError();

  if (!email || !password) {
    showCustomerAuthError('Enter your email and password.');
    return;
  }

  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Signing in…';

  try {
    const response = await api.post('/auth/customer/login', { email, password });
    form.reset();
    finishCustomerAuth(response);
  } catch (error) {
    showCustomerAuthError(error.message || 'Could not sign in.');
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
};

const handleCustomerRegister = async (event) => {
  event.preventDefault();

  const form = event.currentTarget;
  const button = $('#customerRegisterSubmit');
  const name = String(form.elements.namedItem('name').value || '').trim();
  const email = String(form.elements.namedItem('email').value || '').trim();
  const password = String(form.elements.namedItem('password').value || '');
  const confirmPassword = String(form.elements.namedItem('confirmPassword').value || '');

  clearCustomerAuthError();

  if (name.length < 2) {
    showCustomerAuthError('Please enter your full name.');
    return;
  }
  if (!email) {
    showCustomerAuthError('Please enter your email address.');
    return;
  }
  if (password.length < 8) {
    showCustomerAuthError('Password must be at least 8 characters long.');
    return;
  }
  if (password !== confirmPassword) {
    showCustomerAuthError('The two passwords do not match.');
    return;
  }

  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Creating account…';

  try {
    const response = await api.post('/auth/customer/register', { name, email, password });
    form.reset();
    finishCustomerAuth(response);
  } catch (error) {
    showCustomerAuthError(error.message || 'Could not create the account.');
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
};

const handleCustomerForgot = async (event) => {
  event.preventDefault();

  const form = event.currentTarget;
  const button = $('#customerForgotSubmit');
  const delivery = $('#customerForgotDelivery');
  const link = $('#customerForgotLinkOut');
  const email = String(form.elements.namedItem('email').value || '').trim();

  clearCustomerAuthError();
  delivery.hidden = true;
  link.removeAttribute('href');
  link.textContent = '';

  if (!email) {
    showCustomerAuthError('Enter the email address for your account.');
    return;
  }

  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Creating link…';

  try {
    const response = await api.post('/auth/forgot-password', {
      email,
      audience: 'customer',
    });
    showToast(response.message || 'Reset link created.', 'info');

    if (response.data?.resetUrl) {
      link.href = response.data.resetUrl;
      link.textContent = response.data.resetUrl;
      delivery.hidden = false;
    } else {
      showCustomerAuthError(
        'If that customer email exists, a reset link has been created.'
      );
    }
  } catch (error) {
    showCustomerAuthError(error.message || 'Could not create a reset link.');
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
};

const handleCustomerReset = async (event) => {
  event.preventDefault();

  const form = event.currentTarget;
  const button = $('#customerResetSubmit');
  const success = $('#customerResetSuccess');
  const password = String(form.elements.namedItem('password').value || '');
  const confirmPassword = String(form.elements.namedItem('confirmPassword').value || '');

  clearCustomerAuthError();
  success.classList.remove('visible');

  if (!pendingResetToken) {
    showCustomerAuthError('This reset link is missing or invalid. Request a new one.');
    return;
  }
  if (password.length < 8) {
    showCustomerAuthError('Password must be at least 8 characters long.');
    return;
  }
  if (password !== confirmPassword) {
    showCustomerAuthError('The two passwords do not match.');
    return;
  }

  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Resetting…';

  try {
    const response = await api.post('/auth/reset-password', {
      token: pendingResetToken,
      password,
    });
    form.reset();
    showCustomerAuthSuccess(
      success,
      response.message || 'Password reset. You can sign in now.'
    );
    showToast('Password reset. Sign in with your new password.');
    clearCustomerResetToken();
    setTimeout(() => setCustomerAuthTab('login'), 1400);
  } catch (error) {
    showCustomerAuthError(error.message || 'Could not reset the password.');
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
};

const handleCustomerSignOut = async () => {
  closeAccountMenu();

  try {
    await api.post('/auth/logout');
  } catch {
    // The local session is cleared even if the server call fails.
  }

  state.customer = null;
  state.pendingCheckout = false;
  renderAccount();
  const emailInput = $('#customerEmail');
  emailInput.readOnly = false;
  emailInput.value = '';
  showToast('You have been signed out.', 'info');
};

const closeMyOrders = () => {
  if ($('#myOrdersBackdrop').hidden) return;
  $('#myOrdersBackdrop').hidden = true;
  if ($('#customerAuthBackdrop').hidden && $('#checkoutBackdrop').hidden) {
    document.body.classList.remove('no-scroll');
  }
};

const orderStatusTone = (status) =>
  ['pending', 'processing', 'shipped', 'completed', 'cancelled'].includes(status)
    ? status
    : 'pending';

const openMyOrders = async () => {
  closeAccountMenu();

  if (!isCustomer()) {
    openCustomerAuth('login');
    return;
  }

  $('#myOrdersBackdrop').hidden = false;
  document.body.classList.add('no-scroll');
  $('#myOrdersList').innerHTML = '<p class="orders-empty">Loading your orders…</p>';

  try {
    const response = await api.get('/store/orders');
    const orders = Array.isArray(response.data) ? response.data : [];

    if (!orders.length) {
      $('#myOrdersList').innerHTML = `
        <div class="orders-empty">
          <span>${icon('receipt')}</span>
          <h3>No orders yet</h3>
          <p>Your next order will appear here.</p>
        </div>
      `;
      return;
    }

    $('#myOrdersList').innerHTML = orders
      .map((order) => {
        const itemCount = (order.items || []).reduce(
          (total, item) => total + Number(item.quantity || 0),
          0
        );
        return `
          <article class="order-card">
            <div class="order-card-head">
              <div>
                <strong>${escapeHTML(order.orderNo)}</strong>
                <span>${new Date(order.createdAt).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })} · ${quantity(itemCount)} item${itemCount === 1 ? '' : 's'}</span>
              </div>
              <span class="track-status ${orderStatusTone(order.status)}">${escapeHTML(
                order.status
              )}</span>
            </div>
            <div class="order-card-foot">
              <span>${money(order.total)} · ${escapeHTML(order.paymentStatus)}</span>
              <button class="link-button" type="button" data-track-order="${escapeHTML(
                order.orderNo
              )}">Track order</button>
            </div>
          </article>
        `;
      })
      .join('');
  } catch (error) {
    if (error.status === 401) {
      state.customer = null;
      renderAccount();
      closeMyOrders();
      openCustomerAuth('login', 'Your session expired. Please sign in again.');
      return;
    }
    $('#myOrdersList').innerHTML = `<p class="orders-empty">${escapeHTML(
      error.message || 'Could not load your orders.'
    )}</p>`;
  }
};

const openCustomerResetForm = (token) => {
  pendingResetToken = String(token || '');
  openCustomerAuth('reset');
  $('#customerResetForm').reset();
  $('#customerResetSuccess').classList.remove('visible');
};

const bindCustomerAuth = () => {
  $$('[data-customer-auth-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      clearCustomerResetToken();
      setCustomerAuthTab(button.dataset.customerAuthTab);
    });
  });

  $('#customerLoginForm').addEventListener('submit', handleCustomerLogin);
  $('#customerRegisterForm').addEventListener('submit', handleCustomerRegister);
  $('#customerForgotForm').addEventListener('submit', handleCustomerForgot);
  $('#customerResetForm').addEventListener('submit', handleCustomerReset);

  $('#customerForgotLink').addEventListener('click', () => {
    clearCustomerResetToken();
    const email = $('#customerLoginEmail').value.trim();
    setCustomerAuthTab('forgot');
    if (email) $('#customerForgotEmail').value = email;
  });

  $$('[data-customer-auth-back]').forEach((button) => {
    button.addEventListener('click', () => {
      clearCustomerResetToken();
      setCustomerAuthTab('login');
    });
  });

  $('#closeCustomerAuth').addEventListener('click', closeCustomerAuth);
  $('#customerAuthBackdrop').addEventListener('click', (event) => {
    if (event.target === event.currentTarget) closeCustomerAuth();
  });

  $('#accountButton').addEventListener('click', (event) => {
    event.stopPropagation();
    toggleAccountMenu();
  });
  $('#accountMenu').addEventListener('click', (event) => event.stopPropagation());
  document.addEventListener('click', closeAccountMenu);

  $('#accountSignOut').addEventListener('click', handleCustomerSignOut);
  $('#myOrdersButton').addEventListener('click', openMyOrders);

  $('#closeMyOrders').addEventListener('click', closeMyOrders);
  $('#myOrdersBackdrop').addEventListener('click', (event) => {
    if (event.target === event.currentTarget) closeMyOrders();
  });
  $('#myOrdersList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-track-order]');
    if (!button) return;
    closeMyOrders();
    $('#trackOrderNo').value = button.dataset.trackOrder;
    $('#trackEmail').value = state.customer?.email || $('#trackEmail').value;
    $('#track').scrollIntoView({ behavior: 'smooth' });
  });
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
      closeMyOrders();
      closeCustomerAuth();
      closeAccountMenu();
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

  if (!isCustomer()) {
    state.pendingCheckout = true;
    closeCart();
    openCustomerAuth('login', 'Sign in or create a customer account to place your order.');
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

  prefillCustomerFields();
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

  if (!isCustomer()) {
    state.pendingCheckout = true;
    closeCheckout();
    openCustomerAuth('login', 'Sign in or create a customer account to place your order.');
    return;
  }

  const lines = cartLines();
  if (!lines.length) {
    showCheckoutError('Your cart is empty. Add a product before placing an order.');
    return;
  }

  const value = (selector) => String($(selector).value || '').trim();
  const customer = {
    name: value('#customerName'),
    email: state.customer.email,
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
    button.disabled = false;
    button.innerHTML = originalLabel;

    if (error.status === 401) {
      state.customer = null;
      state.pendingCheckout = true;
      renderAccount();
      closeCheckout();
      openCustomerAuth('login', 'Your session expired. Please sign in to place your order.');
      return;
    }

    showCheckoutError(error.message || 'Could not place the order. Please try again.');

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

const boot = async () => {
  state.cart = loadCart();
  setPaymentMethod('card');
  bindChrome();
  bindCatalogue();
  bindCheckout();
  bindCustomerAuth();
  renderAccount();

  const lastOrder = readStorage(LAST_ORDER_KEY, null);
  if (lastOrder?.orderNo) {
    $('#trackOrderNo').value = lastOrder.orderNo;
    $('#trackEmail').value = lastOrder.email || '';
  }

  const resetToken = new URLSearchParams(window.location.search).get('resetToken');

  renderCart();
  await loadCustomer();

  if (resetToken) openCustomerResetForm(resetToken);

  loadProducts();
};

boot();
