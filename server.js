/**
 * Project SINOP - ICT Property Borrowing & Inventory System
 * Alangilan Senior High School
 * Zero-cost Node.js implementation (no external deps beyond Node built-ins)
 * Similar to clinic check-in: scan QR → fill form → system updates
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const querystring = require('querystring');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const INVENTORY_FILE = path.join(DATA_DIR, 'inventory.json');
const TRANSACTIONS_FILE = path.join(DATA_DIR, 'transactions.json');
const MAINTENANCE_FILE = path.join(DATA_DIR, 'maintenance.json');

// Live dashboard updates (SSE) — only when data changes
const sseClients = new Set();
function broadcastUpdate(reason) {
  const payload = `data: ${JSON.stringify({ type: 'update', reason: reason || 'change', at: Date.now() })}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch (e) { sseClients.delete(res); }
  }
}

// Default sample ICT inventory (customize as needed)
const DEFAULT_INVENTORY = [
  // ICT
  { id: 'TAB-001', name: 'Android Tablet (Lenovo)', category: 'Tablet', total: 20, available: 20, location: 'ICT Laboratory', qrCode: 'TAB-001' },
  { id: 'TAB-002', name: 'iPad (10th Gen)', category: 'Tablet', total: 10, available: 10, location: 'ICT Laboratory', qrCode: 'TAB-002' },
  { id: 'LAP-001', name: 'Laptop (Acer Aspire)', category: 'Laptop', total: 15, available: 15, location: 'ICT Laboratory', qrCode: 'LAP-001' },
  { id: 'LAP-002', name: 'Laptop (HP Pavilion)', category: 'Laptop', total: 8, available: 8, location: 'ICT Laboratory', qrCode: 'LAP-002' },
  { id: 'PRJ-001', name: 'Projector (Epson)', category: 'Projector', total: 6, available: 6, location: 'Supply Office', qrCode: 'PRJ-001' },
  { id: 'SPK-001', name: 'Bluetooth Speaker', category: 'Audio', total: 12, available: 12, location: 'ICT Laboratory', qrCode: 'SPK-001' },
  { id: 'CAM-001', name: 'Document Camera', category: 'Camera', total: 4, available: 4, location: 'ICT Laboratory', qrCode: 'CAM-001' },
  { id: 'CHR-001', name: 'Charging Cart (Tablet)', category: 'Accessory', total: 3, available: 3, location: 'ICT Laboratory', qrCode: 'CHR-001' },
  // Classroom Cleaning Materials
  { id: 'CLN-001', name: 'Floor Wax', category: 'Classroom Cleaning Materials', total: 10, available: 10, location: 'Supply Office', qrCode: 'CLN-001' },
  { id: 'CLN-002', name: 'Dust Pan', category: 'Classroom Cleaning Materials', total: 15, available: 15, location: 'Supply Office', qrCode: 'CLN-002' },
  { id: 'CLN-003', name: 'Walis Tambo (Soft Broom)', category: 'Classroom Cleaning Materials', total: 20, available: 20, location: 'Supply Office', qrCode: 'CLN-003' },
  { id: 'CLN-004', name: 'Walis Tingting (Stick Broom)', category: 'Classroom Cleaning Materials', total: 20, available: 20, location: 'Supply Office', qrCode: 'CLN-004' },
  { id: 'CLN-005', name: 'Toilet Bowl Cleaner (Domex / Zonrox Toilet)', category: 'Classroom Cleaning Materials', total: 12, available: 12, location: 'Supply Office', qrCode: 'CLN-005' },
  { id: 'CLN-006', name: 'Disinfectant Bleach (Zonrox)', category: 'Classroom Cleaning Materials', total: 8, available: 8, location: 'Supply Office', qrCode: 'CLN-006' },
  { id: 'CLN-007', name: 'Mop / Lampaso', category: 'Classroom Cleaning Materials', total: 12, available: 12, location: 'Supply Office', qrCode: 'CLN-007' },
  { id: 'CLN-008', name: 'Rag / Basahan', category: 'Classroom Cleaning Materials', total: 30, available: 30, location: 'Supply Office', qrCode: 'CLN-008' },
  { id: 'CLN-009', name: 'Trash Bag / Plastic Basura', category: 'Classroom Cleaning Materials', total: 50, available: 50, location: 'Supply Office', qrCode: 'CLN-009' },
  { id: 'CLN-010', name: 'Glass Cleaner (Joy Glass / Mr. Muscle Glass)', category: 'Classroom Cleaning Materials', total: 8, available: 8, location: 'Supply Office', qrCode: 'CLN-010' },
  { id: 'CLN-011', name: 'Hand Soap / Dishwashing Liquid', category: 'Classroom Cleaning Materials', total: 15, available: 15, location: 'Supply Office', qrCode: 'CLN-011' },
  { id: 'CLN-012', name: 'Scrub Brush / Bathroom Brush', category: 'Classroom Cleaning Materials', total: 10, available: 10, location: 'Supply Office', qrCode: 'CLN-012' }
];

function loadJSON(file, defaultValue) {
  try {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch (e) {
    console.error('Error loading', file, e.message);
  }
  return defaultValue;
}

function saveJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

// Initialize data if missing
if (!fs.existsSync(INVENTORY_FILE)) {
  saveJSON(INVENTORY_FILE, DEFAULT_INVENTORY);
} else {
  // Merge NEW default items only (never overwrite existing stock / custom items)
  try {
    const existing = JSON.parse(fs.readFileSync(INVENTORY_FILE, 'utf8')) || [];
    const ids = new Set(existing.map(i => i.id));
    let added = 0;
    for (const item of DEFAULT_INVENTORY) {
      if (!ids.has(item.id)) {
        existing.push({ ...item });
        added++;
      }
    }
    // Rename legacy "Cleaning" category → Classroom Cleaning Materials (CLN-* only)
    let renamed = 0;
    existing.forEach(it => {
      const id = (it.id || '').toUpperCase();
      const cat = (it.category || '').trim();
      if (id.startsWith('CLN-') || cat.toLowerCase() === 'cleaning') {
        if (cat !== 'Classroom Cleaning Materials') {
          it.category = 'Classroom Cleaning Materials';
          renamed++;
        }
      }
    });
    if (added > 0 || renamed > 0) {
      saveJSON(INVENTORY_FILE, existing);
      if (added) console.log('Merged', added, 'new default inventory item(s).');
      if (renamed) console.log('Updated', renamed, 'item(s) to category Classroom Cleaning Materials.');
    }
  } catch (e) {
    console.error('Inventory merge skipped:', e.message);
  }
}
if (!fs.existsSync(TRANSACTIONS_FILE)) {
  saveJSON(TRANSACTIONS_FILE, []);
}
if (!fs.existsSync(MAINTENANCE_FILE)) {
  saveJSON(MAINTENANCE_FILE, []);
}

function getInventory() {
  const raw = loadJSON(INVENTORY_FILE, DEFAULT_INVENTORY);
  // Always coerce numbers so totals never become string-concatenated
  return (raw || []).map(item => ({
    ...item,
    total: Number(item.total) || 0,
    available: Number(item.available) || 0
  }));
}

function getTransactions() {
  return loadJSON(TRANSACTIONS_FILE, []);
}
function getMaintenance() {
  return loadJSON(MAINTENANCE_FILE, []);
}

function generateId() {
  return crypto.randomBytes(6).toString('hex').toUpperCase();
}

// Simple MIME types
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function send(res, status, body, type = 'text/html; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(body);
}

function sendJSON(res, status, data) {
  send(res, status, JSON.stringify(data), 'application/json');
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 1e6) reject(new Error('Too large')); });
    req.on('end', () => {
      try {
        const contentType = req.headers['content-type'] || '';
        if (contentType.includes('application/json')) {
          resolve(JSON.parse(body || '{}'));
        } else {
          resolve(querystring.parse(body));
        }
      } catch (e) {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

// ========== ROUTES ==========

async function handleRequest(req, res) {
  const base = 'http://' + (req.headers.host || 'localhost');
  let parsed;
  try {
    parsed = new URL(req.url, base);
  } catch (e) {
    res.writeHead(400);
    return res.end('Bad Request');
  }
  const pathname = parsed.pathname;
  const method = req.method;

  // CORS preflight
  if (method === 'OPTIONS') {
    return send(res, 204, '');
  }

  // API: Live updates stream (dashboard listens; fires only on real changes)
  if (pathname === '/api/events' && method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });
    res.write(': connected\n\n');
    sseClients.add(res);
    req.on('close', () => { sseClients.delete(res); });
    return;
  }

  // API: Get inventory
  if (pathname === '/api/inventory' && method === 'GET') {
    return sendJSON(res, 200, getInventory());
  }

  // API: Get transactions (recent)
  if (pathname === '/api/transactions' && method === 'GET') {
    const txs = getTransactions().slice(-50).reverse();
    return sendJSON(res, 200, txs);
  }

  // API: Borrow item
  if (pathname === '/api/borrow' && method === 'POST') {
    try {
      const body = await parseBody(req);
      const { itemId, borrowerName, borrowerRole, department, purpose, quantity = 1, contact } = body;
      const qty = parseInt(quantity) || 1;

      if (!itemId || !borrowerName) {
        return sendJSON(res, 400, { error: 'Item ID and Borrower Name are required' });
      }

      const inventory = getInventory();
      const item = inventory.find(i => i.id === itemId);
      if (!item) {
        return sendJSON(res, 404, { error: 'Item not found' });
      }
      if (item.available < qty) {
        return sendJSON(res, 400, { error: `Only ${item.available} available` });
      }

      item.available = Math.max(0, (Number(item.available) || 0) - qty);
      item.total = Number(item.total) || 0;
      saveJSON(INVENTORY_FILE, inventory);

      const tx = {
        id: generateId(),
        type: 'BORROW',
        itemId,
        itemName: item.name,
        quantity: qty,
        borrowerName,
        borrowerRole: borrowerRole || 'Teacher',
        department: department || '',
        purpose: purpose || '',
        contact: contact || '',
        timestamp: new Date().toISOString(),
        status: 'ACTIVE'
      };
      const txs = getTransactions();
      txs.push(tx);
      saveJSON(TRANSACTIONS_FILE, txs);

      broadcastUpdate('borrow');
      return sendJSON(res, 200, { success: true, transaction: tx, remaining: item.available });
    } catch (e) {
      return sendJSON(res, 500, { error: e.message });
    }
  }

  // API: Return item
  if (pathname === '/api/return' && method === 'POST') {
    try {
      const body = await parseBody(req);
      const { transactionId, itemId, quantity = 1, condition = 'Good', notes } = body;
      const qty = parseInt(quantity) || 1;

      const inventory = getInventory();
      const item = inventory.find(i => i.id === itemId);
      if (!item) {
        return sendJSON(res, 404, { error: 'Item not found' });
      }

      item.total = Number(item.total) || 0;
      item.available = Math.min(item.total, (Number(item.available) || 0) + qty);
      saveJSON(INVENTORY_FILE, inventory);

      const txs = getTransactions();
      if (transactionId) {
        const tx = txs.find(t => t.id === transactionId);
        if (tx) {
          tx.status = 'RETURNED';
          tx.returnTimestamp = new Date().toISOString();
          tx.returnCondition = condition;
          tx.returnNotes = notes || '';
        }
      }

      const returnTx = {
        id: generateId(),
        type: 'RETURN',
        itemId,
        itemName: item ? item.name : '',
        quantity: qty,
        condition,
        notes: notes || '',
        timestamp: new Date().toISOString(),
        relatedTransactionId: transactionId || null
      };
      txs.push(returnTx);
      saveJSON(TRANSACTIONS_FILE, txs);

      broadcastUpdate('return');
      return sendJSON(res, 200, { success: true, remaining: item.available });
    } catch (e) {
      return sendJSON(res, 500, { error: e.message });
    }
  }

  // API: Add / Update inventory item (admin)
  if (pathname === '/api/inventory' && method === 'POST') {
    try {
      const body = await parseBody(req);
      const inventory = getInventory();
      const totalNum = Math.max(0, parseInt(body.total, 10) || 0);
      let availableNum = body.available !== undefined && body.available !== ''
        ? Math.max(0, parseInt(body.available, 10) || 0)
        : totalNum;
      if (availableNum > totalNum) availableNum = totalNum;

      if (body.id) {
        const idx = inventory.findIndex(i => i.id === body.id);
        if (idx >= 0) {
          inventory[idx] = {
            ...inventory[idx],
            name: body.name || inventory[idx].name,
            category: body.category || inventory[idx].category,
            total: totalNum || Number(inventory[idx].total) || 1,
            available: body.available !== undefined && body.available !== ''
              ? availableNum
              : Math.min(Number(inventory[idx].available) || 0, totalNum || Number(inventory[idx].total) || 1),
            location: body.location || inventory[idx].location || 'ICT Laboratory',
            qrCode: body.id
          };
          // re-clamp
          inventory[idx].total = Number(inventory[idx].total) || 0;
          inventory[idx].available = Math.min(Number(inventory[idx].available) || 0, inventory[idx].total);
        } else {
          inventory.push({
            id: body.id,
            name: body.name || 'New Item',
            category: body.category || 'ICT',
            total: totalNum || 1,
            available: availableNum || totalNum || 1,
            location: body.location || 'ICT Laboratory',
            qrCode: body.id
          });
        }
      } else {
        const newId = (body.category || 'ICT').substring(0, 3).toUpperCase() + '-' + String(inventory.length + 1).padStart(3, '0');
        inventory.push({
          id: newId,
          name: body.name || 'New Item',
          category: body.category || 'ICT',
          total: totalNum || 1,
          available: availableNum || totalNum || 1,
          location: body.location || 'ICT Laboratory',
          qrCode: newId
        });
      }
      // Final sanitize before save
      inventory.forEach(it => {
        it.total = Number(it.total) || 0;
        it.available = Number(it.available) || 0;
        if (it.available > it.total) it.available = it.total;
      });
      saveJSON(INVENTORY_FILE, inventory);
      broadcastUpdate('inventory');
      return sendJSON(res, 200, { success: true, inventory });
    } catch (e) {
      return sendJSON(res, 500, { error: e.message });
    }
  }


  // API: Delete inventory item
  if (pathname === '/api/inventory/delete' && method === 'POST') {
    try {
      const body = await parseBody(req);
      const id = (body.id || body.itemId || '').trim();
      if (!id) return sendJSON(res, 400, { error: 'Item ID required' });

      const inventory = getInventory();
      const idx = inventory.findIndex(i => i.id === id);
      if (idx < 0) return sendJSON(res, 404, { error: 'Item not found' });

      const item = inventory[idx];
      const tot = Number(item.total) || 0;
      const avail = Number(item.available) || 0;
      if (tot - avail > 0) {
        return sendJSON(res, 400, {
          error: 'Cannot delete: item still has active borrows. Return them first.'
        });
      }

      inventory.splice(idx, 1);
      saveJSON(INVENTORY_FILE, inventory);
      broadcastUpdate('inventory');
      return sendJSON(res, 200, { success: true, deleted: id });
    } catch (e) {
      return sendJSON(res, 500, { error: e.message });
    }
  }

  // API: Maintenance reports (room-based)
  if (pathname === '/api/maintenance' && method === 'GET') {
    return sendJSON(res, 200, getMaintenance());
  }

  if (pathname === '/api/maintenance' && method === 'POST') {
    try {
      const body = await parseBody(req);
      const { reporterName, room, issueType, description, priority } = body;
      if (!room || !issueType) {
        return sendJSON(res, 400, { error: 'Room and issue type are required.' });
      }
      const reports = getMaintenance();
      const report = {
        id: 'MNT-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
        reporterName: reporterName || 'Anonymous',
        room: String(room).trim(),
        issueType: String(issueType).trim(),
        description: (description || '').trim(),
        priority: priority || 'Normal',
        status: 'OPEN',
        timestamp: new Date().toISOString()
      };
      reports.unshift(report);
      saveJSON(MAINTENANCE_FILE, reports);
      broadcastUpdate('maintenance');
      return sendJSON(res, 200, { success: true, report });
    } catch (e) {
      return sendJSON(res, 500, { error: e.message });
    }
  }

  if (pathname === '/api/maintenance/resolve' && method === 'POST') {
    try {
      const body = await parseBody(req);
      const { id, status } = body;
      const reports = getMaintenance();
      const idx = reports.findIndex(r => r.id === id);
      if (idx === -1) return sendJSON(res, 404, { error: 'Report not found' });
      reports[idx].status = status || 'RESOLVED';
      reports[idx].resolvedAt = new Date().toISOString();
      saveJSON(MAINTENANCE_FILE, reports);
      broadcastUpdate('maintenance-resolve');
      return sendJSON(res, 200, { success: true, report: reports[idx] });
    } catch (e) {
      return sendJSON(res, 500, { error: e.message });
    }
  }


  // API: Delete a transaction
  if (pathname === '/api/transactions/delete' && method === 'POST') {
    try {
      const body = await parseBody(req);
      const { id } = body;
      if (!id) return sendJSON(res, 400, { error: 'Missing id' });
      let txs = getTransactions();
      const idx = txs.findIndex(t => t.id === id);
      if (idx === -1) return sendJSON(res, 404, { error: 'Transaction not found' });
      const tx = txs[idx];
      // If active borrow, restore stock
      if (tx.type === 'BORROW' && tx.status === 'ACTIVE') {
        const inventory = getInventory();
        const item = inventory.find(i => i.id === tx.itemId);
        if (item) {
          item.available = Math.min(item.total, (item.available || 0) + (tx.quantity || 1));
          saveJSON(INVENTORY_FILE, inventory);
        }
      }
      txs.splice(idx, 1);
      saveJSON(TRANSACTIONS_FILE, txs);
      broadcastUpdate('tx-delete');
      return sendJSON(res, 200, { success: true });
    } catch (e) {
      return sendJSON(res, 500, { error: e.message });
    }
  }

  // API: Delete maintenance report
  if (pathname === '/api/maintenance/delete' && method === 'POST') {
    try {
      const body = await parseBody(req);
      const { id } = body;
      if (!id) return sendJSON(res, 400, { error: 'Missing id' });
      let reports = getMaintenance();
      const idx = reports.findIndex(r => r.id === id);
      if (idx === -1) return sendJSON(res, 404, { error: 'Report not found' });
      reports.splice(idx, 1);
      saveJSON(MAINTENANCE_FILE, reports);
      broadcastUpdate('mnt-delete');
      return sendJSON(res, 200, { success: true });
    } catch (e) {
      return sendJSON(res, 500, { error: e.message });
    }
  }

  // API: Generate QR URL (uses external free QR API for simplicity)
  if (pathname === '/api/qr' && method === 'GET') {
    const text = parsed.searchParams.get('text') || 'https://example.com';
    const size = parsed.searchParams.get('size') || '200';
    // Redirect to free QR service (or return the URL for frontend to use)
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(text)}`;
    return sendJSON(res, 200, { qrUrl, text });
  }

  // Serve static files from public/
  let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    return send(res, 403, 'Forbidden');
  }

  // Special routes that map to HTML pages
  if (pathname === '/portal' || pathname === '/scan' || pathname === '/borrow' || pathname === '/return') {
    filePath = path.join(PUBLIC_DIR, 'portal.html');
  } else if (pathname === '/admin' || pathname === '/admin.html' || pathname === '/dashboard') {
    filePath = path.join(PUBLIC_DIR, 'index.html');
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      // Fallback: serve a simple 404 or the main page
      if (pathname.startsWith('/api/')) {
        return sendJSON(res, 404, { error: 'Not found' });
      }
      // Try index
      fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err2, data2) => {
        if (err2) return send(res, 404, '<h1>404 - Page not found</h1><p><a href="/">Go to Dashboard</a></p>');
        send(res, 200, data2);
      });
      return;
    }
    const ext = path.extname(filePath);
    send(res, 200, data, MIME[ext] || 'application/octet-stream');
  });
}

const server = http.createServer(handleRequest);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n========================================`);
  console.log(`  Project SINOP - ICT Borrowing System`);
  console.log(`  Alangilan Senior High School`);
  console.log(`========================================`);
  console.log(`  Server running at: http://localhost:${PORT}`);
  console.log(`  Dashboard:        http://localhost:${PORT}/`);
  console.log(`  QR Portal:         http://localhost:${PORT}/portal`);
  console.log(`  (Borrow + Return via QR scan)`);
  console.log(`  Admin:            http://localhost:${PORT}/admin`);
  console.log(`========================================\n`);
  console.log(`  Tip: Scan QR of the Borrow Form URL so teachers can request equipment easily.`);
  console.log(`  Data is stored in: ${DATA_DIR}\n`);
});
