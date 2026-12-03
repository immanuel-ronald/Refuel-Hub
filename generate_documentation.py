from pathlib import Path
from datetime import date
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.style import WD_STYLE_TYPE
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

ROOT = Path(__file__).parent
OUTPUT = ROOT / "RefuelHub_Project_Documentation.docx"
EXCLUDED = {"node_modules", "build", ".git"}
EXTENSIONS = {".js", ".css", ".json", ".html", ".md", ".env", ".conf"}
SUMMARIES = {
    "backend/server.js": "Express API server containing in-memory data and routes for authentication, menu, orders, payments, location, members, partners, chat, analytics, and dashboard statistics.",
    "backend/db.js": "Database helper for the local JSON-backed seed workflow.",
    "backend/seed.js": "Command-line entry point for seeding local demo data.",
    "backend/package.json": "Backend metadata, scripts, and dependencies.",
    "frontend/src/App.js": "Top-level React shell controlling vendor navigation, customer portal visibility, authentication state, and logout.",
    "frontend/src/index.js": "React application bootstrap.",
    "frontend/src/pages/CustomerPortal.js": "Mobile customer experience with menu, cart, pickup, checkout, orders, tracking, and rewards.",
    "frontend/src/pages/CustomerApp.js": "Legacy API-backed customer workflow retained in the source tree.",
    "frontend/src/components/LoginModal.js": "Login and registration modal with demo account shortcuts.",
    "frontend/src/components/RazorpayModal.js": "Razorpay-style payment simulator that creates and verifies a transaction before completing an order.",
    "frontend/src/styles/global.css": "Global reset, theme variables, forms, typography, and scrollbar styles.",
    "frontend/src/styles/app.css": "Vendor dashboard and customer portal layout, responsive, card, table, form, modal, and navigation styles.",
    "frontend/package.json": "Frontend metadata, scripts, proxy, and browser targets.",
    "frontend/public/index.html": "Create React App HTML shell.",
    "README.md": "Original project setup and feature guide.",
}


def shade(cell, color="FF5C00"):
    props = cell._tc.get_or_add_tcPr()
    element = OxmlElement("w:shd")
    element.set(qn("w:fill"), color)
    props.append(element)


def code_block(doc, text):
    p = doc.add_paragraph(style="Code Block")
    p.add_run(text.rstrip())


def files():
    result = []
    for path in ROOT.rglob("*"):
        if not path.is_file() or any(part in EXCLUDED for part in path.parts):
            continue
        if path.suffix.lower() in EXTENSIONS or path.name in {"Dockerfile", "nginx.conf"}:
            result.append((path.relative_to(ROOT).as_posix(), path))
    return sorted(result)


def add_table(doc, headers, rows):
    table = doc.add_table(rows=1, cols=len(headers))
    table.style = "Table Grid"
    for cell, text in zip(table.rows[0].cells, headers):
        cell.text = text
        shade(cell)
    for row in rows:
        cells = table.add_row().cells
        for cell, text in zip(cells, row):
            cell.text = text


def build():
    doc = Document()
    section = doc.sections[0]
    section.top_margin = Inches(.65)
    section.bottom_margin = Inches(.65)
    section.left_margin = Inches(.75)
    section.right_margin = Inches(.75)
    doc.styles["Normal"].font.name = "Aptos"
    doc.styles["Normal"].font.size = Pt(10)
    code = doc.styles.add_style("Code Block", WD_STYLE_TYPE.PARAGRAPH)
    code.font.name = "Consolas"
    code.font.size = Pt(8)
    code.paragraph_format.left_indent = Inches(.15)

    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = title.add_run("RefuelHub")
    run.bold = True
    run.font.size = Pt(30)
    run.font.color.rgb = RGBColor(255, 92, 0)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run("Mobile Food Truck Management and Customer Ordering Platform").italic = True
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run(f"Generated {date.today().isoformat()}")

    doc.add_heading("1. Executive Summary", 1)
    doc.add_paragraph("RefuelHub is a full-stack web application for operating a mobile food truck serving runners and fitness communities. The vendor dashboard handles orders, route tracking, members, partners, analytics, and crew chat. The customer portal handles menu browsing, shopping cart, pickup scheduling, payment simulation, order history, live tracking, and rewards.")
    doc.add_paragraph("The frontend is a React single-page application. The backend is an Express REST API. Current runtime data is held in memory and resets when the backend restarts.")

    doc.add_heading("2. Technology Stack", 1)
    add_table(doc, ["Layer", "Technology", "Purpose"], [
        ("Frontend", "React 18 and react-scripts 5", "Vendor and customer interfaces"),
        ("Backend", "Node.js and Express 4", "REST API and business logic"),
        ("Data", "In-memory arrays and JSON helpers", "Demo data storage"),
        ("Payments", "Razorpay-style simulator", "Create and verify demo transactions"),
        ("Styling", "Custom CSS theme", "Responsive dashboard and mobile portal"),
    ])

    doc.add_heading("3. Project Structure", 1)
    code_block(doc, """refuelhub/
|-- backend/
|   |-- server.js
|   |-- db.js
|   |-- db.json
|   |-- seed.js
|   `-- package.json
|-- frontend/
|   |-- public/index.html
|   |-- src/App.js
|   |-- src/components/
|   |-- src/pages/
|   |-- src/context/
|   |-- src/styles/
|   `-- package.json
|-- package.json
`-- README.md""")
    doc.add_paragraph("Generated folders such as node_modules, frontend/build, and .git are excluded.")

    doc.add_heading("4. Installation and Running", 1)
    doc.add_paragraph("Requirements: Node.js 16 or newer and npm.")
    code_block(doc, """cd backend
npm install
node server.js

# In a second terminal
cd frontend
npm install
npm start

# Backend: http://localhost:5000
# Frontend: http://localhost:3000
# Production build: npm run build""")

    doc.add_heading("5. Architecture and Data Flow", 1)
    doc.add_paragraph("App.js is the application shell. It renders vendor navigation and conditionally mounts CustomerPortal. CustomerPortal owns customer state for the active view, menu, cart, orders, location, pickup details, and payment modal.")
    doc.add_paragraph("The frontend calls the Express API at http://localhost:5000/api. Checkout creates a payment order, verifies it, and then posts the paid order. Login and registration return a demo token and user object, stored in localStorage as refuel_token and refuel_user.")

    doc.add_heading("6. Customer Portal Features", 1)
    for text in [
        "Menu browsing: products are grouped into four categories and show name, price, protein, calories, and Add to Cart.",
        "Shopping cart: repeated products merge by id, quantity controls update totals, and pickup stop/time are collected.",
        "Authentication: checkout opens sign in/sign up when the customer is not authenticated.",
        "Payment: the Razorpay-style modal creates and verifies a demo payment, then completes the order.",
        "Orders: signed-in customers can view status, items, pickup details, and total.",
        "Tracking and rewards: the portal displays active stop, weather, cold-chain status, and streak rewards.",
    ]:
        doc.add_paragraph(text, style="List Bullet")

    doc.add_heading("7. API Reference", 1)
    add_table(doc, ["Method", "Endpoint", "Purpose"], [
        ("GET", "/api/menu", "Return menu products."),
        ("POST", "/api/auth/register", "Register a customer."),
        ("POST", "/api/auth/login", "Authenticate a demo account."),
        ("GET/PATCH/POST", "/api/location", "Read, update, or simulate truck location."),
        ("GET/POST/PATCH/DELETE", "/api/orders", "Manage orders."),
        ("POST", "/api/payments/create-order", "Create a demo payment order."),
        ("POST", "/api/payments/verify", "Verify payment and return a transaction id."),
        ("GET/POST/PATCH/DELETE", "/api/members", "Manage subscribers."),
        ("GET/POST/PATCH/DELETE", "/api/partners", "Manage business partners."),
        ("GET/POST", "/api/chat", "Read and send chat messages."),
        ("GET", "/api/analytics", "Return unit economics and spoilage data."),
        ("GET", "/api/stats", "Return dashboard statistics."),
    ])

    doc.add_heading("8. Data and Security Notes", 1)
    doc.add_paragraph("The backend is a demo implementation. Data is stored in memory and resets on restart. Authentication uses in-memory passwords and demo tokens. Production use requires password hashing, signed sessions or JWTs, validation, rate limiting, HTTPS, and a persistent database.")
    doc.add_paragraph("The payment endpoints simulate a gateway. A production implementation must use server-side Razorpay credentials, signature verification, idempotency, webhooks, and server-trusted payment status.")

    doc.add_heading("9. Complete Source Code Appendix", 1)
    doc.add_paragraph("The appendix contains the current contents of project configuration, backend, frontend, public, and documentation files. Generated dependencies and build output are omitted.")
    for relative, path in files():
        doc.add_page_break()
        doc.add_heading(relative, 2)
        doc.add_paragraph(SUMMARIES.get(relative, "Source or configuration file included for completeness."))
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            text = path.read_text(encoding="utf-8", errors="replace")
        code_block(doc, text)

    doc.save(OUTPUT)
    print(OUTPUT)


if __name__ == "__main__":
    build()
