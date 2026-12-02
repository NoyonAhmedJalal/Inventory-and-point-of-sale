const takaFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'BDT',
  currencyDisplay: 'narrowSymbol',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const compactTakaFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'BDT',
  currencyDisplay: 'narrowSymbol',
  notation: 'compact',
  maximumFractionDigits: 1,
});

const numberFormatter = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 2,
});

export const money = (value) => takaFormatter.format(Number(value) || 0);

export const compactMoney = (value) => {
  const amount = Number(value) || 0;
  return Math.abs(amount) < 1000 ? money(amount) : compactTakaFormatter.format(amount);
};

export const formatNumber = (value) => numberFormatter.format(Number(value) || 0);

export const formatQuantity = (value) => {
  const number = Number(value) || 0;
  return Number.isInteger(number)
    ? String(number)
    : number.toLocaleString('en-US', { maximumFractionDigits: 3 });
};

export const round2 = (value) =>
  Math.round((Number(value) + Number.EPSILON) * 100) / 100;

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const escapeHTML = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

export const icon = (name, className = '') =>
  `<svg class="icon ${className}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;

export const initials = (value, count = 2) => {
  const parts = String(value || '?')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, count).toUpperCase();
  return parts
    .slice(0, count)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
};

export const todayKey = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const parseDateKey = (key) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key || ''))) return null;
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
};

export const formatLongDate = (value) => {
  const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? parseDateKey(value)
    : new Date(value);
  if (!date || Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
};

export const formatDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

export const formatDateTime = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

export const formatTime = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
};

export const formatHour = (hour) => {
  if (hour === 0) return '12a';
  if (hour === 12) return '12p';
  return hour > 12 ? `${hour - 12}p` : `${hour}a`;
};

export const weekdayShort = (key) => {
  const date = parseDateKey(key);
  if (!date) return '';
  return date.toLocaleDateString('en-US', { weekday: 'short' });
};

export const paymentMeta = (method) => {
  const map = {
    cash: { label: 'Cash', icon: 'cash' },
    card: { label: 'Card', icon: 'card' },
    upi: { label: 'UPI', icon: 'phone' },
    bank: { label: 'Bank', icon: 'wallet' },
  };
  return map[method] || { label: method || 'Other', icon: 'wallet' };
};

export const productStatus = (product) => {
  if (Number(product.stock) <= 0) return 'out';
  if (Number(product.stock) <= Number(product.lowStockThreshold)) return 'low';
  return 'healthy';
};

export const statusLabel = (status) =>
  status === 'out' ? 'Out of stock' : status === 'low' ? 'Low stock' : 'In stock';

export const debounce = (fn, wait = 300) => {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
};

export const showToast = (message, type = 'success') => {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const toastIcon = type === 'error' ? 'alert' : type === 'info' ? 'alert' : 'check';
  toast.innerHTML = `
    <span class="toast-icon">${icon(toastIcon)}</span>
    <div class="toast-content">${escapeHTML(message)}</div>
  `;
  container.appendChild(toast);

  const remove = () => {
    toast.classList.add('removing');
    setTimeout(() => toast.remove(), 210);
  };

  setTimeout(remove, type === 'error' ? 5200 : 3600);
  toast.addEventListener('click', remove);
};

let activeModalClose = null;

/**
 * Opens a modal and returns helpers. onClose runs for every close path,
 * including the X button, backdrop and Escape key.
 */
export const openModal = ({
  title,
  subtitle = '',
  body = '',
  footer = '',
  size = '',
  onMount,
  onClose,
}) => {
  if (activeModalClose) activeModalClose();

  const root = document.getElementById('modalRoot');
  root.innerHTML = `
    <div class="modal-backdrop" data-modal-backdrop>
      <div class="modal ${size}" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
        <div class="modal-header">
          <div>
            <h2 id="modalTitle">${escapeHTML(title)}</h2>
            ${subtitle ? `<p>${escapeHTML(subtitle)}</p>` : ''}
          </div>
          <button class="modal-close" type="button" data-close-modal aria-label="Close dialog">
            ${icon('x')}
          </button>
        </div>
        <div class="modal-body">${body}</div>
        ${footer ? `<div class="modal-footer">${footer}</div>` : ''}
      </div>
    </div>
  `;

  document.body.classList.add('modal-open');
  const modal = root.querySelector('.modal');
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    root.innerHTML = '';
    document.body.classList.remove('modal-open');
    document.removeEventListener('keydown', handleKeydown);
    if (activeModalClose === close) activeModalClose = null;
    onClose?.();
  };

  const handleKeydown = (event) => {
    if (event.key === 'Escape') close();
  };

  activeModalClose = close;
  document.addEventListener('keydown', handleKeydown);

  root.querySelectorAll('[data-close-modal]').forEach((button) => {
    button.addEventListener('click', close);
  });

  root.querySelector('[data-modal-backdrop]')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) close();
  });

  onMount?.(modal, close);

  setTimeout(() => {
    const focusTarget = modal.querySelector(
      'input:not([type="hidden"]):not([disabled]), select, textarea, .modal-footer .btn-primary'
    );
    focusTarget?.focus();
  }, 60);

  return { modal, close };
};

export const confirmAction = ({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  iconName = 'alert',
}) =>
  new Promise((resolve) => {
    let settled = false;

    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    const modal = openModal({
      title,
      size: 'modal-sm',
      body: `
        <div class="modal-icon ${danger ? 'danger' : ''}">${icon(iconName)}</div>
        <div class="confirm-copy">${message}</div>
        <div class="confirm-actions">
          <button class="btn btn-secondary" type="button" data-cancel>${escapeHTML(cancelLabel)}</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-confirm>
            ${escapeHTML(confirmLabel)}
          </button>
        </div>
      `,
      onMount: (modalElement) => {
        modalElement.querySelector('[data-cancel]')?.addEventListener('click', () => {
          finish(false);
          modal.close();
        });
        modalElement.querySelector('[data-confirm]')?.addEventListener('click', () => {
          finish(true);
          modal.close();
        });
      },
      onClose: () => finish(false),
    });

    return modal;
  });

export const renderPagination = (pagination, pager) => {
  const { page = 1, pages = 1 } = pagination || {};
  if (pages <= 1) return '';

  const pageNumbers = [];
  const start = Math.max(1, page - 2);
  const end = Math.min(pages, page + 2);

  for (let index = start; index <= end; index += 1) {
    pageNumbers.push(index);
  }

  return `
    <button class="page-btn" type="button" data-pager="${pager}" data-page="${page - 1}" ${
      page <= 1 ? 'disabled' : ''
    } aria-label="Previous page">${icon('chevron-left')}</button>
    ${start > 1 ? `<span class="page-btn" aria-hidden="true">…</span>` : ''}
    ${pageNumbers
      .map(
        (number) => `
          <button class="page-btn ${number === page ? 'active' : ''}" type="button"
            data-pager="${pager}" data-page="${number}">${number}</button>
        `
      )
      .join('')}
    ${end < pages ? `<span class="page-btn" aria-hidden="true">…</span>` : ''}
    <button class="page-btn" type="button" data-pager="${pager}" data-page="${page + 1}" ${
      page >= pages ? 'disabled' : ''
    } aria-label="Next page">${icon('chevron-right')}</button>
  `;
};

export const printHTML = (html) => {
  const root = document.getElementById('printRoot');
  if (!root) return;
  root.innerHTML = html;

  const cleanup = () => {
    root.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup);
  window.print();
};

export const paymentIcon = (method) => paymentMeta(method).icon;
