// One-time fix: coerce inventory numbers and clamp available <= total
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, 'data', 'inventory.json');
if (!fs.existsSync(file)) {
  console.log('No inventory.json found — OK, defaults will load.');
  process.exit(0);
}
let data = JSON.parse(fs.readFileSync(file, 'utf8'));
data = data.map(item => {
  let total = Number(item.total);
  let available = Number(item.available);
  if (!Number.isFinite(total) || total < 0) total = 0;
  if (!Number.isFinite(available) || available < 0) available = 0;
  // If values look string-concatenated huge, reset from defaults for that item is hard;
  // clamp available and warn
  if (total > 100000) {
    console.log('WARNING huge total on', item.id, total, '— set to 0, please re-add item in Admin');
    total = 0;
    available = 0;
  }
  if (available > total) available = total;
  return { ...item, total, available };
});
fs.writeFileSync(file, JSON.stringify(data, null, 2));
console.log('Repaired', data.length, 'items. Restart server and hard-refresh browser.');
data.forEach(i => console.log(i.id, 'total=', i.total, 'available=', i.available));
