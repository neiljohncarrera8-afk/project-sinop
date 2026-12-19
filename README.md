# Project SINOP – ICT Property Management System

**Systematized Inventory and Networked Operations for Properties**  
Alangilan Senior High School • NASH TDP & PDI Phase 2

---

## Layout (Valens-style Sidebar)

```
┌─────────────┬──────────────────────────────┐
│  SIDEBAR    │  MAIN CONTENT                │
│             │                              │
│  Dashboard  │  Summary cards + Graphs      │
│  Inventory  │  Full equipment table        │
│  Admin      │  Add items + QR code         │
│             │                              │
└─────────────┴──────────────────────────────┘
```

- **Dashboard** – summary numbers + pie/bar charts + recent transactions  
  (walang Borrow/Return buttons dito)
- **Inventory** – complete list + Borrow / Return buttons (modals)
- **Admin** – add/update items + printable QR code

---

## Folder Structure

```
project-sinop/
├── server.js
├── README.md
├── data/                  (auto-created)
│   ├── inventory.json
│   └── transactions.json
└── public/
    ├── index.html         ← Single page app
    ├── css/
    │   └── style.css
    └── js/
        └── app.js
```

---

## How to Open in VS Code

1. Extract the zip
2. **File → Open Folder** → select `project-sinop`
3. Open Terminal (`Ctrl + `` `) and run:

```bash
node server.js
```

4. Browser: **http://localhost:3000**

---

## Features

| Tab        | Contents                                      |
|------------|-----------------------------------------------|
| Dashboard  | Cards, Available vs Borrowed pie chart, Items by Category bar chart, Recent transactions |
| Inventory  | Full table + Borrow / Return modals           |
| Admin      | Add/Update items + QR for public borrow link  |

QR scan → opens the app and automatically shows the Borrow modal.

---

Made for Alangilan Senior High School
