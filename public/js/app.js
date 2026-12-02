import { api } from './api.js';
import {
  money,
  compactMoney,
  formatNumber,
  formatQuantity,
  round2,
  clamp,
  escapeHTML,
  icon,
  initials,
  todayKey,
  formatLongDate,
  formatDate,
  formatDateTime,
  formatTime,
  formatHour,
  weekdayShort,
  paymentMeta,
  productStatus,
  statusLabel,
  debounce,
  showToast,
  openModal,
  confirmAction,
  renderPagination,
  printHTML,
} from './utils.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const PAGE_META = {
  dashboard: {
    title: 'Dashboard',
    subtitle: 'A live overview of your shop today.',
  },
  pos: {
    title: 'Point of Sale',
    subtitle: 'Build a cart and complete a sale in seconds.',
  },
  products: {
    title: 'Products & Stock',
    subtitle: 'Manage your catalogue, pricing and inventory levels.',
  },
  sales: {
    title: 'Sales History',
    subtitle: 'Review completed bills, receipts and voided sales.',
  },
  reports: {
    title: 'Daily Report',
    subtitle: 'A printable summary of sales for any day.',
  },
  admin: {
    title: 'Admin Panel',
    subtitle: 'Manage team access, roles and system health.',
  },
  orders: {
    title: 'Online Orders',
    subtitle: 'Fulfil storefront orders, payments and deliveries.',
  },
  audit: {
    title: 'Audit Logs',
    subtitle: 'A permanent trail of sensitive actions across the system.',
  },
};

const state = {
  user: null,
  currentView: 'dashboard',
  dashboard: null,
  products: {
    items: [],
    pagination: { page: 1, pages: 1, total: 0, limit: 10 },
    meta: { categories: [], activeCount: 0, lowStockCount: 0, outOfStockCount: 0 },
    loading: false,
  },
  pos: {
    products: [],
    categories: ['All'],
    search: '',
    category: 'All',
    cart: [],
    customerName: '',
    discount: 0,
    taxRate: 0,
    paymentMethod: 'cash',
    loading: false,
  },
  sales: {
    items: [],
    pagination: { page: 1, pages: 1, total: 0, limit: 20 },
    filters: { search: '', date: '', paymentMethod: '' },
  },
  report: {
    date: todayKey(),
    data: null,
  },
  admin: {
    overview: null,
    users: [],
    loading: false,
  },
  orders: {
    items: [],
    pagination: { page: 1, pages: 1, total: 0, limit: 20 },
    filters: { search: '', status: '', paymentStatus: '' },
    summary: null,
    loading: false,
  },
  audit: {
    items: [],
    pagination: { page: 1, pages: 1, total: 0, limit: 25 },
    filters: { search: '', action: '', entityType: '' },
    meta: { actions: [], entityTypes: [] },
    loading: false,
  },
};

/* =========================================================
   Boot & routing
   ========================================================= */

let appBound = false;
let pendingView = '';

const isAdmin = () => state.user?.role === 'admin';
const canManage = () => ['admin', 'manager'].includes(state.user?.role);
const roleLabel = (role) =>
  ({ admin: 'Administrator', manager: 'Manager', cashier: 'Cashier' }[role] || role || 'Staff');
const roleDescription = (role) =>
  ({
    admin: 'Full access, including team management, online orders and audit logs.',
    manager: 'Can manage products, stock, sales and online orders.',
    cashier: 'Can sell products and view sales, reports and receipts.',
  }[role] || '');

const applyUserUI = () => {
  const user = state.user;
  if (!user) return;

  const avatar = initials(user.name || user.email || 'StockFlow');
  $('#userAvatar').textContent = avatar;
  $('#userDropdownAvatar').textContent = avatar;
  $('#userChipName').textContent = user.name;
  $('#userChipRole').textContent = roleLabel(user.role);
  $('#userDropdownName').textContent = user.name;
  $('#userDropdownEmail').textContent = user.email;

  const admin = isAdmin();
  const manage = canManage();
  $('#adminNavLabel').hidden = !admin;
  $('#adminNavLink').hidden = !admin;
  $('#adminMenuBtn').hidden = !admin;
  $('#auditNavLink').hidden = !admin;
  $('#storeNavLabel').hidden = !manage;
  $('#ordersNavLink').hidden = !manage;
  $('#addProductBtn').hidden = !manage;

  document.body.dataset.role = user.role;
};

const bindApp = () => {
  const now = new Date();
  $('#todayChip').textContent = now.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  $('#reportDate').value = todayKey();

  bindShell();
  bindProductControls();
  bindPosControls();
  bindSalesControls();
  bindReportControls();
  bindAdminControls();
  bindOrderControls();
  bindAuditControls();
  bindDelegatedActions();

  window.addEventListener('hashchange', handleRoute);
};

const enterApp = (view) => {
  $('#authScreen').hidden = true;
  $('#app').hidden = false;
  applyUserUI();

  if (!appBound) {
    bindApp();
    appBound = true;
  }

  if (view) {
    history.replaceState(null, '', `#${view}`);
  } else {
    const hash = window.location.hash.replace(/^#/, '');
    if (!PAGE_META[hash]) history.replaceState(null, '', '#dashboard');
  }

  handleRoute();
};

const showAuthScreen = (message = '') => {
  state.user = null;
  $('#app').hidden = true;
  $('#authScreen').hidden = false;
  $('#userDropdown').hidden = true;
  $('#userMenu').classList.remove('open');
  $('#userMenuBtn').setAttribute('aria-expanded', 'false');
  document.title = 'Sign in · StockFlow POS';
  setAuthTab('login');

  if (window.location.hash) {
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }

  if (message) showToast(message, 'info');
  setTimeout(() => $('#loginEmail')?.focus(), 60);
};

const boot = async () => {
  bindAuthControls();

  const requestedHash = window.location.hash.replace(/^#/, '');
  if (PAGE_META[requestedHash]) pendingView = requestedHash;

  window.addEventListener('stockflow:unauthorized', () => {
    if (state.user) {
      if (PAGE_META[state.currentView] && state.currentView !== 'dashboard') {
        pendingView = state.currentView;
      }
      showAuthScreen('Your session has expired. Please sign in again.');
    }
  });

  const resetToken = new URLSearchParams(window.location.search).get('resetToken');
  if (resetToken) {
    showAuthScreen();
    openResetForm(resetToken);
    return;
  }

  try {
    const response = await api.get('/auth/me');

    if (!['admin', 'manager', 'cashier'].includes(response.data?.role)) {
      showAuthScreen(
        'Customer accounts cannot open the staff dashboard. Please use the storefront to shop.'
      );
      return;
    }

    state.user = response.data;
    enterApp();
  } catch {
    const prompt =
      pendingView === 'admin'
        ? 'Sign in as an administrator to open the Admin panel.'
        : pendingView === 'audit'
          ? 'Sign in as an administrator to view audit logs.'
          : pendingView === 'orders'
            ? 'Sign in as an administrator or manager to manage online orders.'
            : '';
    showAuthScreen(prompt);
  }
};

const handleRoute = () => {
  const hash = window.location.hash.replace(/^#/, '');
  const requested = PAGE_META[hash] ? hash : 'dashboard';
  let view = requested;
  let deniedMessage = '';

  if (view === 'admin' && !isAdmin()) {
    view = 'dashboard';
    deniedMessage = 'The Admin panel is restricted to administrators.';
  }
  if (view === 'audit' && !isAdmin()) {
    view = 'dashboard';
    deniedMessage = 'Audit logs are restricted to administrators.';
  }
  if (view === 'orders' && !canManage()) {
    view = 'dashboard';
    deniedMessage = 'Online orders are restricted to administrators and managers.';
  }

  if (!PAGE_META[hash] || view !== hash) {
    history.replaceState(null, '', `#${view}`);
  }

  state.currentView = view;
  closeSidebar();

  if (deniedMessage && state.user) {
    showToast(deniedMessage, 'error');
  }

  $$('.view').forEach((section) => {
    section.hidden = section.dataset.view !== view;
  });

  $$('.nav-link').forEach((link) => {
    link.classList.toggle('active', link.dataset.nav === view);
  });

  $('#pageTitle').textContent = PAGE_META[view].title;
  $('#pageSubtitle').textContent = PAGE_META[view].subtitle;
  document.title = `${PAGE_META[view].title} · StockFlow POS`;
  window.scrollTo({ top: 0 });

  if (view === 'dashboard') loadDashboard();
  if (view === 'products') loadProducts(1);
  if (view === 'pos') loadPosProducts();
  if (view === 'sales') loadSales(1);
  if (view === 'reports') loadReport(state.report.date || todayKey());
  if (view === 'orders') loadOrders(1);
  if (view === 'audit') loadAuditLogs(1);
  if (view === 'admin') loadAdminPanel();
};

const navigateTo = (view) => {
  if (state.currentView === view) {
    handleRoute();
  } else {
    window.location.hash = view;
  }
};

const closeSidebar = () => {
  $('#sidebar').classList.remove('open');
  $('#sidebarOverlay').classList.remove('open');
};

const bindShell = () => {
  $('#menuBtn').addEventListener('click', () => {
    $('#sidebar').classList.add('open');
    $('#sidebarOverlay').classList.add('open');
  });

  $('#sidebarOverlay').addEventListener('click', closeSidebar);

  $('#quickSaleBtn').addEventListener('click', () => navigateTo('pos'));

  $('#reviewStockBtn').addEventListener('click', goToLowStock);

  $('#userMenuBtn').addEventListener('click', (event) => {
    event.stopPropagation();
    toggleUserMenu();
  });

  $('#userDropdown').addEventListener('click', (event) => event.stopPropagation());

  document.addEventListener('click', closeUserMenu);

  $('#profileBtn').addEventListener('click', () => {
    closeUserMenu();
    openProfileModal();
  });

  $('#adminMenuBtn').addEventListener('click', () => {
    closeUserMenu();
    navigateTo('admin');
  });

  $('#logoutBtn').addEventListener('click', () => {
    closeUserMenu();
    handleLogout();
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeSidebar();
      closeUserMenu();
    }
  });
};

const toggleUserMenu = () => {
  const menu = $('#userMenu');
  const open = !menu.classList.contains('open');
  menu.classList.toggle('open', open);
  $('#userDropdown').hidden = !open;
  $('#userMenuBtn').setAttribute('aria-expanded', String(open));
};

const closeUserMenu = () => {
  $('#userMenu')?.classList.remove('open');
  if ($('#userDropdown')) $('#userDropdown').hidden = true;
  $('#userMenuBtn')?.setAttribute('aria-expanded', 'false');
};

const handleLogout = async () => {
  const confirmed = await confirmAction({
    title: 'Sign out?',
    message: 'You will need to sign in again to use StockFlow.',
    confirmLabel: 'Sign out',
    iconName: 'logout',
  });
  if (!confirmed) return;

  try {
    await api.post('/auth/logout');
  } catch {
    // The local session is cleared even if the server call fails.
  }

  pendingView = '';
  showAuthScreen('You have been signed out.');
};

/* =========================================================
   Authentication screen
   ========================================================= */

const setAuthTab = (tab = 'login') => {
  const panels = ['login', 'register', 'forgot', 'reset'];
  const active = panels.includes(tab) ? tab : 'login';
  const isLogin = active === 'login';
  const isRegister = active === 'register';

  $$('[data-auth-tab]').forEach((button) => {
    const selected = button.dataset.authTab === active;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-selected', String(selected));
  });

  $('#loginForm').hidden = active !== 'login';
  $('#registerForm').hidden = active !== 'register';
  $('#forgotForm').hidden = active !== 'forgot';
  $('#resetForm').hidden = active !== 'reset';

  const headings = {
    login: ['Staff sign in', 'Sign in to your StockFlow workspace.'],
    register: [
      'Create the admin account',
      'Use the admin email and password configured in .env.',
    ],
    forgot: ['Reset your password', 'We will create a secure, single-use reset link.'],
    reset: ['Choose a new password', 'Finish resetting access to your account.'],
  };
  const [title, subtitle] = headings[active];
  $('#authTitle').textContent = title;
  $('#authSubtitle').textContent = subtitle;

  ['#loginError', '#registerError', '#forgotError', '#resetError'].forEach((selector) =>
    hideFormError($(selector))
  );

  setTimeout(() => {
    if (isLogin) $('#loginEmail')?.focus();
    if (isRegister) $('#registerName')?.focus();
    if (active === 'forgot') $('#forgotEmail')?.focus();
    if (active === 'reset') $('#resetPassword')?.focus();
  }, 50);
};

const bindAuthControls = () => {
  $$('[data-auth-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      clearResetToken();
      setAuthTab(button.dataset.authTab);
    });
  });

  $('#loginForm').addEventListener('submit', handleLogin);
  $('#registerForm').addEventListener('submit', handleRegister);
  $('#forgotForm').addEventListener('submit', handleForgotPassword);
  $('#resetForm').addEventListener('submit', handleResetPassword);

  $('#forgotLink').addEventListener('click', () => {
    const email = $('#loginEmail').value.trim();
    setAuthTab('forgot');
    if (email) $('#forgotEmail').value = email;
    $('#forgotDelivery').hidden = true;
  });

  $$('[data-auth-back]').forEach((button) => {
    button.addEventListener('click', () => {
      clearResetToken();
      setAuthTab('login');
    });
  });
};

const handleLogin = async (event) => {
  event.preventDefault();

  const form = event.currentTarget;
  const errorBox = $('#loginError');
  const button = $('#loginSubmit');
  const email = String(form.elements.namedItem('email').value || '').trim();
  const password = String(form.elements.namedItem('password').value || '');

  hideFormError(errorBox);

  if (!email || !password) {
    showFormError(errorBox, 'Enter your email and password.');
    return;
  }

  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Signing in…';

  try {
    const response = await api.post('/auth/admin/login', { email, password });
    form.reset();
    button.disabled = false;
    button.textContent = originalLabel;
    state.user = response.data;
    showToast(response.message || 'Signed in.');
    const target = pendingView || 'dashboard';
    pendingView = '';
    enterApp(target);
  } catch (error) {
    button.disabled = false;
    button.textContent = originalLabel;
    showFormError(errorBox, error.message || 'Could not sign in.');
  }
};

const handleRegister = async (event) => {
  event.preventDefault();

  const form = event.currentTarget;
  const errorBox = $('#registerError');
  const button = $('#registerSubmit');
  const name = String(form.elements.namedItem('name').value || '').trim();
  const email = String(form.elements.namedItem('email').value || '').trim();
  const password = String(form.elements.namedItem('password').value || '');
  const confirmPassword = String(form.elements.namedItem('confirmPassword').value || '');
  const adminPassword = String(
    form.elements.namedItem('adminPassword')?.value || ''
  );

  hideFormError(errorBox);

  if (name.length < 2) {
    showFormError(errorBox, 'Please enter your full name.');
    return;
  }
  if (!email) {
    showFormError(errorBox, 'Please enter the administrator email from .env.');
    return;
  }
  if (password.length < 8) {
    showFormError(errorBox, 'Password must be at least 8 characters long.');
    return;
  }
  if (password !== confirmPassword) {
    showFormError(errorBox, 'The two passwords do not match.');
    return;
  }
  if (!adminPassword) {
    showFormError(errorBox, 'Enter the administrator password from .env.');
    return;
  }

  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Creating admin account…';

  try {
    const response = await api.post('/auth/admin/register', {
      name,
      email,
      password,
      adminPassword,
    });
    form.reset();
    button.disabled = false;
    button.textContent = originalLabel;
    state.user = response.data;
    showToast(response.message || 'Account created.');
    const target = pendingView || 'dashboard';
    pendingView = '';
    enterApp(target);
  } catch (error) {
    button.disabled = false;
    button.textContent = originalLabel;
    showFormError(errorBox, error.message || 'Could not create the account.');
  }
};

let pendingResetToken = '';

const clearResetToken = () => {
  pendingResetToken = '';
  if (window.location.search) {
    history.replaceState(null, '', window.location.pathname);
  }
};

const openResetForm = (token) => {
  pendingResetToken = String(token || '');
  setAuthTab('reset');
  $('#resetForm').reset();
  hideFormError($('#resetError'));
  hideFormSuccess($('#resetSuccess'));
};

const handleForgotPassword = async (event) => {
  event.preventDefault();

  const form = event.currentTarget;
  const errorBox = $('#forgotError');
  const button = $('#forgotSubmit');
  const delivery = $('#forgotDelivery');
  const link = $('#forgotLinkOut');
  const email = String(form.elements.namedItem('email').value || '').trim();

  hideFormError(errorBox);
  delivery.hidden = true;
  link.removeAttribute('href');
  link.textContent = '';

  if (!email) {
    showFormError(errorBox, 'Enter the email address for your account.');
    return;
  }

  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Creating link…';

  try {
    const response = await api.post('/auth/forgot-password', { email });
    showToast(response.message || 'Reset link created.', 'info');

    if (response.data?.resetUrl) {
      link.href = response.data.resetUrl;
      link.textContent = response.data.resetUrl;
      delivery.hidden = false;
      link.focus();
    } else {
      showFormError(
        errorBox,
        'If that email exists, a reset link has been created. Ask an administrator for help if you do not receive one.'
      );
    }
  } catch (error) {
    showFormError(errorBox, error.message || 'Could not create a reset link.');
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
};

const handleResetPassword = async (event) => {
  event.preventDefault();

  const form = event.currentTarget;
  const errorBox = $('#resetError');
  const successBox = $('#resetSuccess');
  const button = $('#resetSubmit');
  const password = String(form.elements.namedItem('password').value || '');
  const confirmPassword = String(form.elements.namedItem('confirmPassword').value || '');

  hideFormError(errorBox);
  hideFormSuccess(successBox);

  if (!pendingResetToken) {
    showFormError(errorBox, 'This reset link is missing or invalid. Request a new one.');
    return;
  }
  if (password.length < 8) {
    showFormError(errorBox, 'Password must be at least 8 characters long.');
    return;
  }
  if (password !== confirmPassword) {
    showFormError(errorBox, 'The two passwords do not match.');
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
    showFormSuccess(successBox, response.message || 'Password reset. You can sign in now.');
    showToast('Password reset. Sign in with your new password.');
    pendingResetToken = '';
    history.replaceState(null, '', window.location.pathname);
    setTimeout(() => setAuthTab('login'), 1400);
  } catch (error) {
    showFormError(errorBox, error.message || 'Could not reset the password.');
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
};

const goToLowStock = () => {
  $('#productStockFilter').value = 'low';
  $('#productCategory').value = 'All';
  $('#showArchived').checked = false;
  if (state.currentView === 'products') {
    loadProducts(1);
  } else {
    navigateTo('products');
  }
};

/* =========================================================
   Dashboard
   ========================================================= */

const dashboardSkeleton = () => `
  <div class="skeleton-grid">
    <div class="skeleton skeleton-card"></div>
    <div class="skeleton skeleton-card"></div>
    <div class="skeleton skeleton-card"></div>
    <div class="skeleton skeleton-card"></div>
  </div>
  <div class="dashboard-grid">
    <div class="skeleton skeleton-panel"></div>
    <div class="skeleton skeleton-panel"></div>
  </div>
`;

const loadDashboard = async () => {
  const container = $('#dashboardContent');
  container.innerHTML = dashboardSkeleton();

  try {
    const response = await api.get('/reports/summary');
    if (state.currentView !== 'dashboard') return;
    state.dashboard = response.data;
    renderDashboard(response.data);
    updateSidebarAlert(response.data.stats);
  } catch (error) {
    if (state.currentView !== 'dashboard') return;
    renderLoadError(
      container,
      error.message || 'Could not load the dashboard.',
      loadDashboard
    );
  }
};

const renderDashboard = (data) => {
  const { stats, week, recentSales, lowStockProducts } = data;
  const change = Number(stats.revenueChangePct) || 0;
  const trendClass = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
  const trendText = `${change > 0 ? '+' : ''}${formatNumber(change)}%`;
  const maxRevenue = Math.max(...week.map((day) => day.revenue), 1);
  const currentKey = todayKey();

  const weekBars = week
    .map((day) => {
      const height = day.revenue > 0 ? Math.max(4, (day.revenue / maxRevenue) * 100) : 2;
      const isToday = day.date === currentKey;
      return `
        <div class="chart-bar-col" title="${escapeHTML(
          `${formatDate(`${day.date}T12:00:00`)} — ${money(day.revenue)} from ${day.orders} orders`
        )}">
          <span class="chart-value">${escapeHTML(compactMoney(day.revenue))}</span>
          <div class="chart-track">
            <div class="chart-fill ${isToday ? 'today' : ''}" style="height:${height}%"></div>
          </div>
          <span class="chart-label ${isToday ? 'today' : ''}">${weekdayShort(day.date)}</span>
        </div>
      `;
    })
    .join('');

  const lowStockRows = lowStockProducts.length
    ? lowStockProducts
        .map((product) => {
          const status = productStatus(product);
          return `
            <div class="low-stock-item">
              <div class="product-avatar ${status === 'out' ? 'rose' : 'amber'}">
                ${escapeHTML(initials(product.name))}
              </div>
              <div class="low-stock-info">
                <strong title="${escapeHTML(product.name)}">${escapeHTML(product.name)}</strong>
                <span>${escapeHTML(product.sku)} · ${escapeHTML(product.category)}</span>
              </div>
              <span class="stock-mini ${status === 'out' ? 'out' : ''}">
                ${formatQuantity(product.stock)} ${escapeHTML(product.unit)}
              </span>
            </div>
          `;
        })
        .join('')
    : `
      <div class="empty-state" style="padding:32px 20px">
        <div class="empty-icon">${icon('check')}</div>
        <h3>All stock looks healthy</h3>
        <p>No products are below their reorder point.</p>
      </div>
    `;

  const recentRows = recentSales.length
    ? recentSales
        .map((sale) => {
          const items = (sale.items || []).reduce(
            (total, item) => total + Number(item.quantity || 0),
            0
          );
          const payment = paymentMeta(sale.paymentMethod);
          return `
            <tr>
              <td>
                <div class="cell-mono cell-title">${escapeHTML(sale.invoiceNo)}</div>
                <div class="cell-sub">${escapeHTML(formatTime(sale.createdAt))}</div>
              </td>
              <td>
                <div class="cell-title">${escapeHTML(sale.customerName)}</div>
                <div class="cell-sub">${formatQuantity(items)} item${items === 1 ? '' : 's'}</div>
              </td>
              <td>
                <span class="payment-badge">${icon(payment.icon)}${escapeHTML(payment.label)}</span>
              </td>
              <td><strong>${money(sale.total)}</strong></td>
              <td class="align-right">
                <button class="row-action" type="button" data-view-sale="${sale._id}" title="View receipt">
                  ${icon('receipt')}
                </button>
              </td>
            </tr>
          `;
        })
        .join('')
    : `
      <tr>
        <td colspan="5">
          <div class="empty-state" style="padding:36px 20px">
            <div class="empty-icon">${icon('receipt')}</div>
            <h3>No sales yet</h3>
            <p>Complete your first sale from the Point of Sale screen.</p>
          </div>
        </td>
      </tr>
    `;

  $('#dashboardContent').innerHTML = `
    <div class="stat-grid">
      <article class="stat-card tone-teal">
        <div class="stat-top">
          <span class="stat-icon">${icon('cash')}</span>
          <span class="trend ${trendClass}">${icon('trend')}${trendText}</span>
        </div>
        <span class="stat-label">Today's revenue</span>
        <strong class="stat-value">${money(stats.todayRevenue)}</strong>
        <span class="stat-sub">${money(stats.yesterdayRevenue)} yesterday</span>
      </article>

      <article class="stat-card tone-blue">
        <div class="stat-top">
          <span class="stat-icon">${icon('receipt')}</span>
        </div>
        <span class="stat-label">Sales today</span>
        <strong class="stat-value">${formatNumber(stats.todayOrders)}</strong>
        <span class="stat-sub">${formatQuantity(stats.todayItems)} items sold</span>
      </article>

      <article class="stat-card tone-amber">
        <div class="stat-top">
          <span class="stat-icon">${icon('alert')}</span>
          <span class="trend ${stats.lowStock + stats.outOfStock > 0 ? 'down' : 'up'}">
            ${stats.lowStock + stats.outOfStock > 0 ? 'Action' : 'Healthy'}
          </span>
        </div>
        <span class="stat-label">Low stock</span>
        <strong class="stat-value">${formatNumber(stats.lowStock)}</strong>
        <span class="stat-sub">${formatNumber(stats.outOfStock)} out of stock</span>
      </article>

      <article class="stat-card tone-rose">
        <div class="stat-top">
          <span class="stat-icon">${icon('package')}</span>
        </div>
        <span class="stat-label">Inventory value</span>
        <strong class="stat-value">${money(stats.inventoryValue)}</strong>
        <span class="stat-sub">${formatNumber(stats.totalProducts)} active products</span>
      </article>
    </div>

    <div class="dashboard-grid">
      <section class="panel chart-card">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">Revenue, last 7 days</h2>
            <p class="panel-sub">Completed sales only</p>
          </div>
          <button class="link-btn" type="button" data-go-view="reports">
            Full report ${icon('arrow-right')}
          </button>
        </div>
        <div class="weekly-chart">${weekBars}</div>
        <div class="chart-legend">
          <span class="legend-item"><span class="legend-dot"></span> Revenue</span>
          <span class="legend-item"><span class="legend-dot accent"></span> Today</span>
        </div>
      </section>

      <section class="panel low-stock-card">
        <div class="panel-head">
          <div>
            <h2 class="panel-title">Needs restocking</h2>
            <p class="panel-sub">Products at or below reorder point</p>
          </div>
          <button class="link-btn" type="button" id="dashboardStockLink">
            Manage ${icon('arrow-right')}
          </button>
        </div>
        <div class="low-stock-list">${lowStockRows}</div>
      </section>
    </div>

    <section class="panel recent-panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Recent sales</h2>
          <p class="panel-sub">The latest completed transactions</p>
        </div>
        <button class="link-btn" type="button" data-go-view="sales">
          View all ${icon('arrow-right')}
        </button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Customer</th>
              <th>Payment</th>
              <th>Total</th>
              <th class="align-right">Receipt</th>
            </tr>
          </thead>
          <tbody>${recentRows}</tbody>
        </table>
      </div>
    </section>
  `;

  $('#dashboardStockLink')?.addEventListener('click', goToLowStock);
};

const updateSidebarAlert = (stats) => {
  const low = Number(stats?.lowStock || 0);
  const out = Number(stats?.outOfStock || 0);
  const total = low + out;

  $('#sidebarAlertTitle').textContent = total > 0 ? 'Restock needed' : 'Stock health';
  $('#sidebarAlertText').textContent =
    total > 0
      ? `${low} low stock${out ? ` · ${out} out of stock` : ''}. Review your inventory.`
      : 'All products are above their reorder points.';
};

/* =========================================================
   Products
   ========================================================= */

const bindProductControls = () => {
  $('#addProductBtn').addEventListener('click', () => openProductModal());

  $('#productSearch').addEventListener(
    'input',
    debounce(() => loadProducts(1), 320)
  );

  $('#productCategory').addEventListener('change', () => loadProducts(1));
  $('#productStockFilter').addEventListener('change', () => loadProducts(1));
  $('#showArchived').addEventListener('change', () => loadProducts(1));
};

const loadProducts = async (page = 1) => {
  const params = {
    page,
    limit: 10,
    search: $('#productSearch').value.trim(),
    category: $('#productCategory').value,
    stockStatus:
      $('#productStockFilter').value === 'all' ? '' : $('#productStockFilter').value,
    includeInactive: $('#showArchived').checked ? 'true' : '',
  };

  const tbody = $('#productsTableBody');
  $('#view-products .table-wrap').style.display = '';
  tbody.innerHTML = `
    <tr>
      <td colspan="6">
        <div class="table-loading">Loading products…</div>
      </td>
    </tr>
  `;
  $('#productsEmpty').hidden = true;

  try {
    const response = await api.get('/products', params);
    if (state.currentView !== 'products') return;

    if (
      response.data.length === 0 &&
      response.pagination.page > 1 &&
      response.pagination.total > 0
    ) {
      loadProducts(response.pagination.page - 1);
      return;
    }

    state.products.items = response.data;
    state.products.pagination = response.pagination;
    state.products.meta = response.meta;
    updateProductCategoryOptions(response.meta.categories);
    updateSidebarAlert({
      lowStock: response.meta.lowStockCount,
      outOfStock: response.meta.outOfStockCount,
    });
    renderProducts();
  } catch (error) {
    if (state.currentView !== 'products') return;
    $('#view-products .table-wrap').style.display = '';
    tbody.innerHTML = `
      <tr>
        <td colspan="6">
          <div class="error-state" style="min-height:220px;border:0">
            <div class="empty-icon">${icon('alert')}</div>
            <h3>Could not load products</h3>
            <p>${escapeHTML(error.message || 'Please try again.')}</p>
            <button class="btn btn-primary" type="button" data-retry-products>Try again</button>
          </div>
        </td>
      </tr>
    `;
    $('#productsPagination').innerHTML = '';
    $('#productsResultCount').textContent = '';
  }
};

const updateProductCategoryOptions = (categories) => {
  const select = $('#productCategory');
  const current = select.value || 'All';
  select.innerHTML = `
    <option value="All">All categories</option>
    ${categories
      .map(
        (category) =>
          `<option value="${escapeHTML(category)}">${escapeHTML(category)}</option>`
      )
      .join('')}
  `;
  if ([...select.options].some((option) => option.value === current)) {
    select.value = current;
  }
};

const renderProducts = () => {
  const { items, pagination, meta } = state.products;
  const tbody = $('#productsTableBody');
  const empty = $('#productsEmpty');
  const tableWrap = $('#view-products .table-wrap');

  $('#productStatsStrip').innerHTML = `
    <span class="mini-stat"><span class="dot"></span><strong>${formatNumber(
      meta.activeCount
    )}</strong> active products</span>
    <span class="mini-stat"><span class="dot amber"></span><strong>${formatNumber(
      meta.lowStockCount
    )}</strong> low stock</span>
    <span class="mini-stat"><span class="dot rose"></span><strong>${formatNumber(
      meta.outOfStockCount
    )}</strong> out of stock</span>
    <span class="mini-stat"><strong>${formatNumber(
      meta.categories.length
    )}</strong> categories</span>
  `;

  if (!items.length) {
    tbody.innerHTML = '';
    tableWrap.style.display = 'none';
    empty.hidden = false;
    $('#productsResultCount').textContent = 'No products found';
    $('#productsPagination').innerHTML = '';
    return;
  }

  tableWrap.style.display = '';
  empty.hidden = true;

  tbody.innerHTML = items
    .map((product) => {
      const status = productStatus(product);
      const manage = canManage();
      const cap = Math.max(Number(product.lowStockThreshold) * 3, Number(product.stock), 1);
      const percent = clamp((Number(product.stock) / cap) * 100, 0, 100);
      return `
        <tr>
          <td>
            <div class="cell-main">
              <div class="product-avatar ${
                status === 'out' ? 'rose' : status === 'low' ? 'amber' : ''
              }">${escapeHTML(initials(product.name))}</div>
              <div>
                <div class="cell-title">${escapeHTML(product.name)}</div>
                <div class="cell-sub cell-mono">${escapeHTML(product.sku)} · ${escapeHTML(
                  product.unit
                )}</div>
              </div>
            </div>
          </td>
          <td>
            <span class="category-badge">${escapeHTML(product.category)}</span>
            ${product.isActive ? '' : '<div class="cell-sub">Archived</div>'}
          </td>
          <td>
            <strong>${money(product.price)}</strong>
            <div class="cell-sub">Cost ${money(product.cost)}</div>
          </td>
          <td>
            <div class="stock-cell">
              <div class="stock-cell-top">
                <strong>${formatQuantity(product.stock)} ${escapeHTML(product.unit)}</strong>
                <span>min ${formatQuantity(product.lowStockThreshold)}</span>
              </div>
              <div class="stock-meter">
                <div class="stock-meter-fill ${status}" style="width:${percent}%"></div>
              </div>
            </div>
          </td>
          <td>
            <span class="status-badge ${status}">${statusLabel(status)}</span>
          </td>
          <td>
            <div class="row-actions">
              ${
                manage
                  ? `
                    <button class="row-action" type="button" data-edit-product="${product._id}" title="Edit product">
                      ${icon('edit')}
                    </button>
                    <button class="row-action" type="button" data-adjust-stock="${product._id}" title="Adjust stock">
                      ${icon('package')}
                    </button>
                    ${
                      product.isActive
                        ? `<button class="row-action danger" type="button" data-archive-product="${product._id}" title="Archive product">
                            ${icon('archive')}
                          </button>`
                        : `<button class="row-action" type="button" data-restore-product="${product._id}" title="Restore product">
                            ${icon('restore')}
                          </button>`
                    }
                  `
                  : '<span class="cell-sub">View only</span>'
              }
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  const from = (pagination.page - 1) * pagination.limit + 1;
  const to = Math.min(pagination.page * pagination.limit, pagination.total);
  $('#productsResultCount').textContent = `Showing ${from}–${to} of ${pagination.total} products`;
  $('#productsPagination').innerHTML = renderPagination(pagination, 'products');
};

const openProductModal = (product = null) => {
  const isEdit = Boolean(product);
  const categories = state.products.meta.categories || [];
  const title = isEdit ? 'Edit product' : 'Add a new product';

  const body = `
    <div class="form-error" id="productFormError"></div>
    <form id="productForm" class="form-grid">
      <div class="form-field full">
        <label for="productName">Product name <span class="req">*</span></label>
        <input class="input" id="productName" name="name" maxlength="120"
          value="${escapeHTML(product?.name || '')}" placeholder="e.g. Arabica Coffee Beans 1kg" required />
      </div>

      <div class="form-field">
        <label for="productSku">SKU <span class="req">*</span></label>
        <input class="input" id="productSku" name="sku" maxlength="40"
          value="${escapeHTML(product?.sku || '')}" placeholder="e.g. BEV-001" required />
      </div>

      <div class="form-field">
        <label for="productCategoryInput">Category</label>
        <input class="input" id="productCategoryInput" name="category" list="categoryOptions"
          maxlength="60" value="${escapeHTML(product?.category || 'General')}" placeholder="General" />
        <datalist id="categoryOptions">
          ${categories
            .map((category) => `<option value="${escapeHTML(category)}"></option>`)
            .join('')}
        </datalist>
      </div>

      <div class="form-field">
        <label for="productUnit">Unit</label>
        <select class="select" id="productUnit" name="unit">
          ${['pcs', 'kg', 'g', 'ltr', 'ml', 'pack', 'box']
            .map(
              (unit) =>
                `<option value="${unit}" ${
                  (product?.unit || 'pcs') === unit ? 'selected' : ''
                }>${unit}</option>`
            )
            .join('')}
        </select>
      </div>

      <div class="form-field">
        <label for="productPrice">Selling price <span class="req">*</span></label>
        <input class="input" id="productPrice" name="price" type="number" min="0" step="0.01"
          value="${product ? product.price : ''}" placeholder="0.00" required />
      </div>

      <div class="form-field">
        <label for="productCost">Cost price</label>
        <input class="input" id="productCost" name="cost" type="number" min="0" step="0.01"
          value="${product ? product.cost : 0}" placeholder="0.00" />
      </div>

      <div class="form-field">
        <label for="productLowStock">Low-stock threshold</label>
        <input class="input" id="productLowStock" name="lowStockThreshold" type="number" min="0"
          step="1" value="${product ? product.lowStockThreshold : 5}" />
      </div>

      ${
        isEdit
          ? ''
          : `<div class="form-field">
              <label for="productStock">Opening stock</label>
              <input class="input" id="productStock" name="stock" type="number" min="0" step="0.001"
                value="0" placeholder="0" />
            </div>`
      }

      <div class="form-field full">
        <label for="productDescription">Description</label>
        <textarea class="input" id="productDescription" name="description" maxlength="500"
          placeholder="Optional product details…">${escapeHTML(product?.description || '')}</textarea>
      </div>

      ${
        isEdit
          ? '<p class="field-hint full">Need to change stock? Use the Adjust stock action from the product table.</p>'
          : ''
      }
    </form>
  `;

  const footer = `
    <button class="btn btn-secondary" type="button" data-close-modal>Cancel</button>
    <button class="btn btn-primary" type="submit" form="productForm" data-product-submit>
      ${isEdit ? 'Save changes' : 'Create product'}
    </button>
  `;

  openModal({
    title,
    subtitle: isEdit ? 'Update catalogue details and pricing.' : 'Add a product to your inventory.',
    body,
    footer,
    onMount: (modal, close) => {
      const form = $('#productForm', modal);
      const errorBox = $('#productFormError', modal);
      const submitButton = $('[data-product-submit]', modal);
      const originalButton = submitButton.innerHTML;

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        hideFormError(errorBox);

        const value = (name) => String(form.elements.namedItem(name)?.value ?? '').trim();
        const name = value('name');
        const sku = value('sku').toUpperCase();
        const price = Number(value('price'));

        if (!name || !sku) {
          showFormError(errorBox, 'Product name and SKU are required.');
          return;
        }
        if (!Number.isFinite(price) || price < 0) {
          showFormError(errorBox, 'Enter a valid selling price.');
          return;
        }

        const payload = {
          name,
          sku,
          category: value('category') || 'General',
          unit: value('unit') || 'pcs',
          price,
          cost: Number(value('cost') || 0),
          lowStockThreshold: Number(value('lowStockThreshold') || 5),
          description: value('description'),
        };

        if (!isEdit) {
          payload.stock = Number(value('stock') || 0);
        }

        submitButton.disabled = true;
        submitButton.textContent = 'Saving…';

        try {
          const response = isEdit
            ? await api.put(`/products/${product._id}`, payload)
            : await api.post('/products', payload);

          close();
          showToast(response.message || 'Product saved.');
          await loadProducts(state.products.pagination.page || 1);
          refreshPosProductsIfLoaded();
        } catch (error) {
          showFormError(errorBox, error.message || 'Could not save the product.');
          submitButton.disabled = false;
          submitButton.innerHTML = originalButton;
        }
      });
    },
  });
};

const openStockModal = (product) => {
  const body = `
    <div class="form-error" id="stockFormError"></div>
    <form id="stockForm">
      <div class="form-grid">
        <div class="form-field full">
          <label for="stockType">Adjustment type</label>
          <select class="select" id="stockType" name="type">
            <option value="in">Add stock (restock)</option>
            <option value="out">Remove stock</option>
            <option value="set">Set exact stock</option>
          </select>
        </div>
        <div class="form-field">
          <label for="stockQuantity">Quantity <span class="req">*</span></label>
          <input class="input" id="stockQuantity" name="quantity" type="number" min="0"
            step="0.001" value="1" required />
        </div>
        <div class="form-field">
          <label for="stockReason">Reason</label>
          <input class="input" id="stockReason" name="reason" maxlength="200"
            placeholder="e.g. Supplier delivery" />
        </div>
      </div>
      <div class="stock-preview">
        <span>Current stock: <strong>${formatQuantity(product.stock)} ${escapeHTML(
          product.unit
        )}</strong></span>
        <span>After adjustment</span>
        <strong id="stockPreviewValue">${formatQuantity(product.stock)} ${escapeHTML(
          product.unit
        )}</strong>
      </div>
    </form>
  `;

  openModal({
    title: 'Adjust stock',
    subtitle: `${product.name} · ${product.sku}`,
    body,
    footer: `
      <button class="btn btn-secondary" type="button" data-close-modal>Cancel</button>
      <button class="btn btn-primary" type="submit" form="stockForm" data-stock-submit>
        ${icon('check')} Update stock
      </button>
    `,
    onMount: (modal, close) => {
      const form = $('#stockForm', modal);
      const errorBox = $('#stockFormError', modal);
      const typeInput = $('#stockType', modal);
      const quantityInput = $('#stockQuantity', modal);
      const preview = $('#stockPreviewValue', modal);
      const submitButton = $('[data-stock-submit]', modal);
      const originalButton = submitButton.innerHTML;

      const updatePreview = () => {
        const current = Number(product.stock);
        const amount = Number(quantityInput.value) || 0;
        const type = typeInput.value;
        let next = current;
        if (type === 'in') next = current + amount;
        if (type === 'out') next = current - amount;
        if (type === 'set') next = amount;
        preview.textContent = `${formatQuantity(Math.max(0, next))} ${product.unit}`;
      };

      typeInput.addEventListener('change', updatePreview);
      quantityInput.addEventListener('input', updatePreview);

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        hideFormError(errorBox);

        const type = typeInput.value;
        const quantity = Number(quantityInput.value);
        if (!Number.isFinite(quantity) || quantity < 0 || (type !== 'set' && quantity <= 0)) {
          showFormError(errorBox, 'Enter a valid quantity.');
          return;
        }
        if (type === 'out' && quantity > Number(product.stock)) {
          showFormError(errorBox, 'You cannot remove more stock than is available.');
          return;
        }

        submitButton.disabled = true;
        submitButton.textContent = 'Updating…';

        try {
          const response = await api.patch(`/products/${product._id}/stock`, {
            type,
            quantity,
            reason: String(form.elements.namedItem('reason')?.value || '').trim(),
          });
          close();
          showToast(response.message || 'Stock updated.');
          await loadProducts(state.products.pagination.page || 1);
          refreshPosProductsIfLoaded();
        } catch (error) {
          showFormError(errorBox, error.message || 'Could not update stock.');
          submitButton.disabled = false;
          submitButton.innerHTML = originalButton;
        }
      });
    },
  });
};

const archiveProduct = async (product) => {
  const confirmed = await confirmAction({
    title: 'Archive product?',
    message: `Archive <strong>${escapeHTML(
      product.name
    )}</strong>? It will disappear from the active catalogue and POS, but past sales stay intact.`,
    confirmLabel: 'Archive product',
    danger: true,
    iconName: 'archive',
  });
  if (!confirmed) return;

  try {
    const response = await api.delete(`/products/${product._id}`);
    showToast(response.message || 'Product archived.');
    await loadProducts(state.products.pagination.page || 1);
    refreshPosProductsIfLoaded();
  } catch (error) {
    showToast(error.message || 'Could not archive the product.', 'error');
  }
};

const restoreProduct = async (product) => {
  try {
    const response = await api.patch(`/products/${product._id}/restore`, {});
    showToast(response.message || 'Product restored.');
    await loadProducts(state.products.pagination.page || 1);
    refreshPosProductsIfLoaded();
  } catch (error) {
    showToast(error.message || 'Could not restore the product.', 'error');
  }
};

/* =========================================================
   Point of Sale
   ========================================================= */

const bindPosControls = () => {
  $('#posSearch').addEventListener('input', (event) => {
    state.pos.search = event.target.value;
    renderPosProducts();
  });

  $('#posSearch').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const matches = filteredPosProducts();
    if (matches.length === 1) addToCart(matches[0]._id);
  });

  $('#posRefreshBtn').addEventListener('click', () => loadPosProducts());

  $('#cartCustomerName').addEventListener('input', (event) => {
    state.pos.customerName = event.target.value;
  });

  $('#cartDiscount').addEventListener('input', (event) => {
    state.pos.discount = Number(event.target.value) || 0;
    updateCartTotals();
  });

  $('#cartTaxRate').addEventListener('input', (event) => {
    state.pos.taxRate = Number(event.target.value) || 0;
    updateCartTotals();
  });

  $('#paymentMethods').addEventListener('click', (event) => {
    const button = event.target.closest('[data-method]');
    if (!button) return;
    setPaymentMethod(button.dataset.method);
  });

  $('#clearCartBtn').addEventListener('click', clearCart);

  $('#chargeBtn').addEventListener('click', () => {
    if (!state.pos.cart.length) {
      showToast('Add at least one product to the cart first.', 'info');
      return;
    }
    openCheckout();
  });
};

const loadPosProducts = async () => {
  const grid = $('#posProductGrid');
  grid.innerHTML = Array.from(
    { length: 8 },
    () => '<div class="skeleton" style="height:174px"></div>'
  ).join('');

  try {
    const response = await api.get('/products', { limit: 500, sort: 'name' });
    if (state.currentView !== 'pos') return;

    state.pos.products = response.data;
    state.pos.categories = ['All', ...response.meta.categories];

    if (!state.pos.categories.includes(state.pos.category)) {
      state.pos.category = 'All';
    }

    state.pos.cart = state.pos.cart
      .map((line) => {
        const fresh = response.data.find(
          (product) => String(product._id) === String(line.product._id)
        );
        if (!fresh || Number(fresh.stock) <= 0) return null;
        return {
          product: fresh,
          quantity: Math.min(line.quantity, Number(fresh.stock)),
        };
      })
      .filter(Boolean);

    renderPosCategories();
    renderPosProducts();
    renderCart();
  } catch (error) {
    if (state.currentView !== 'pos') return;
    grid.innerHTML = `
      <div class="error-state" style="grid-column:1/-1">
        <div class="empty-icon">${icon('alert')}</div>
        <h3>Could not load products</h3>
        <p>${escapeHTML(error.message || 'Please try again.')}</p>
        <button class="btn btn-primary" type="button" data-retry-pos>Try again</button>
      </div>
    `;
  }
};

const renderPosCategories = () => {
  $('#posCategoryChips').innerHTML = state.pos.categories
    .map(
      (category) => `
        <button class="chip ${state.pos.category === category ? 'active' : ''}" type="button"
          data-category="${escapeHTML(category)}">${escapeHTML(category)}</button>
      `
    )
    .join('');
};

const filteredPosProducts = () => {
  const query = state.pos.search.trim().toLowerCase();
  return state.pos.products.filter((product) => {
    const categoryMatch =
      state.pos.category === 'All' || product.category === state.pos.category;
    const textMatch =
      !query ||
      `${product.name} ${product.sku} ${product.category}`.toLowerCase().includes(query);
    return categoryMatch && textMatch;
  });
};

const renderPosProducts = () => {
  const products = filteredPosProducts();
  const grid = $('#posProductGrid');

  if (!products.length) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1;background:var(--surface);border:1px solid var(--line);border-radius:15px">
        <div class="empty-icon">${icon('search')}</div>
        <h3>No matching products</h3>
        <p>Try another search term or category.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = products
    .map((product) => {
      const status = productStatus(product);
      const out = status === 'out';
      const inCart = state.pos.cart.find(
        (line) => String(line.product._id) === String(product._id)
      );
      return `
        <button class="product-tile" type="button" data-add-to-cart="${product._id}"
          ${out ? 'disabled' : ''} title="${escapeHTML(product.name)}">
          <div class="tile-top">
            <span class="tile-category">${escapeHTML(product.category)}</span>
            <span class="tile-add">${icon(out ? 'x' : 'plus')}</span>
          </div>
          <span class="tile-name">${escapeHTML(product.name)}</span>
          <span class="tile-sku">${escapeHTML(product.sku)}${
            inCart ? ` · ${formatQuantity(inCart.quantity)} in cart` : ''
          }</span>
          <div class="tile-bottom">
            <span class="tile-price">${money(product.price)} <small>/${escapeHTML(
              product.unit
            )}</small></span>
            <span class="tile-stock ${status}">
              ${
                out
                  ? 'Out of stock'
                  : status === 'low'
                    ? `Only ${formatQuantity(product.stock)} left`
                    : `${formatQuantity(product.stock)} in stock`
              }
            </span>
          </div>
        </button>
      `;
    })
    .join('');
};

const addToCart = (productId) => {
  const product = state.pos.products.find(
    (item) => String(item._id) === String(productId)
  );
  if (!product) return;
  if (Number(product.stock) <= 0) {
    showToast(`${product.name} is out of stock.`, 'error');
    return;
  }

  const line = state.pos.cart.find(
    (item) => String(item.product._id) === String(productId)
  );
  const nextQuantity = (line?.quantity || 0) + 1;

  if (nextQuantity > Number(product.stock)) {
    showToast(`Only ${formatQuantity(product.stock)} ${product.unit} of ${product.name} available.`, 'error');
    return;
  }

  if (line) {
    line.quantity = nextQuantity;
  } else {
    state.pos.cart.push({ product, quantity: 1 });
  }

  renderCart();
  renderPosProducts();
};

const changeCartQuantity = (productId, delta) => {
  const line = state.pos.cart.find(
    (item) => String(item.product._id) === String(productId)
  );
  if (!line) return;

  const next = line.quantity + delta;
  if (next <= 0) {
    removeCartLine(productId);
    return;
  }
  if (next > Number(line.product.stock)) {
    showToast(`Only ${formatQuantity(line.product.stock)} ${line.product.unit} available.`, 'error');
    return;
  }

  line.quantity = next;
  renderCart();
  renderPosProducts();
};

const removeCartLine = (productId) => {
  state.pos.cart = state.pos.cart.filter(
    (line) => String(line.product._id) !== String(productId)
  );
  renderCart();
  renderPosProducts();
};

const getCartTotals = () => {
  const subtotal = round2(
    state.pos.cart.reduce(
      (total, line) => total + Number(line.product.price) * line.quantity,
      0
    )
  );
  const discount = clamp(Number(state.pos.discount) || 0, 0, subtotal);
  const taxRate = clamp(Number(state.pos.taxRate) || 0, 0, 100);
  const taxable = round2(subtotal - discount);
  const tax = round2(taxable * (taxRate / 100));
  const total = round2(taxable + tax);
  return { subtotal, discount, taxRate, tax, total };
};

const renderCart = () => {
  const container = $('#cartItems');
  const totalItems = state.pos.cart.reduce((sum, line) => sum + line.quantity, 0);

  $('#cartItemCount').textContent = `${formatQuantity(totalItems)} item${
    totalItems === 1 ? '' : 's'
  }`;
  $('#clearCartBtn').disabled = state.pos.cart.length === 0;

  if (!state.pos.cart.length) {
    container.innerHTML = `
      <div class="cart-empty">
        <div class="cart-empty-icon">${icon('cart')}</div>
        <strong>Your cart is empty</strong>
        <p>Tap a product to add it to this order.</p>
      </div>
    `;
  } else {
    container.innerHTML = state.pos.cart
      .map(
        (line) => `
          <div class="cart-line">
            <div class="cart-line-avatar">${escapeHTML(initials(line.product.name))}</div>
            <div class="cart-line-info">
              <div class="cart-line-name" title="${escapeHTML(line.product.name)}">
                ${escapeHTML(line.product.name)}
              </div>
              <div class="cart-line-meta">${money(line.product.price)} / ${escapeHTML(
                line.product.unit
              )}</div>
            </div>
            <div class="qty-control">
              <button class="qty-btn" type="button" data-cart-minus="${line.product._id}"
                aria-label="Decrease quantity">${icon('minus')}</button>
              <span class="qty-value">${formatQuantity(line.quantity)}</span>
              <button class="qty-btn" type="button" data-cart-plus="${line.product._id}"
                aria-label="Increase quantity">${icon('plus')}</button>
            </div>
            <div class="cart-line-total">${money(
              line.product.price * line.quantity
            )}</div>
            <button class="remove-line" type="button" data-cart-remove="${line.product._id}"
              aria-label="Remove item">${icon('x')}</button>
          </div>
        `
      )
      .join('');
  }

  updateCartTotals();
};

const updateCartTotals = () => {
  const totals = getCartTotals();
  $('#cartSubtotal').textContent = money(totals.subtotal);
  $('#cartTax').textContent = money(totals.tax);
  $('#cartTotal').textContent = money(totals.total);
  $('#chargeAmount').textContent = money(totals.total);
  $('#chargeBtn').disabled = state.pos.cart.length === 0;
};

const setPaymentMethod = (method) => {
  state.pos.paymentMethod = method;
  $$('.payment-method').forEach((button) => {
    button.classList.toggle('active', button.dataset.method === method);
  });
};

const clearCart = async () => {
  if (!state.pos.cart.length) return;

  const confirmed = await confirmAction({
    title: 'Clear this order?',
    message: 'Remove every item from the current cart?',
    confirmLabel: 'Clear cart',
    danger: true,
    iconName: 'cart',
  });
  if (!confirmed) return;

  resetPosCart();
  renderCart();
};

const resetPosCart = () => {
  state.pos.cart = [];
  state.pos.customerName = '';
  state.pos.discount = 0;
  state.pos.taxRate = 0;
  state.pos.paymentMethod = 'cash';
  $('#cartCustomerName').value = '';
  $('#cartDiscount').value = '0';
  $('#cartTaxRate').value = '0';
  setPaymentMethod('cash');
  renderPosProducts();
};

const openCheckout = () => {
  const totals = getCartTotals();
  const payment = paymentMeta(state.pos.paymentMethod);
  const isCash = state.pos.paymentMethod === 'cash';
  const itemCount = state.pos.cart.reduce((sum, line) => sum + line.quantity, 0);

  const body = `
    <div class="form-error" id="checkoutError"></div>
    <div class="payment-summary-box">
      <div class="payment-summary-line"><span>Subtotal</span><span>${money(
        totals.subtotal
      )}</span></div>
      ${
        totals.discount > 0
          ? `<div class="payment-summary-line"><span>Discount</span><span>−${money(
              totals.discount
            )}</span></div>`
          : ''
      }
      <div class="payment-summary-line"><span>Tax (${formatNumber(
        totals.taxRate
      )}%)</span><span>${money(totals.tax)}</span></div>
      <div class="payment-summary-line total"><span>Amount due</span><strong>${money(
        totals.total
      )}</strong></div>
    </div>

    <form id="checkoutForm">
      <div class="form-grid">
        <div class="form-field full">
          <label for="checkoutAmount">${
            isCash ? 'Cash received' : `Amount charged by ${escapeHTML(payment.label)}`
          }</label>
          <input class="input" id="checkoutAmount" name="amountPaid" type="number"
            min="0" step="0.01" value="${totals.total.toFixed(2)}" ${
              isCash ? '' : 'readonly'
            } />
        </div>
        <div class="form-field full">
          <label for="checkoutNote">Note <span class="field-hint">(optional)</span></label>
          <input class="input" id="checkoutNote" name="note" maxlength="300"
            placeholder="Order note or reference" />
        </div>
      </div>
      <div class="change-display" id="changeDisplay">
        <span>${isCash ? 'Change due' : 'Payment'}</span>
        <strong>${isCash ? money(0) : escapeHTML(payment.label)}</strong>
      </div>
    </form>
  `;

  openModal({
    title: 'Complete sale',
    subtitle: `${formatQuantity(itemCount)} item${
      itemCount === 1 ? '' : 's'
    } · ${escapeHTML(payment.label)} payment`,
    body,
    footer: `
      <button class="btn btn-secondary" type="button" data-close-modal>Cancel</button>
      <button class="btn btn-primary" type="submit" form="checkoutForm" data-checkout-submit>
        ${icon('check')} Charge ${money(totals.total)}
      </button>
    `,
    onMount: (modal, close) => {
      const form = $('#checkoutForm', modal);
      const amountInput = $('#checkoutAmount', modal);
      const changeDisplay = $('#changeDisplay', modal);
      const errorBox = $('#checkoutError', modal);
      const submitButton = $('[data-checkout-submit]', modal);
      const originalButton = submitButton.innerHTML;

      const updateChange = () => {
        if (!isCash) return;
        const amount = Number(amountInput.value) || 0;
        const difference = round2(amount - totals.total);
        changeDisplay.style.color = difference < 0 ? 'var(--danger)' : '';
        changeDisplay.style.background =
          difference < 0 ? 'var(--danger-soft)' : 'var(--success-soft)';
        changeDisplay.innerHTML = `
          <span>${difference < 0 ? 'Short by' : 'Change due'}</span>
          <strong>${money(Math.abs(difference))}</strong>
        `;
      };

      amountInput.addEventListener('input', updateChange);
      updateChange();

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        hideFormError(errorBox);

        const amountPaid = Number(amountInput.value);
        if (!Number.isFinite(amountPaid) || amountPaid < totals.total - 0.001) {
          showFormError(
            errorBox,
            `Amount received must be at least ${money(totals.total)}.`
          );
          return;
        }

        submitButton.disabled = true;
        submitButton.textContent = 'Processing sale…';

        try {
          const response = await api.post('/sales', {
            items: state.pos.cart.map((line) => ({
              product: line.product._id,
              quantity: line.quantity,
            })),
            discount: totals.discount,
            taxRate: totals.taxRate,
            paymentMethod: state.pos.paymentMethod,
            amountPaid,
            customerName: state.pos.customerName,
            note: String(form.elements.namedItem('note')?.value || '').trim(),
          });

          const sale = response.data;
          close();
          resetPosCart();
          renderCart();
          showToast(`Sale ${sale.invoiceNo} completed.`);
          showReceipt(sale, { justCompleted: true });
          loadPosProducts().catch(() => {});
        } catch (error) {
          showFormError(errorBox, error.message || 'Could not complete the sale.');
          submitButton.disabled = false;
          submitButton.innerHTML = originalButton;
        }
      });
    },
  });
};

const refreshPosProductsIfLoaded = () => {
  if (state.pos.products.length) {
    loadPosProducts().catch(() => {});
  }
};

/* =========================================================
   Sales history
   ========================================================= */

const bindSalesControls = () => {
  $('#salesSearch').addEventListener(
    'input',
    debounce(() => loadSales(1), 320)
  );
  $('#salesDate').addEventListener('change', () => loadSales(1));
  $('#salesPayment').addEventListener('change', () => loadSales(1));
  $('#clearSalesFilters').addEventListener('click', () => {
    $('#salesSearch').value = '';
    $('#salesDate').value = '';
    $('#salesPayment').value = '';
    loadSales(1);
  });
};

const loadSales = async (page = 1) => {
  const tbody = $('#salesTableBody');
  $('#view-sales .table-wrap').style.display = '';
  tbody.innerHTML = `
    <tr>
      <td colspan="8"><div class="table-loading">Loading sales…</div></td>
    </tr>
  `;
  $('#salesEmpty').hidden = true;

  const params = {
    page,
    limit: 20,
    search: $('#salesSearch').value.trim(),
    date: $('#salesDate').value,
    paymentMethod: $('#salesPayment').value,
  };

  state.sales.filters = {
    search: params.search,
    date: params.date,
    paymentMethod: params.paymentMethod,
  };

  try {
    const response = await api.get('/sales', params);
    if (state.currentView !== 'sales') return;

    if (
      response.data.length === 0 &&
      response.pagination.page > 1 &&
      response.pagination.total > 0
    ) {
      loadSales(response.pagination.page - 1);
      return;
    }

    state.sales.items = response.data;
    state.sales.pagination = response.pagination;
    renderSales();
  } catch (error) {
    if (state.currentView !== 'sales') return;
    $('#view-sales .table-wrap').style.display = '';
    tbody.innerHTML = `
      <tr>
        <td colspan="8">
          <div class="error-state" style="min-height:220px;border:0">
            <div class="empty-icon">${icon('alert')}</div>
            <h3>Could not load sales</h3>
            <p>${escapeHTML(error.message || 'Please try again.')}</p>
            <button class="btn btn-primary" type="button" data-retry-sales>Try again</button>
          </div>
        </td>
      </tr>
    `;
  }
};

const renderSales = () => {
  const { items, pagination } = state.sales;
  const tbody = $('#salesTableBody');
  const empty = $('#salesEmpty');
  const tableWrap = $('#view-sales .table-wrap');

  if (!items.length) {
    tbody.innerHTML = '';
    tableWrap.style.display = 'none';
    empty.hidden = false;
    $('#salesResultCount').textContent = 'No sales found';
    $('#salesPagination').innerHTML = '';
    return;
  }

  tableWrap.style.display = '';
  empty.hidden = true;

  tbody.innerHTML = items
    .map((sale) => {
      const itemCount = (sale.items || []).reduce(
        (total, item) => total + Number(item.quantity || 0),
        0
      );
      const payment = paymentMeta(sale.paymentMethod);
      return `
        <tr>
          <td><span class="cell-mono cell-title">${escapeHTML(sale.invoiceNo)}</span></td>
          <td>
            <div class="cell-title">${escapeHTML(formatDateTime(sale.createdAt))}</div>
            <div class="cell-sub">${escapeHTML(sale.cashier || 'Front desk')}</div>
          </td>
          <td>${escapeHTML(sale.customerName)}</td>
          <td>${formatQuantity(itemCount)}</td>
          <td>
            <span class="payment-badge">${icon(payment.icon)}${escapeHTML(payment.label)}</span>
          </td>
          <td><strong>${money(sale.total)}</strong></td>
          <td>
            <span class="status-badge ${sale.status}">
              ${sale.status === 'voided' ? 'Voided' : 'Completed'}
            </span>
          </td>
          <td>
            <div class="row-actions">
              <button class="row-action" type="button" data-view-sale="${sale._id}" title="View receipt">
                ${icon('receipt')}
              </button>
              ${
                sale.status === 'completed' && canManage()
                  ? `<button class="row-action danger" type="button" data-void-sale="${sale._id}" title="Void sale">
                      ${icon('trash')}
                    </button>`
                  : ''
              }
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  const from = (pagination.page - 1) * pagination.limit + 1;
  const to = Math.min(pagination.page * pagination.limit, pagination.total);
  $('#salesResultCount').textContent = `Showing ${from}–${to} of ${pagination.total} sales`;
  $('#salesPagination').innerHTML = renderPagination(pagination, 'sales');
};

const voidSale = async (sale) => {
  const confirmed = await confirmAction({
    title: 'Void this sale?',
    message: `Void <strong>${escapeHTML(
      sale.invoiceNo
    )}</strong> for ${money(sale.total)}? Stock will be added back to inventory. This cannot be undone.`,
    confirmLabel: 'Void sale',
    danger: true,
    iconName: 'trash',
  });
  if (!confirmed) return;

  try {
    await api.patch(`/sales/${sale._id}/void`, { reason: 'Voided from sales history' });
    showToast('Sale voided and stock restored.');
    await loadSales(state.sales.pagination.page || 1);
    refreshPosProductsIfLoaded();
    if (state.dashboard) loadDashboard();
  } catch (error) {
    showToast(error.message || 'Could not void the sale.', 'error');
  }
};

/* =========================================================
   Daily report
   ========================================================= */

const bindReportControls = () => {
  $('#reportDate').addEventListener('change', (event) => {
    const value = event.target.value || todayKey();
    loadReport(value);
  });

  $('#reportTodayBtn').addEventListener('click', () => {
    $('#reportDate').value = todayKey();
    loadReport(todayKey());
  });

  $('#printReportBtn').addEventListener('click', printReport);
};

const loadReport = async (date) => {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : todayKey();
  state.report.date = safeDate;
  state.report.data = null;
  $('#reportDate').value = safeDate;

  const container = $('#reportContent');
  container.innerHTML = `
    <div class="skeleton-grid">
      <div class="skeleton skeleton-card"></div>
      <div class="skeleton skeleton-card"></div>
      <div class="skeleton skeleton-card"></div>
      <div class="skeleton skeleton-card"></div>
    </div>
    <div class="skeleton skeleton-panel"></div>
  `;

  try {
    const response = await api.get('/reports/daily', { date: safeDate });
    if (state.currentView !== 'reports' || state.report.date !== safeDate) return;
    state.report.data = response.data;
    renderReport(response.data);
  } catch (error) {
    if (state.currentView !== 'reports') return;
    renderLoadError(
      container,
      error.message || 'Could not load the daily report.',
      () => loadReport(safeDate)
    );
  }
};

const renderReport = (data) => {
  const { stats, paymentBreakdown, topProducts, hourly, sales } = data;
  const maxHourly = Math.max(...hourly.map((hour) => hour.revenue), 1);
  const isToday = data.date === todayKey();

  const paymentRows = paymentBreakdown
    .map((entry) => {
      const meta = paymentMeta(entry.method);
      const percent =
        stats.revenue > 0 ? clamp((entry.amount / stats.revenue) * 100, 0, 100) : 0;
      return `
        <div class="breakdown-row">
          <span class="breakdown-label">${icon(meta.icon)}${escapeHTML(meta.label)}</span>
          <div class="breakdown-track">
            <div class="breakdown-fill" style="width:${percent}%"></div>
          </div>
          <span class="breakdown-value">${money(entry.amount)}<small>${entry.count} order${
            entry.count === 1 ? '' : 's'
          }</small></span>
        </div>
      `;
    })
    .join('');

  const topProductRows = topProducts.length
    ? topProducts
        .map(
          (product, index) => `
            <div class="top-product-row">
              <span class="top-product-rank">${index + 1}</span>
              <div class="top-product-info">
                <strong title="${escapeHTML(product.name)}">${escapeHTML(product.name)}</strong>
                <span>${escapeHTML(product.sku)} · ${formatQuantity(
                  product.quantity
                )} sold</span>
              </div>
              <span class="top-product-value">${money(
                product.revenue
              )}<small>revenue</small></span>
            </div>
          `
        )
        .join('')
    : `
      <div class="empty-state" style="padding:28px 10px">
        <div class="empty-icon">${icon('package')}</div>
        <h3>No product sales</h3>
        <p>No items were sold on this day.</p>
      </div>
    `;

  const hourlyBars = hourly
    .map((entry) => {
      const height = entry.revenue > 0 ? Math.max(4, (entry.revenue / maxHourly) * 100) : 1;
      return `
        <div class="hour-col" title="${formatHour(entry.hour)} — ${money(entry.revenue)}">
          <div class="hour-track">
            <div class="hour-fill ${entry.revenue === 0 ? 'zero' : ''}" style="height:${height}%"></div>
          </div>
          <span class="hour-label">${entry.hour % 4 === 0 ? formatHour(entry.hour) : ''}</span>
        </div>
      `;
    })
    .join('');

  const saleRows = sales.length
    ? sales
        .map((sale) => {
          const itemCount = sale.items.reduce(
            (total, item) => total + Number(item.quantity || 0),
            0
          );
          const payment = paymentMeta(sale.paymentMethod);
          return `
            <tr>
              <td><span class="cell-mono cell-title">${escapeHTML(sale.invoiceNo)}</span></td>
              <td>${escapeHTML(formatTime(sale.createdAt))}</td>
              <td>${escapeHTML(sale.customerName)}</td>
              <td>${formatQuantity(itemCount)}</td>
              <td><span class="payment-badge">${icon(payment.icon)}${escapeHTML(
                payment.label
              )}</span></td>
              <td><strong>${money(sale.total)}</strong></td>
              <td class="align-right">
                <button class="row-action" type="button" data-view-sale="${sale._id}" title="View receipt">
                  ${icon('receipt')}
                </button>
              </td>
            </tr>
          `;
        })
        .join('')
    : '';

  $('#reportContent').innerHTML = `
    <section class="report-hero">
      <div>
        <div class="report-hero-label">${icon('calendar')} Daily sales report${
          isToday ? ' · Today' : ''
        }</div>
        <h2>${escapeHTML(formatLongDate(data.date))}</h2>
        <p>${stats.orders} completed order${
          stats.orders === 1 ? '' : 's'
        } · ${formatQuantity(stats.items)} item${stats.items === 1 ? '' : 's'} sold</p>
      </div>
      <div class="report-hero-total">
        <span>Net revenue</span>
        <strong>${money(stats.revenue)}</strong>
      </div>
    </section>

    <div class="report-kpis">
      <div class="report-kpi">
        <span>Orders</span>
        <strong>${formatNumber(stats.orders)}</strong>
        <small>${stats.voidedOrders} voided</small>
      </div>
      <div class="report-kpi">
        <span>Items sold</span>
        <strong>${formatQuantity(stats.items)}</strong>
        <small>Across all orders</small>
      </div>
      <div class="report-kpi">
        <span>Average order</span>
        <strong>${money(stats.averageOrderValue)}</strong>
        <small>Revenue ÷ orders</small>
      </div>
      <div class="report-kpi">
        <span>Discounts &amp; tax</span>
        <strong>${money(stats.discount + stats.tax)}</strong>
        <small>${money(stats.discount)} discount · ${money(stats.tax)} tax</small>
      </div>
    </div>

    <div class="report-grid">
      <section class="panel report-panel">
        <h3>Payment breakdown</h3>
        <p class="panel-sub">How customers paid on this day</p>
        <div class="payment-breakdown">${paymentRows}</div>
      </section>

      <section class="panel report-panel">
        <h3>Top products</h3>
        <p class="panel-sub">Ranked by quantity sold</p>
        <div class="top-product-list">${topProductRows}</div>
      </section>
    </div>

    <section class="panel report-panel">
      <h3>Sales by hour</h3>
      <p class="panel-sub">Revenue distribution throughout the day</p>
      <div class="hourly-chart">${hourlyBars}</div>
    </section>

    <section class="panel report-table-panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Transactions</h2>
          <p class="panel-sub">${sales.length} completed sale${
            sales.length === 1 ? '' : 's'
          } on ${escapeHTML(formatDate(`${data.date}T12:00:00`))}</p>
        </div>
      </div>
      ${
        sales.length
          ? `
            <div class="table-wrap" style="margin-top:14px">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Time</th>
                    <th>Customer</th>
                    <th>Items</th>
                    <th>Payment</th>
                    <th>Total</th>
                    <th class="align-right">Receipt</th>
                  </tr>
                </thead>
                <tbody>${saleRows}</tbody>
              </table>
            </div>
          `
          : `
            <div class="report-empty">
              <div class="empty-icon">${icon('receipt')}</div>
              <h3>No sales on this date</h3>
              <p>Choose another date or complete a sale to see it here.</p>
            </div>
          `
      }
    </section>
  `;
};

const printReport = () => {
  const data = state.report.data;
  if (!data) {
    showToast('The report is still loading. Please try again in a moment.', 'info');
    return;
  }

  printHTML(buildPrintReportHTML(data));
};

const buildPrintReportHTML = (data) => {
  const { stats, paymentBreakdown, topProducts, sales } = data;
  const saleRows = sales.length
    ? sales
        .map((sale) => {
          const itemCount = sale.items.reduce(
            (total, item) => total + Number(item.quantity || 0),
            0
          );
          return `
            <tr>
              <td>${escapeHTML(sale.invoiceNo)}</td>
              <td>${escapeHTML(formatTime(sale.createdAt))}</td>
              <td>${escapeHTML(sale.customerName)}</td>
              <td>${formatQuantity(itemCount)}</td>
              <td>${escapeHTML(paymentMeta(sale.paymentMethod).label)}</td>
              <td class="right">${money(sale.total)}</td>
            </tr>
          `;
        })
        .join('')
    : '<tr><td colspan="6">No sales recorded on this date.</td></tr>';

  const paymentRows = paymentBreakdown
    .filter((entry) => entry.count > 0)
    .map(
      (entry) => `
        <tr>
          <td>${escapeHTML(paymentMeta(entry.method).label)}</td>
          <td class="right">${entry.count}</td>
          <td class="right">${money(entry.amount)}</td>
        </tr>
      `
    )
    .join('') || '<tr><td colspan="3">No payments recorded.</td></tr>';

  const topRows = topProducts.length
    ? topProducts
        .map(
          (product) => `
            <tr>
              <td>${escapeHTML(product.name)}</td>
              <td>${escapeHTML(product.sku)}</td>
              <td class="right">${formatQuantity(product.quantity)}</td>
              <td class="right">${money(product.revenue)}</td>
            </tr>
          `
        )
        .join('')
    : '<tr><td colspan="4">No product sales recorded.</td></tr>';

  return `
    <div class="report-print">
      <div class="print-report-header">
        <div>
          <h1>StockFlow POS</h1>
          <p>Daily Sales Report · ${escapeHTML(formatLongDate(data.date))}</p>
        </div>
        <div class="print-date">
          Generated ${escapeHTML(formatDateTime(new Date()))}<br />
          ${stats.orders} completed orders · ${stats.voidedOrders} voided
        </div>
      </div>

      <div class="print-kpis">
        <div class="print-kpi"><span>Net revenue</span><strong>${money(stats.revenue)}</strong></div>
        <div class="print-kpi"><span>Orders</span><strong>${formatNumber(stats.orders)}</strong></div>
        <div class="print-kpi"><span>Items sold</span><strong>${formatQuantity(stats.items)}</strong></div>
        <div class="print-kpi"><span>Average order</span><strong>${money(stats.averageOrderValue)}</strong></div>
      </div>

      <div class="print-summary-grid">
        <section class="print-section">
          <h2>Payment breakdown</h2>
          <table class="print-table">
            <thead><tr><th>Method</th><th class="right">Orders</th><th class="right">Amount</th></tr></thead>
            <tbody>${paymentRows}</tbody>
          </table>
        </section>
        <section class="print-section">
          <h2>Top products</h2>
          <table class="print-table">
            <thead><tr><th>Product</th><th>SKU</th><th class="right">Qty</th><th class="right">Revenue</th></tr></thead>
            <tbody>${topRows}</tbody>
          </table>
        </section>
      </div>

      <section class="print-section">
        <h2>Transactions (${sales.length})</h2>
        <table class="print-table">
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Time</th>
              <th>Customer</th>
              <th>Items</th>
              <th>Payment</th>
              <th class="right">Total</th>
            </tr>
          </thead>
          <tbody>${saleRows}</tbody>
        </table>
      </section>

      <div class="print-note">
        Subtotal ${money(stats.subtotal)} · Discount ${money(stats.discount)} · Tax ${money(
          stats.tax
        )} · Net revenue ${money(stats.revenue)}<br />
        Generated by StockFlow POS. This report includes completed sales only.
      </div>
    </div>
  `;
};

/* =========================================================
   Admin panel & profile
   ========================================================= */

const loadAdminPanel = async () => {
  const container = $('#adminContent');

  if (!isAdmin()) {
    navigateTo('dashboard');
    return;
  }

  container.innerHTML = `
    <div class="skeleton-grid">
      <div class="skeleton skeleton-card"></div>
      <div class="skeleton skeleton-card"></div>
      <div class="skeleton skeleton-card"></div>
      <div class="skeleton skeleton-card"></div>
    </div>
    <div class="skeleton skeleton-panel"></div>
  `;

  try {
    const [overviewResponse, usersResponse] = await Promise.all([
      api.get('/admin/overview'),
      api.get('/users'),
    ]);

    if (state.currentView !== 'admin') return;

    state.admin.overview = overviewResponse.data;
    state.admin.users = usersResponse.data;
    renderAdminPanel();
  } catch (error) {
    if (state.currentView !== 'admin') return;
    renderLoadError(
      container,
      error.message || 'Could not load the admin panel.',
      loadAdminPanel
    );
  }
};

const renderAdminPanel = () => {
  const { overview, users } = state.admin;
  if (!overview) return;

  const userRows = users.length
    ? users
        .map((user) => {
          const self = String(user._id) === String(state.user._id);
          return `
            <tr>
              <td>
                <div class="cell-main">
                  <div class="product-avatar">${escapeHTML(initials(user.name))}</div>
                  <div>
                    <div class="cell-title">
                      ${escapeHTML(user.name)}${self ? '<span class="you-badge">You</span>' : ''}
                    </div>
                    <div class="cell-sub">${escapeHTML(user.email)}</div>
                  </div>
                </div>
              </td>
              <td>
                <span class="role-badge ${escapeHTML(user.role)}">${escapeHTML(
                  roleLabel(user.role)
                )}</span>
              </td>
              <td>
                <span class="status-badge ${user.isActive ? 'completed' : 'voided'}">
                  ${user.isActive ? 'Active' : 'Disabled'}
                </span>
              </td>
              <td>
                <div class="cell-sub">${
                  user.lastLoginAt
                    ? `Last seen ${escapeHTML(formatDateTime(user.lastLoginAt))}`
                    : 'Never signed in'
                }</div>
                <div class="cell-sub">Joined ${escapeHTML(formatDate(user.createdAt))}</div>
              </td>
              <td>
                <div class="row-actions">
                  <select class="select select-sm" data-user-role="${user._id}"
                    aria-label="Role for ${escapeHTML(user.name)}" ${self ? 'disabled' : ''}>
                    ${['admin', 'manager', 'cashier']
                      .map(
                        (role) =>
                          `<option value="${role}" ${
                            user.role === role ? 'selected' : ''
                          }>${roleLabel(role)}</option>`
                      )
                      .join('')}
                  </select>
                  <button class="row-action ${user.isActive ? 'danger' : ''}" type="button"
                    data-toggle-user="${user._id}" ${self ? 'disabled' : ''}
                    title="${user.isActive ? 'Deactivate account' : 'Reactivate account'}">
                    ${icon(user.isActive ? 'archive' : 'restore')}
                  </button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('')
    : `
      <tr>
        <td colspan="5">
          <div class="empty-state" style="padding:32px 20px">
            <div class="empty-icon">${icon('users')}</div>
            <h3>No users yet</h3>
            <p>Add your first team member to get started.</p>
          </div>
        </td>
      </tr>
    `;

  $('#adminContent').innerHTML = `
    <div class="stat-grid">
      <article class="stat-card tone-teal">
        <div class="stat-top">
          <span class="stat-icon">${icon('users')}</span>
          <span class="trend up">${overview.users.active} active</span>
        </div>
        <span class="stat-label">Team accounts</span>
        <strong class="stat-value">${formatNumber(overview.users.total)}</strong>
        <span class="stat-sub">${formatNumber(overview.users.admins)} admin · ${formatNumber(
          overview.users.managers
        )} manager · ${formatNumber(overview.users.cashiers)} cashier</span>
      </article>

      <article class="stat-card tone-blue">
        <div class="stat-top">
          <span class="stat-icon">${icon('shield')}</span>
        </div>
        <span class="stat-label">Active sessions</span>
        <strong class="stat-value">${formatNumber(overview.sessions.active)}</strong>
        <span class="stat-sub">Signed-in devices across the team</span>
      </article>

      <article class="stat-card tone-amber">
        <div class="stat-top">
          <span class="stat-icon">${icon('package')}</span>
        </div>
        <span class="stat-label">Catalogue</span>
        <strong class="stat-value">${formatNumber(overview.products.total)}</strong>
        <span class="stat-sub">${formatNumber(overview.products.lowStock)} products low on stock</span>
      </article>

      <article class="stat-card tone-rose">
        <div class="stat-top">
          <span class="stat-icon">${icon('cash')}</span>
        </div>
        <span class="stat-label">Today's revenue</span>
        <strong class="stat-value">${money(overview.sales.todayRevenue)}</strong>
        <span class="stat-sub">${formatNumber(overview.sales.todayOrders)} completed orders</span>
      </article>
    </div>

    <div class="mini-stats admin-mini-stats">
      <a class="mini-stat" href="#orders" data-go-view="orders">
        ${icon('truck')} Online orders <strong>${formatNumber(overview.orders?.total || 0)}</strong>
      </a>
      <a class="mini-stat" href="#orders" data-go-view="orders">
        <span class="dot amber"></span> Awaiting fulfilment
        <strong>${formatNumber(overview.orders?.pending || 0)}</strong>
      </a>
      <span class="mini-stat">
        ${icon('cash')} Online revenue today
        <strong>${money(overview.orders?.todayRevenue || 0)}</strong>
      </span>
      <a class="mini-stat" href="#audit" data-go-view="audit">
        ${icon('history')} Audit entries
        <strong>${formatNumber(overview.audit?.total || 0)}</strong>
      </a>
    </div>

    <div class="section-toolbar">
      <div class="admin-toolbar-copy">
        <h2>Team access</h2>
        <p>${users.length} account${users.length === 1 ? '' : 's'} · change roles or disable access at any time</p>
      </div>
      <button class="btn btn-primary push-right" type="button" id="addUserBtn">
        ${icon('plus')} Add user
      </button>
    </div>

    <div class="panel table-panel">
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Role</th>
              <th>Status</th>
              <th>Activity</th>
              <th class="align-right">Access</th>
            </tr>
          </thead>
          <tbody>${userRows}</tbody>
        </table>
      </div>
    </div>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">Access policy</h2>
          <p class="panel-sub">What each role is allowed to do</p>
        </div>
      </div>
      <div class="admin-policy-grid" style="padding:16px 22px 22px">
        ${['admin', 'manager', 'cashier']
          .map(
            (role) => `
              <div class="admin-policy">
                <strong>${icon('shield')} ${roleLabel(role)}</strong>
                <p>${roleDescription(role)}</p>
              </div>
            `
          )
          .join('')}
      </div>
    </section>
  `;
};

const bindAdminControls = () => {
  const container = $('#adminContent');

  container.addEventListener('click', async (event) => {
    if (event.target.closest('#addUserBtn')) {
      openUserModal();
      return;
    }

    const toggle = event.target.closest('[data-toggle-user]');
    if (!toggle) return;

    const user = state.admin.users.find(
      (item) => String(item._id) === String(toggle.dataset.toggleUser)
    );
    if (!user) return;

    const activate = !user.isActive;
    const confirmed = await confirmAction({
      title: activate ? 'Reactivate account?' : 'Deactivate account?',
      message: `${activate ? 'Allow' : 'Block'} <strong>${escapeHTML(
        user.name
      )}</strong> from signing in?${
        activate ? '' : ' Their active sessions will be signed out immediately.'
      }`,
      confirmLabel: activate ? 'Reactivate' : 'Deactivate',
      danger: !activate,
      iconName: activate ? 'restore' : 'archive',
    });
    if (!confirmed) return;

    try {
      const response = await api.patch(`/users/${user._id}`, { isActive: activate });
      showToast(response.message || 'User updated.');
      await loadAdminPanel();
    } catch (error) {
      showToast(error.message || 'Could not update the account.', 'error');
    }
  });

  container.addEventListener('change', async (event) => {
    const select = event.target.closest('[data-user-role]');
    if (!select) return;

    const user = state.admin.users.find(
      (item) => String(item._id) === String(select.dataset.userRole)
    );
    if (!user) return;

    const previousRole = user.role;
    select.disabled = true;

    try {
      const response = await api.patch(`/users/${user._id}`, { role: select.value });
      showToast(response.message || 'Role updated.');
      await loadAdminPanel();
    } catch (error) {
      select.value = previousRole;
      select.disabled = false;
      showToast(error.message || 'Could not update the role.', 'error');
    }
  });
};

const openUserModal = () => {
  const body = `
    <div class="form-error" id="userFormError"></div>
    <form id="userForm" class="form-grid">
      <div class="form-field full">
        <label for="newUserName">Full name <span class="req">*</span></label>
        <input class="input" id="newUserName" name="name" maxlength="80"
          placeholder="e.g. Maya Patel" required />
      </div>
      <div class="form-field full">
        <label for="newUserEmail">Email address <span class="req">*</span></label>
        <input class="input" id="newUserEmail" name="email" type="email" maxlength="160"
          placeholder="teammate@shop.com" required />
      </div>
      <div class="form-field">
        <label for="newUserPassword">Temporary password <span class="req">*</span></label>
        <input class="input" id="newUserPassword" name="password" type="password"
          minlength="8" placeholder="At least 8 characters" required />
      </div>
      <div class="form-field">
        <label for="newUserRole">Role</label>
        <select class="select" id="newUserRole" name="role">
          <option value="cashier">Cashier</option>
          <option value="manager">Manager</option>
          <option value="admin">Administrator</option>
        </select>
      </div>
    </form>
  `;

  openModal({
    title: 'Add a team member',
    subtitle: 'Create an account and choose what they can access.',
    body,
    footer: `
      <button class="btn btn-secondary" type="button" data-close-modal>Cancel</button>
      <button class="btn btn-primary" type="submit" form="userForm" data-user-submit>
        ${icon('plus')} Create account
      </button>
    `,
    onMount: (modal, close) => {
      const form = $('#userForm', modal);
      const errorBox = $('#userFormError', modal);
      const submitButton = $('[data-user-submit]', modal);
      const originalButton = submitButton.innerHTML;

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        hideFormError(errorBox);

        const value = (name) => String(form.elements.namedItem(name)?.value || '').trim();
        const name = value('name');
        const email = value('email');
        const password = String(form.elements.namedItem('password')?.value || '');
        const role = value('role') || 'cashier';

        if (name.length < 2) {
          showFormError(errorBox, 'Enter the team member’s full name.');
          return;
        }
        if (!email) {
          showFormError(errorBox, 'Enter a valid email address.');
          return;
        }
        if (password.length < 8) {
          showFormError(errorBox, 'Temporary password must be at least 8 characters.');
          return;
        }

        submitButton.disabled = true;
        submitButton.textContent = 'Creating…';

        try {
          const response = await api.post('/users', { name, email, password, role });
          close();
          showToast(response.message || 'Account created.');
          await loadAdminPanel();
        } catch (error) {
          showFormError(errorBox, error.message || 'Could not create the account.');
          submitButton.disabled = false;
          submitButton.innerHTML = originalButton;
        }
      });
    },
  });
};

const openProfileModal = () => {
  const user = state.user;
  if (!user) return;

  const body = `
    <div class="form-error" id="profileFormError"></div>
    <form id="profileForm" class="form-grid">
      <div class="form-field full">
        <label for="profileName">Full name</label>
        <input class="input" id="profileName" name="name" maxlength="80"
          value="${escapeHTML(user.name)}" required />
      </div>
      <div class="form-field full">
        <label for="profileEmail">Email address</label>
        <input class="input" id="profileEmail" name="email" type="email" maxlength="160"
          value="${escapeHTML(user.email)}" required />
      </div>
      <div class="form-field full">
        <div class="stock-preview" style="margin-top:0">
          <span>Signed in as</span>
          <strong>${escapeHTML(roleLabel(user.role))}</strong>
        </div>
      </div>
      <div class="form-field">
        <label for="profileCurrentPassword">Current password</label>
        <input class="input" id="profileCurrentPassword" name="currentPassword" type="password"
          autocomplete="current-password" placeholder="Only to change password" />
      </div>
      <div class="form-field">
        <label for="profileNewPassword">New password</label>
        <input class="input" id="profileNewPassword" name="newPassword" type="password"
          minlength="8" autocomplete="new-password" placeholder="Leave blank to keep current" />
      </div>
      <p class="field-hint full">Changing your password signs out your other devices.</p>
    </form>
  `;

  openModal({
    title: 'Profile & security',
    subtitle: 'Update your details or choose a new password.',
    body,
    footer: `
      <button class="btn btn-secondary" type="button" data-close-modal>Cancel</button>
      <button class="btn btn-primary" type="submit" form="profileForm" data-profile-submit>
        ${icon('check')} Save changes
      </button>
    `,
    onMount: (modal, close) => {
      const form = $('#profileForm', modal);
      const errorBox = $('#profileFormError', modal);
      const submitButton = $('[data-profile-submit]', modal);
      const originalButton = submitButton.innerHTML;

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        hideFormError(errorBox);

        const value = (name) => String(form.elements.namedItem(name)?.value || '').trim();
        const name = value('name');
        const email = value('email');
        const currentPassword = String(
          form.elements.namedItem('currentPassword')?.value || ''
        );
        const newPassword = String(form.elements.namedItem('newPassword')?.value || '');

        if (name.length < 2) {
          showFormError(errorBox, 'Enter your full name.');
          return;
        }
        if (!email) {
          showFormError(errorBox, 'Enter a valid email address.');
          return;
        }
        if (newPassword && newPassword.length < 8) {
          showFormError(errorBox, 'New password must be at least 8 characters.');
          return;
        }
        if (newPassword && !currentPassword) {
          showFormError(errorBox, 'Enter your current password to set a new one.');
          return;
        }

        const payload = { name, email };
        if (newPassword) {
          payload.currentPassword = currentPassword;
          payload.newPassword = newPassword;
        }

        submitButton.disabled = true;
        submitButton.textContent = 'Saving…';

        try {
          const response = await api.patch('/auth/profile', payload);
          state.user = response.data;
          applyUserUI();
          close();
          showToast(response.message || 'Profile updated.');
        } catch (error) {
          showFormError(errorBox, error.message || 'Could not update your profile.');
          submitButton.disabled = false;
          submitButton.innerHTML = originalButton;
        }
      });
    },
  });
};

/* =========================================================
   Online orders
   ========================================================= */

const ORDER_STATUS_META = {
  pending: { label: 'Pending', tone: 'pending' },
  processing: { label: 'Processing', tone: 'processing' },
  shipped: { label: 'Shipped', tone: 'shipped' },
  completed: { label: 'Completed', tone: 'completed' },
  cancelled: { label: 'Cancelled', tone: 'cancelled' },
};

const PAYMENT_STATUS_META = {
  pending: { label: 'Payment pending', tone: 'pending' },
  paid: { label: 'Paid', tone: 'paid' },
  failed: { label: 'Failed', tone: 'failed' },
  refunded: { label: 'Refunded', tone: 'refunded' },
};

const orderStatusBadge = (status) => {
  const meta = ORDER_STATUS_META[status] || { label: status || 'Unknown', tone: 'pending' };
  return `<span class="status-badge ${meta.tone}">${escapeHTML(meta.label)}</span>`;
};

const paymentStatusBadge = (status) => {
  const meta = PAYMENT_STATUS_META[status] || {
    label: status || 'Unknown',
    tone: 'pending',
  };
  return `<span class="order-payment-badge ${meta.tone}">${escapeHTML(meta.label)}</span>`;
};

const renderOrderStats = (summary) => {
  const strip = $('#ordersStatsStrip');
  if (!strip) return;

  if (!summary) {
    strip.innerHTML = '';
    return;
  }

  strip.innerHTML = `
    <span class="mini-stat"><span class="dot"></span>All orders <strong>${formatNumber(
      summary.total
    )}</strong></span>
    <span class="mini-stat"><span class="dot amber"></span>Awaiting fulfilment <strong>${formatNumber(
      summary.awaitingFulfilment
    )}</strong></span>
    <span class="mini-stat"><span class="dot"></span>Paid revenue <strong>${money(
      summary.paidRevenue
    )}</strong></span>
    <span class="mini-stat">${icon('cash')} Order revenue <strong>${money(
      summary.revenue
    )}</strong></span>
  `;
};

const loadOrders = async (page = 1) => {
  if (!canManage()) {
    navigateTo('dashboard');
    return;
  }

  const tbody = $('#ordersTableBody');
  state.orders.loading = true;

  if (tbody) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8">
          <div class="table-loading"><span class="spinner"></span> Loading orders…</div>
        </td>
      </tr>
    `;
  }

  try {
    const response = await api.get('/orders', {
      params: {
        page,
        limit: 20,
        search: state.orders.filters.search,
        status: state.orders.filters.status,
        paymentStatus: state.orders.filters.paymentStatus,
      },
    });

    if (state.currentView !== 'orders') return;

    state.orders.items = response.data;
    state.orders.pagination = response.pagination;
    state.orders.summary = response.meta?.summary || null;
    renderOrders();
  } catch (error) {
    if (state.currentView !== 'orders') return;
    if (tbody) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8">
            <div class="error-state" style="min-height:200px;border:0">
              <div class="empty-icon">${icon('alert')}</div>
              <h3>Could not load orders</h3>
              <p>${escapeHTML(error.message || 'Please try again.')}</p>
              <button class="btn btn-primary" type="button" data-retry-orders>Try again</button>
            </div>
          </td>
        </tr>
      `;
    }
    $('#ordersPagination').innerHTML = '';
    $('#ordersResultCount').textContent = '';
  } finally {
    state.orders.loading = false;
  }
};

const renderOrders = () => {
  const { items, pagination, summary } = state.orders;
  const tbody = $('#ordersTableBody');
  const empty = $('#ordersEmpty');
  const tableWrap = $('#view-orders .table-wrap');

  renderOrderStats(summary);

  if (!items.length) {
    tbody.innerHTML = '';
    tableWrap.style.display = 'none';
    empty.hidden = false;
    $('#ordersResultCount').textContent = 'No orders found';
    $('#ordersPagination').innerHTML = '';
    return;
  }

  tableWrap.style.display = '';
  empty.hidden = true;

  tbody.innerHTML = items
    .map((order) => {
      const itemCount = (order.items || []).reduce(
        (total, item) => total + Number(item.quantity || 0),
        0
      );
      const payment = order.paymentMethod === 'card' ? 'Card' : 'Cash on delivery';
      return `
        <tr>
          <td>
            <div class="cell-title cell-mono">${escapeHTML(order.orderNo)}</div>
            <div class="cell-sub">${(order.items || []).length} line item${
              (order.items || []).length === 1 ? '' : 's'
            }</div>
          </td>
          <td>
            <div class="cell-title">${escapeHTML(formatDateTime(order.createdAt))}</div>
            <div class="cell-sub">${escapeHTML(formatDate(order.createdAt))}</div>
          </td>
          <td>
            <div class="cell-title">${escapeHTML(order.customer?.name || 'Customer')}</div>
            <div class="cell-sub">${escapeHTML(order.customer?.email || '')}</div>
            <div class="cell-sub">${escapeHTML(order.customer?.phone || '')}</div>
          </td>
          <td>${formatQuantity(itemCount)}</td>
          <td>
            <div class="cell-title">${escapeHTML(payment)}</div>
            ${paymentStatusBadge(order.paymentStatus)}
          </td>
          <td><span class="cell-title">${money(order.total)}</span></td>
          <td>${orderStatusBadge(order.status)}</td>
          <td>
            <div class="row-actions">
              <button class="btn btn-secondary btn-sm" type="button" data-view-order="${order._id}">
                ${icon('truck')} Manage
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  $('#ordersResultCount').textContent = `${formatNumber(pagination.total)} order${
    pagination.total === 1 ? '' : 's'
  }`;
  $('#ordersPagination').innerHTML = renderPagination(pagination, 'orders');
};

const orderTotalsHTML = (order) => `
  <div class="order-total-lines">
    <div><span>Subtotal</span><strong>${money(order.subtotal)}</strong></div>
    <div><span>Shipping</span><strong>${Number(order.shipping) > 0 ? money(order.shipping) : 'Free'}</strong></div>
    ${Number(order.tax) > 0 ? `<div><span>Tax</span><strong>${money(order.tax)}</strong></div>` : ''}
    <div class="order-total-grand"><span>Total</span><strong>${money(order.total)}</strong></div>
  </div>
`;

const openOrderModal = async (orderId) => {
  showToast('Loading order…', 'info');

  try {
    const response = await api.get(`/orders/${orderId}`);
    const order = response.data;

    const statusOptions = Object.entries(ORDER_STATUS_META)
      .map(
        ([value, meta]) =>
          `<option value="${value}" ${order.status === value ? 'selected' : ''}>${meta.label}</option>`
      )
      .join('');

    const paymentOptions = Object.entries(PAYMENT_STATUS_META)
      .map(
        ([value, meta]) =>
          `<option value="${value}" ${
            order.paymentStatus === value ? 'selected' : ''
          }>${meta.label}</option>`
      )
      .join('');

    const history = (order.statusHistory || [])
      .slice()
      .reverse()
      .map(
        (entry) => `
          <li>
            <span class="order-timeline-dot"></span>
            <div>
              <strong>${escapeHTML(
                (ORDER_STATUS_META[entry.status] || { label: entry.status }).label
              )}</strong>
              <span>${escapeHTML(formatDateTime(entry.changedAt))}${
                entry.changedBy ? ` · ${escapeHTML(entry.changedBy)}` : ''
              }</span>
              ${entry.note ? `<p>${escapeHTML(entry.note)}</p>` : ''}
            </div>
          </li>
        `
      )
      .join('');

    const body = `
      <div class="order-detail-head">
        <div>
          <span class="order-detail-eyebrow">Order</span>
          <h3 class="order-detail-no">${escapeHTML(order.orderNo)}</h3>
          <span class="cell-sub">Placed ${escapeHTML(formatDateTime(order.createdAt))}</span>
        </div>
        <div class="order-detail-badges">
          ${orderStatusBadge(order.status)}
          ${paymentStatusBadge(order.paymentStatus)}
        </div>
      </div>

      <div class="order-customer-grid">
        <div class="order-info-card">
          <span>Customer</span>
          <strong>${escapeHTML(order.customer.name)}</strong>
          <p>${escapeHTML(order.customer.email)}</p>
          <p>${escapeHTML(order.customer.phone)}</p>
        </div>
        <div class="order-info-card">
          <span>Deliver to</span>
          <strong>${escapeHTML(order.customer.address)}</strong>
          <p>${escapeHTML(
            [order.customer.city, order.customer.postalCode].filter(Boolean).join(', ') ||
              'City not provided'
          )}</p>
          <p>${escapeHTML(order.customer.note || 'No delivery notes')}</p>
        </div>
        <div class="order-info-card">
          <span>Payment</span>
          <strong>${order.paymentMethod === 'card' ? 'Card (demo gateway)' : 'Cash on delivery'}</strong>
          <p>Status: ${escapeHTML(order.paymentStatus)}</p>
          <p class="cell-mono">${escapeHTML(order.paymentReference || 'No reference yet')}</p>
        </div>
      </div>

      <div class="table-wrap order-items-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Item</th>
              <th class="align-right">Qty</th>
              <th class="align-right">Price</th>
              <th class="align-right">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            ${(order.items || [])
              .map(
                (item) => `
                  <tr>
                    <td>
                      <div class="cell-title">${escapeHTML(item.name)}</div>
                      <div class="cell-sub cell-mono">${escapeHTML(item.sku)} · ${escapeHTML(
                        item.unit || 'pcs'
                      )}</div>
                    </td>
                    <td class="align-right">${formatQuantity(item.quantity)}</td>
                    <td class="align-right">${money(item.price)}</td>
                    <td class="align-right">${money(item.subtotal)}</td>
                  </tr>
                `
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div class="order-detail-footer">
        <div class="order-history">
          <h4>Status history</h4>
          <ul>${history || '<li><div><strong>No history yet</strong></div></li>'}</ul>
        </div>
        ${orderTotalsHTML(order)}
      </div>

      <div class="order-actions-grid">
        <div class="order-action-card">
          <h4>${icon('truck')} Update fulfilment</h4>
          <label class="field-label" for="orderStatusSelect">Order status</label>
          <select class="select" id="orderStatusSelect">${statusOptions}</select>
          <label class="field-label" for="orderStatusNote">Internal note</label>
          <input class="input" id="orderStatusNote" maxlength="300"
            placeholder="e.g. Handed to courier" />
          <button class="btn btn-primary btn-block" type="button" data-order-status-submit>
            Update status
          </button>
        </div>
        <div class="order-action-card">
          <h4>${icon('card')} Payment status</h4>
          <label class="field-label" for="orderPaymentSelect">Payment</label>
          <select class="select" id="orderPaymentSelect">${paymentOptions}</select>
          <p class="field-hint">
            Card payments are validated and captured by the demo gateway. Only the
            reference is stored — never card details.
          </p>
          <button class="btn btn-secondary btn-block" type="button" data-order-payment-submit>
            Update payment
          </button>
        </div>
      </div>
    `;

    openModal({
      title: 'Order details',
      subtitle: 'Fulfil the order or correct the payment status.',
      body,
      footer: `
        <button class="btn btn-secondary" type="button" data-close-modal>Close</button>
        <button class="btn btn-primary" type="button" data-order-print>
          ${icon('printer')} Print packing slip
        </button>
      `,
      onMount: (modal, close) => {
        const statusButton = $('[data-order-status-submit]', modal);
        const paymentButton = $('[data-order-payment-submit]', modal);

        statusButton.addEventListener('click', async () => {
          statusButton.disabled = true;
          try {
            const update = await api.patch(`/orders/${order._id}/status`, {
              status: $('#orderStatusSelect', modal).value,
              note: $('#orderStatusNote', modal).value.trim(),
            });
            close();
            showToast(update.message || 'Order updated.');
            loadOrders(state.orders.pagination.page || 1);
          } catch (error) {
            showToast(error.message || 'Could not update the order.', 'error');
            statusButton.disabled = false;
          }
        });

        paymentButton.addEventListener('click', async () => {
          paymentButton.disabled = true;
          try {
            const update = await api.patch(`/orders/${order._id}/payment`, {
              paymentStatus: $('#orderPaymentSelect', modal).value,
            });
            close();
            showToast(update.message || 'Payment updated.');
            loadOrders(state.orders.pagination.page || 1);
          } catch (error) {
            showToast(error.message || 'Could not update the payment.', 'error');
            paymentButton.disabled = false;
          }
        });

        $('[data-order-print]', modal).addEventListener('click', () => {
          const slip = `
            <div class="receipt">
              <div class="receipt-head">
                <div>
                  <h2>Packing slip</h2>
                  <p>${escapeHTML(order.orderNo)} · ${escapeHTML(formatDateTime(order.createdAt))}</p>
                </div>
                <div class="receipt-brand"><strong>StockFlow</strong><span>Online order</span></div>
              </div>
              <div class="receipt-meta">
                <div><span>Customer</span><strong>${escapeHTML(order.customer.name)}</strong><p>${escapeHTML(
                  order.customer.phone
                )}</p></div>
                <div><span>Ship to</span><strong>${escapeHTML(order.customer.address)}</strong><p>${escapeHTML(
                  [order.customer.city, order.customer.postalCode].filter(Boolean).join(', ')
                )}</p></div>
              </div>
              <table class="receipt-table">
                <thead><tr><th>Item</th><th>Qty</th><th>Price</th></tr></thead>
                <tbody>
                  ${(order.items || [])
                    .map(
                      (item) => `
                        <tr>
                          <td>${escapeHTML(item.name)}<div class="receipt-item-sub cell-mono">${escapeHTML(
                            item.sku
                          )}</div></td>
                          <td style="text-align:center">${formatQuantity(item.quantity)}</td>
                          <td>${money(item.subtotal)}</td>
                        </tr>
                      `
                    )
                    .join('')}
                </tbody>
              </table>
              <div class="receipt-totals">
                <div class="receipt-total-line"><span>Total</span><span>${money(order.total)}</span></div>
              </div>
              <p class="receipt-foot">Thank you for shopping with StockFlow.</p>
            </div>
          `;
          printHTML(slip);
        });
      },
    });
  } catch (error) {
    showToast(error.message || 'Could not load the order.', 'error');
  }
};

const bindOrderControls = () => {
  const search = $('#ordersSearch');
  const status = $('#ordersStatus');
  const payment = $('#ordersPayment');

  const applyFilters = () => {
    state.orders.filters.search = search.value.trim();
    state.orders.filters.status = status.value;
    state.orders.filters.paymentStatus = payment.value;
    loadOrders(1);
  };

  search.addEventListener('input', debounce(applyFilters, 320));
  status.addEventListener('change', applyFilters);
  payment.addEventListener('change', applyFilters);

  $('#clearOrderFilters').addEventListener('click', () => {
    search.value = '';
    status.value = '';
    payment.value = '';
    applyFilters();
  });
};

/* =========================================================
   Audit logs
   ========================================================= */

const AUDIT_ACTION_LABELS = {
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'auth.login_failed': 'Failed sign-in',
  'auth.login_blocked': 'Blocked sign-in',
  'auth.register': 'Account created',
  'auth.password_change': 'Password changed',
  'auth.password_reset': 'Password reset',
  'auth.password_reset_request': 'Reset requested',
  'user.create': 'User created',
  'user.update': 'User updated',
  'user.profile': 'Profile updated',
  'product.create': 'Product created',
  'product.update': 'Product updated',
  'product.archive': 'Product archived',
  'product.restore': 'Product restored',
  'stock.adjust': 'Stock adjusted',
  'sale.create': 'Sale completed',
  'sale.void': 'Sale voided',
  'order.create': 'Order placed',
  'order.status': 'Order status',
  'order.payment': 'Order payment',
};

const auditActionLabel = (action) =>
  AUDIT_ACTION_LABELS[action] ||
  String(action || '')
    .replace(/[._]/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());

const auditActionTone = (action = '') => {
  if (action.includes('failed') || action.includes('blocked')) return 'danger';
  if (action.includes('void') || action.includes('cancel')) return 'warning';
  if (action.includes('create') || action.includes('login') || action.includes('paid')) {
    return 'success';
  }
  return 'info';
};

const renderAuditFilters = (meta) => {
  const actionSelect = $('#auditAction');
  const entitySelect = $('#auditEntity');
  if (!actionSelect || !entitySelect) return;

  const currentAction = actionSelect.value;
  const currentEntity = entitySelect.value;

  actionSelect.innerHTML = `
    <option value="">All actions</option>
    ${(meta?.actions || [])
      .map(
        (action) =>
          `<option value="${escapeHTML(action)}">${escapeHTML(auditActionLabel(action))}</option>`
      )
      .join('')}
  `;
  actionSelect.value = currentAction;

  entitySelect.innerHTML = `
    <option value="">All entities</option>
    ${(meta?.entityTypes || [])
      .map(
        (entity) =>
          `<option value="${escapeHTML(entity)}">${escapeHTML(entity)}</option>`
      )
      .join('')}
  `;
  entitySelect.value = currentEntity;
};

const loadAuditLogs = async (page = 1) => {
  if (!isAdmin()) {
    navigateTo('dashboard');
    return;
  }

  const tbody = $('#auditTableBody');
  state.audit.loading = true;

  if (tbody) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5">
          <div class="table-loading"><span class="spinner"></span> Loading audit history…</div>
        </td>
      </tr>
    `;
  }

  try {
    const response = await api.get('/audit-logs', {
      params: {
        page,
        limit: 25,
        search: state.audit.filters.search,
        action: state.audit.filters.action,
        entityType: state.audit.filters.entityType,
      },
    });

    if (state.currentView !== 'audit') return;

    state.audit.items = response.data;
    state.audit.pagination = response.pagination;
    state.audit.meta = response.meta || { actions: [], entityTypes: [] };
    renderAuditLogs();
    renderAuditFilters(state.audit.meta);
  } catch (error) {
    if (state.currentView !== 'audit') return;
    if (tbody) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5">
            <div class="error-state" style="min-height:200px;border:0">
              <div class="empty-icon">${icon('alert')}</div>
              <h3>Could not load audit logs</h3>
              <p>${escapeHTML(error.message || 'Please try again.')}</p>
              <button class="btn btn-primary" type="button" data-retry-audit>Try again</button>
            </div>
          </td>
        </tr>
      `;
    }
    $('#auditPagination').innerHTML = '';
    $('#auditResultCount').textContent = '';
  } finally {
    state.audit.loading = false;
  }
};

const renderAuditLogs = () => {
  const { items, pagination } = state.audit;
  const tbody = $('#auditTableBody');
  const empty = $('#auditEmpty');
  const tableWrap = $('#view-audit .table-wrap');

  if (!items.length) {
    tbody.innerHTML = '';
    tableWrap.style.display = 'none';
    empty.hidden = false;
    $('#auditResultCount').textContent = 'No audit entries found';
    $('#auditPagination').innerHTML = '';
    return;
  }

  tableWrap.style.display = '';
  empty.hidden = true;

  tbody.innerHTML = items
    .map((entry) => {
      const actorName = entry.actorName || 'System';
      const actorEmail = entry.actorEmail || '';
      const role = entry.actorRole || '';
      return `
        <tr>
          <td>
            <div class="cell-title">${escapeHTML(formatDateTime(entry.createdAt))}</div>
            <div class="cell-sub">${escapeHTML(formatDate(entry.createdAt))}</div>
          </td>
          <td>
            <div class="audit-actor">
              <span class="audit-avatar">${escapeHTML(initials(actorName))}</span>
              <div>
                <div class="cell-title">${escapeHTML(actorName)}</div>
                <div class="cell-sub">${escapeHTML(actorEmail)}</div>
              </div>
            </div>
            ${role ? `<span class="role-badge ${escapeHTML(role)}">${escapeHTML(role)}</span>` : ''}
          </td>
          <td>
            <span class="audit-action ${auditActionTone(entry.action)}">${escapeHTML(
              auditActionLabel(entry.action)
            )}</span>
            <div class="cell-sub cell-mono">${escapeHTML(entry.action)}</div>
          </td>
          <td>
            <div class="cell-title audit-description">${escapeHTML(
              entry.description || 'No description'
            )}</div>
            ${
              entry.entityType
                ? `<div class="cell-sub">${escapeHTML(entry.entityType)}${
                    entry.entityId ? ` · ${escapeHTML(entry.entityId)}` : ''
                  }</div>`
                : ''
            }
          </td>
          <td>
            <div class="cell-mono cell-sub">${escapeHTML(entry.ip || 'local')}</div>
            <div class="cell-sub audit-agent" title="${escapeHTML(
              entry.userAgent || ''
            )}">${escapeHTML(String(entry.userAgent || 'Unknown device').slice(0, 40))}</div>
          </td>
        </tr>
      `;
    })
    .join('');

  $('#auditResultCount').textContent = `${formatNumber(pagination.total)} entr${
    pagination.total === 1 ? 'y' : 'ies'
  }`;
  $('#auditPagination').innerHTML = renderPagination(pagination, 'audit');
};

const bindAuditControls = () => {
  const search = $('#auditSearch');
  const action = $('#auditAction');
  const entity = $('#auditEntity');

  const applyFilters = () => {
    state.audit.filters.search = search.value.trim();
    state.audit.filters.action = action.value;
    state.audit.filters.entityType = entity.value;
    loadAuditLogs(1);
  };

  search.addEventListener('input', debounce(applyFilters, 320));
  action.addEventListener('change', applyFilters);
  entity.addEventListener('change', applyFilters);

  $('#clearAuditFilters').addEventListener('click', () => {
    search.value = '';
    action.value = '';
    entity.value = '';
    state.audit.filters = { search: '', action: '', entityType: '' };
    loadAuditLogs(1);
  });
};

/* =========================================================
   Receipts
   ========================================================= */

const buildReceiptHTML = (sale) => {
  const payment = paymentMeta(sale.paymentMethod);
  const items = sale.items || [];
  const itemCount = items.reduce(
    (total, item) => total + Number(item.quantity || 0),
    0
  );

  return `
    <div class="receipt-paper">
      <div class="receipt-brand">
        <span class="receipt-logo">${icon('logo')}</span>
        <h3>StockFlow POS</h3>
        <p>Inventory &amp; Point of Sale</p>
      </div>

      ${
        sale.status === 'voided'
          ? '<div style="margin-top:12px;padding:7px;text-align:center;color:#b91c1c;background:#fee2e2;border-radius:6px;font-weight:700;letter-spacing:.08em">VOIDED SALE</div>'
          : ''
      }

      <div class="receipt-meta">
        <div><span>Invoice</span><strong>${escapeHTML(sale.invoiceNo)}</strong></div>
        <div><span>Date</span><strong>${escapeHTML(formatDateTime(sale.createdAt))}</strong></div>
        <div><span>Customer</span><strong>${escapeHTML(sale.customerName)}</strong></div>
        <div><span>Served by</span><strong>${escapeHTML(sale.cashier || 'Front desk')}</strong></div>
      </div>

      <table class="receipt-items">
        <thead>
          <tr><th>Item</th><th style="text-align:center">Qty</th><th>Amount</th></tr>
        </thead>
        <tbody>
          ${items
            .map(
              (item) => `
                <tr>
                  <td>
                    <div class="receipt-item-name">${escapeHTML(item.name)}</div>
                    <div class="receipt-item-sub">${money(item.price)} × ${formatQuantity(
                      item.quantity
                    )} ${escapeHTML(item.unit || '')}</div>
                  </td>
                  <td style="text-align:center">${formatQuantity(item.quantity)}</td>
                  <td>${money(item.subtotal)}</td>
                </tr>
              `
            )
            .join('')}
        </tbody>
      </table>

      <div class="receipt-totals">
        <div class="receipt-total-line"><span>Subtotal (${formatQuantity(
          itemCount
        )} ${itemCount === 1 ? 'item' : 'items'})</span><span>${money(
          sale.subtotal
        )}</span></div>
        ${
          Number(sale.discount) > 0
            ? `<div class="receipt-total-line"><span>Discount</span><span>−${money(
                sale.discount
              )}</span></div>`
            : ''
        }
        <div class="receipt-total-line"><span>Tax (${formatNumber(
          sale.taxRate
        )}%)</span><span>${money(sale.tax)}</span></div>
        <div class="receipt-total-line grand"><span>Total</span><span>${money(
          sale.total
        )}</span></div>
      </div>

      <div class="receipt-payment">
        <div><span>Payment method</span><strong>${escapeHTML(payment.label)}</strong></div>
        <div><span>Amount paid</span><span>${money(sale.amountPaid)}</span></div>
        ${
          Number(sale.changeDue) > 0
            ? `<div><span>Change</span><span>${money(sale.changeDue)}</span></div>`
            : ''
        }
      </div>

      ${
        sale.note
          ? `<div style="margin-top:10px;color:#64748b;font-size:9.5px;text-align:center">Note: ${escapeHTML(
              sale.note
            )}</div>`
          : ''
      }

      <div class="receipt-footer">
        <strong>Thank you for your purchase!</strong>
        Please keep this receipt for returns and exchanges.
      </div>
    </div>
  `;
};

const showReceipt = (sale, { justCompleted = false } = {}) => {
  const modal = openModal({
    title: justCompleted ? 'Payment successful' : 'Sale receipt',
    subtitle: `${sale.invoiceNo} · ${money(sale.total)}`,
    size: 'modal-sm',
    body: buildReceiptHTML(sale),
    footer: `
      <button class="btn btn-secondary" type="button" data-close-modal>Close</button>
      <button class="btn btn-secondary" type="button" id="receiptPrintBtn">
        ${icon('printer')} Print
      </button>
      <button class="btn btn-primary" type="button" id="receiptNewSaleBtn">
        ${icon('plus')} New sale
      </button>
    `,
    onMount: (modalElement, close) => {
      $('#receiptPrintBtn', modalElement).addEventListener('click', () => {
        printHTML(`<div class="receipt-print">${buildReceiptHTML(sale)}</div>`);
      });

      $('#receiptNewSaleBtn', modalElement).addEventListener('click', () => {
        close();
        if (state.currentView === 'pos') {
          loadPosProducts();
        } else {
          navigateTo('pos');
        }
      });
    },
  });

  return modal;
};

const findSaleInState = (id) => {
  const collections = [
    state.dashboard?.recentSales || [],
    state.sales.items || [],
    state.report.data?.sales || [],
  ];

  for (const collection of collections) {
    const found = collection.find((sale) => String(sale._id) === String(id));
    if (found) return found;
  }
  return null;
};

const openSaleById = async (id) => {
  const sale = findSaleInState(id);
  if (sale) {
    showReceipt(sale);
    return;
  }

  try {
    const response = await api.get(`/sales/${id}`);
    showReceipt(response.data);
  } catch (error) {
    showToast(error.message || 'Could not load the sale.', 'error');
  }
};

/* =========================================================
   Shared UI helpers & event delegation
   ========================================================= */

const bindDelegatedActions = () => {
  document.addEventListener('click', async (event) => {
    const addButton = event.target.closest('[data-add-to-cart]');
    if (addButton) {
      addToCart(addButton.dataset.addToCart);
      return;
    }

    const minusButton = event.target.closest('[data-cart-minus]');
    if (minusButton) {
      changeCartQuantity(minusButton.dataset.cartMinus, -1);
      return;
    }

    const plusButton = event.target.closest('[data-cart-plus]');
    if (plusButton) {
      changeCartQuantity(plusButton.dataset.cartPlus, 1);
      return;
    }

    const removeButton = event.target.closest('[data-cart-remove]');
    if (removeButton) {
      removeCartLine(removeButton.dataset.cartRemove);
      return;
    }

    const categoryButton = event.target.closest('[data-category]');
    if (categoryButton) {
      state.pos.category = categoryButton.dataset.category;
      renderPosCategories();
      renderPosProducts();
      return;
    }

    const pageButton = event.target.closest('[data-pager]');
    if (pageButton && !pageButton.disabled) {
      const page = Number(pageButton.dataset.page);
      if (pageButton.dataset.pager === 'products') loadProducts(page);
      if (pageButton.dataset.pager === 'sales') loadSales(page);
      if (pageButton.dataset.pager === 'orders') loadOrders(page);
      if (pageButton.dataset.pager === 'audit') loadAuditLogs(page);
      return;
    }

    const viewOrderButton = event.target.closest('[data-view-order]');
    if (viewOrderButton) {
      openOrderModal(viewOrderButton.dataset.viewOrder);
      return;
    }

    const editButton = event.target.closest('[data-edit-product]');
    if (editButton) {
      const product = state.products.items.find(
        (item) => String(item._id) === String(editButton.dataset.editProduct)
      );
      if (product) openProductModal(product);
      return;
    }

    const stockButton = event.target.closest('[data-adjust-stock]');
    if (stockButton) {
      const product = state.products.items.find(
        (item) => String(item._id) === String(stockButton.dataset.adjustStock)
      );
      if (product) openStockModal(product);
      return;
    }

    const archiveButton = event.target.closest('[data-archive-product]');
    if (archiveButton) {
      const product = state.products.items.find(
        (item) => String(item._id) === String(archiveButton.dataset.archiveProduct)
      );
      if (product) archiveProduct(product);
      return;
    }

    const restoreButton = event.target.closest('[data-restore-product]');
    if (restoreButton) {
      const product = state.products.items.find(
        (item) => String(item._id) === String(restoreButton.dataset.restoreProduct)
      );
      if (product) restoreProduct(product);
      return;
    }

    const viewSaleButton = event.target.closest('[data-view-sale]');
    if (viewSaleButton) {
      openSaleById(viewSaleButton.dataset.viewSale);
      return;
    }

    const voidSaleButton = event.target.closest('[data-void-sale]');
    if (voidSaleButton) {
      const sale = findSaleInState(voidSaleButton.dataset.voidSale);
      if (sale) voidSale(sale);
      return;
    }

    const goViewButton = event.target.closest('[data-go-view]');
    if (goViewButton) {
      navigateTo(goViewButton.dataset.goView);
      return;
    }

    if (event.target.closest('[data-retry-products]')) {
      loadProducts(state.products.pagination.page || 1);
      return;
    }
    if (event.target.closest('[data-retry-sales]')) {
      loadSales(state.sales.pagination.page || 1);
      return;
    }
    if (event.target.closest('[data-retry-pos]')) {
      loadPosProducts();
    }
    if (event.target.closest('[data-retry-orders]')) {
      loadOrders(state.orders.pagination.page || 1);
    }
    if (event.target.closest('[data-retry-audit]')) {
      loadAuditLogs(state.audit.pagination.page || 1);
    }
  });
};

const showFormError = (element, message) => {
  if (!element) return;
  element.textContent = message;
  element.classList.add('visible');
  element.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};

const hideFormError = (element) => {
  if (!element) return;
  element.textContent = '';
  element.classList.remove('visible');
};

const showFormSuccess = (element, message) => {
  if (!element) return;
  element.textContent = message;
  element.classList.add('visible');
};

const hideFormSuccess = (element) => {
  if (!element) return;
  element.textContent = '';
  element.classList.remove('visible');
};

const renderLoadError = (container, message, retry) => {
  container.innerHTML = `
    <div class="error-state">
      <div class="empty-icon">${icon('alert')}</div>
      <h3>Something went wrong</h3>
      <p>${escapeHTML(message)}</p>
      <button class="btn btn-primary" type="button">Try again</button>
    </div>
  `;
  container.querySelector('button')?.addEventListener('click', retry);
};

boot();
