// Public QR Portal – Borrow & Return (mobile-first)

let inventory = [];
let transactions = [];
let selectedReturnTx = null;

async function loadData() {
  try {
    const [invRes, txRes] = await Promise.all([
      fetch('/api/inventory'),
      fetch('/api/transactions')
    ]);
    inventory = await invRes.json();
    transactions = await txRes.json();
    populateBorrowSelect();
  } catch (e) {
    console.error('Load failed', e);
  }
}

function isCleaningItem(item) {
  const cat = (item.category || '').toLowerCase();
  const id = (item.id || '').toUpperCase();
  return cat === 'cleaning' || cat.includes('cleaning') || id.startsWith('CLN-');
}

function populateBorrowSelect() {
  const sel = document.getElementById('borrowItemId');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">— Select item —</option>';

  const available = inventory.filter(item => (Number(item.available) || 0) > 0);
  const ict = available.filter(i => !isCleaningItem(i));
  const cln = available.filter(isCleaningItem);

  function addGroup(label, list) {
    if (!list.length) return;
    const og = document.createElement('optgroup');
    og.label = label;
    list.forEach(item => {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.name + ' (' + item.available + ' available)';
      og.appendChild(opt);
    });
    sel.appendChild(og);
  }

  addGroup('💻 ICT Equipment', ict);
  addGroup('🧹 Classroom Cleaning Materials', cln);

  if (cur) sel.value = cur;
  updateBorrowHint();
}

function updateBorrowHint() {
  const id = document.getElementById('borrowItemId').value;
  const item = inventory.find(i => i.id === id);
  const hint = document.getElementById('borrowHint');
  if (!hint) return;
  if (item) {
    hint.textContent = item.available + ' of ' + item.total + ' available' + (item.location ? ' · ' + item.location : '');
    document.getElementById('borrowQty').max = item.available;
  } else {
    hint.textContent = '';
  }
}

function openBorrow() {
  const msg = document.getElementById('borrowMsg');
  msg.className = 'msg';
  msg.innerHTML = '';
  document.getElementById('borrowForm').reset();
  document.getElementById('borrowQty').value = 1;
  populateBorrowSelect();
  document.getElementById('borrowModal').classList.add('show');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('borrowerName').focus(), 280);
}

function openReturn() {
  const msg = document.getElementById('returnMsg');
  msg.className = 'msg';
  msg.innerHTML = '';
  document.getElementById('returnForm').reset();
  document.getElementById('returnTxId').value = '';
  document.getElementById('returnItemId').value = '';
  selectedReturnTx = null;
  document.getElementById('activeList').innerHTML =
    '<div class="empty-state">Type your name above</div>';
  document.getElementById('returnModal').classList.add('show');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('returnName').focus(), 280);
}


function openMaintain() {
  const msg = document.getElementById('mntMsg');
  msg.className = 'msg';
  msg.innerHTML = '';
  document.getElementById('maintainForm').reset();
  document.getElementById('maintainModal').classList.add('show');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('mntRoom').focus(), 280);
}

function closeModal(id) {
  document.getElementById(id).classList.remove('show');
  document.body.style.overflow = '';
}

function searchActiveBorrows() {
  const name = document.getElementById('returnName').value.trim().toLowerCase();
  const list = document.getElementById('activeList');
  if (!name || name.length < 2) {
    list.innerHTML = '<div class="empty-state">Type at least 2 letters of your name</div>';
    return;
  }
  const matches = transactions.filter(t =>
    t.type === 'BORROW' &&
    t.status === 'ACTIVE' &&
    (t.borrowerName || '').toLowerCase().includes(name)
  );
  if (!matches.length) {
    list.innerHTML = '<div class="empty-state">No active borrows found for this name</div>';
    return;
  }
  list.innerHTML = matches.map(tx => {
    const time = new Date(tx.timestamp).toLocaleDateString('en-PH', {
      month: 'short', day: 'numeric'
    });
    return (
      '<div class="active-item" data-txid="' + tx.id + '" onclick="selectActiveTx(\'' + tx.id + '\')">' +
        '<div>' +
          '<strong>' + (tx.itemName || tx.itemId) + '</strong>' +
          '<div style="font-size:0.75rem;color:#64748b;margin-top:2px;">Qty: ' + tx.quantity + ' · ' + time + '</div>' +
        '</div>' +
        '<span class="badge badge-amber">Active</span>' +
      '</div>'
    );
  }).join('');
}

function selectActiveTx(txId) {
  const tx = transactions.find(t => t.id === txId);
  if (!tx) return;
  selectedReturnTx = tx;
  document.getElementById('returnTxId').value = tx.id;
  document.getElementById('returnItemId').value = tx.itemId;
  document.getElementById('returnQty').value = tx.quantity;
  document.getElementById('returnQty').max = tx.quantity;
  document.querySelectorAll('.active-item').forEach(el => {
    el.classList.toggle('selected', el.dataset.txid === txId);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  loadData();

  const itemSel = document.getElementById('borrowItemId');
  if (itemSel) itemSel.addEventListener('change', updateBorrowHint);

  document.getElementById('borrowForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('borrowBtn');
    btn.disabled = true;
    btn.textContent = 'Submitting...';
    const data = {
      itemId: document.getElementById('borrowItemId').value,
      quantity: document.getElementById('borrowQty').value,
      borrowerName: document.getElementById('borrowerName').value.trim(),
      borrowerRole: document.getElementById('borrowerRole').value,
      department: document.getElementById('borrowerDept').value.trim(),
      purpose: document.getElementById('borrowPurpose').value.trim(),
      contact: document.getElementById('borrowContact').value.trim()
    };
    try {
      const res = await fetch('/api/borrow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      const result = await res.json();
      const msg = document.getElementById('borrowMsg');
      if (result.success) {
        msg.className = 'msg msg-success show';
        msg.innerHTML =
          '<div class="success-icon">✓</div>' +
          '<strong>Borrow successful!</strong><br>' +
          'TX: <strong>' + result.transaction.id + '</strong><br>' +
          'Remaining in stock: ' + result.remaining +
          '<br><small>Makikita na ito sa system dashboard.</small>';
        await loadData();
        setTimeout(() => closeModal('borrowModal'), 2400);
      } else {
        msg.className = 'msg msg-error show';
        msg.textContent = result.error || 'Something went wrong.';
      }
    } catch (err) {
      const msg = document.getElementById('borrowMsg');
      msg.className = 'msg msg-error show';
      msg.textContent = 'Network error. Check connection and try again.';
    }
    btn.disabled = false;
    btn.textContent = 'Submit Borrow';
  });

  document.getElementById('returnForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!document.getElementById('returnItemId').value) {
      const msg = document.getElementById('returnMsg');
      msg.className = 'msg msg-error show';
      msg.textContent = 'Please select your borrow from the list above.';
      return;
    }
    const btn = document.getElementById('returnBtn');
    btn.disabled = true;
    btn.textContent = 'Processing...';
    const data = {
      itemId: document.getElementById('returnItemId').value,
      quantity: document.getElementById('returnQty').value,
      condition: document.getElementById('returnCondition').value,
      transactionId: document.getElementById('returnTxId').value || null,
      notes: document.getElementById('returnNotes').value.trim()
    };
    try {
      const res = await fetch('/api/return', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      const result = await res.json();
      const msg = document.getElementById('returnMsg');
      if (result.success) {
        msg.className = 'msg msg-success show';
        msg.innerHTML =
          '<div class="success-icon">✓</div>' +
          '<strong>Return recorded!</strong><br>' +
          'Available now: ' + result.remaining +
          '<br><small>Makikita na ito sa system dashboard.</small>';
        await loadData();
        setTimeout(() => closeModal('returnModal'), 2400);
      } else {
        msg.className = 'msg msg-error show';
        msg.textContent = result.error || 'Something went wrong.';
      }
    } catch (err) {
      const msg = document.getElementById('returnMsg');
      msg.className = 'msg msg-error show';
      msg.textContent = 'Network error. Check connection and try again.';
    }
    btn.disabled = false;
    btn.textContent = 'Confirm Return';
  });

  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', e => {
      if (e.target === overlay) closeModal(overlay.id);
    });
  });

  document.getElementById('maintainForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('mntBtn');
    btn.disabled = true;
    btn.textContent = 'Submitting...';
    const data = {
      reporterName: document.getElementById('mntName').value.trim(),
      room: document.getElementById('mntRoom').value.trim(),
      issueType: document.getElementById('mntIssueType').value,
      priority: document.getElementById('mntPriority').value,
      description: document.getElementById('mntDesc').value.trim()
    };
    try {
      const res = await fetch('/api/maintenance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      const result = await res.json();
      const msg = document.getElementById('mntMsg');
      if (result.success) {
        msg.className = 'msg msg-success show';
        msg.innerHTML =
          '<div class="success-icon">✓</div>' +
          '<strong>Report submitted!</strong><br>' +
          'ID: <strong>' + result.report.id + '</strong><br>' +
          'Room: ' + result.report.room +
          '<br><small>Makikita na ito sa system dashboard.</small>';
        setTimeout(() => closeModal('maintainModal'), 2400);
      } else {
        msg.className = 'msg msg-error show';
        msg.textContent = result.error || 'Something went wrong.';
      }
    } catch (err) {
      const msg = document.getElementById('mntMsg');
      msg.className = 'msg msg-error show';
      msg.textContent = 'Network error. Check connection and try again.';
    }
    btn.disabled = false;
    btn.textContent = 'Submit Report';
  });

  // Escape key closes modal
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeModal('borrowModal');
      closeModal('returnModal');
      closeModal('maintainModal');
    }
  });
});
