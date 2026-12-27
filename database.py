
import sqlite3
import json
from pathlib import Path
from datetime import datetime, timezone

DB_PATH = Path(__file__).with_name("aria.db")

SAMPLE_ORDERS = [
    ("ORD-101", "Priya Sharma", "4321", "Vitamin C Serum (30ml)", 699, "Prepaid", "Out for Delivery", "BlueDart BD-982103. Expected by 6 PM today."),
    ("ORD-102", "Rahul Verma", "8890", "Hydrating Sunscreen SPF 50", 499, "Prepaid", "Delivered", "Delhivery DL-441029. Delivered 14 days ago."),
    ("ORD-103", "Ananya Patel", "1177", "Green Tea Face Wash + Toner", 850, "COD", "Processing", "Ordered 3 hours ago."),
    ("ORD-104", "Karan Mehta", "5602", "Night Repair Cream", 1250, "Prepaid", "Delivered", "BlueDart BD-982377. Delivered 3 days ago."),
    ("ORD-105", "Sneha Iyer", "7345", "Skincare Gift Box", 2799, "Prepaid", "Shipped", "Delhivery DL-441506. Expected in 2 days."),
    ("ORD-106", "Imran Khan", "2468", "Rose Toner (glass bottle)", 450, "COD", "Delivered", "BlueDart BD-982410. Delivered yesterday."),
]


def connect():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def init_db():
    with connect() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS orders (
                order_id TEXT PRIMARY KEY,
                customer TEXT NOT NULL,
                phone_last4 TEXT NOT NULL,
                item TEXT NOT NULL,
                value_inr INTEGER NOT NULL,
                payment_method TEXT NOT NULL,
                status TEXT NOT NULL,
                notes TEXT NOT NULL
            )
        """)

        count = conn.execute(
            "SELECT COUNT(*) FROM orders"
        ).fetchone()[0]

        if count == 0:
            conn.executemany("""
                INSERT INTO orders
                (order_id, customer, phone_last4, item, value_inr,
                 payment_method, status, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """, SAMPLE_ORDERS)

        # Module 5: persistent call records
        conn.execute("""
            CREATE TABLE IF NOT EXISTS calls (
                call_id TEXT PRIMARY KEY,
                started_at TEXT NOT NULL,
                ended_at TEXT,
                customer_intent TEXT DEFAULT 'Unknown',
                order_id TEXT,
                customer_verified INTEGER DEFAULT 0,
                resolution_status TEXT DEFAULT 'In Progress',
                tools_used TEXT DEFAULT '[]',
                handed_off_to_human INTEGER DEFAULT 0,
                handoff_details TEXT DEFAULT '{}',
                language TEXT DEFAULT 'Auto',
                customer_sentiment TEXT DEFAULT 'Neutral',
                voice_settings TEXT DEFAULT '{}',
                transcript TEXT DEFAULT '[]',
                call_summary TEXT DEFAULT '',
                duration_seconds INTEGER DEFAULT 0
            )
        """)


def get_all_orders():
    with connect() as conn:
        rows = conn.execute("""
            SELECT order_id, customer, phone_last4, item,
                   value_inr, payment_method, status, notes
            FROM orders
            ORDER BY order_id
        """).fetchall()

        return [dict(row) for row in rows]


def verify_order(order_id, phone_last4):
    if not order_id or not phone_last4:
        return False

    order_id = str(order_id).strip().upper()
    phone_last4 = str(phone_last4).strip()

    if len(phone_last4) != 4 or not phone_last4.isdigit():
        return False

    with connect() as conn:
        row = conn.execute("""
            SELECT order_id
            FROM orders
            WHERE order_id = ? AND phone_last4 = ?
        """, (order_id, phone_last4)).fetchone()

        return row is not None


def get_order_details(order_id, phone_last4):
    if not verify_order(order_id, phone_last4):
        return None

    order_id = str(order_id).strip().upper()

    with connect() as conn:
        row = conn.execute("""
            SELECT order_id, customer, item, value_inr,
                   payment_method, status, notes
            FROM orders
            WHERE order_id = ?
        """, (order_id,)).fetchone()

        return dict(row) if row else None


def cancel_order(order_id, phone_last4, confirmed=False):
    if not verify_order(order_id, phone_last4):
        return {
            "success": False,
            "message": "Order verification failed."
        }

    if confirmed is not True:
        return {
            "success": False,
            "message": "Customer confirmation is required before cancellation."
        }

    order_id = str(order_id).strip().upper()

    with connect() as conn:
        row = conn.execute("""
            SELECT order_id, customer, item, status
            FROM orders
            WHERE order_id = ?
        """, (order_id,)).fetchone()

        if row is None:
            return {
                "success": False,
                "message": "Order not found."
            }

        if row["status"] != "Processing":
            return {
                "success": False,
                "message": f"Cancellation is not allowed. Current order status is {row['status']}."
            }

        conn.execute("""
            UPDATE orders
            SET status = 'Cancelled'
            WHERE order_id = ? AND status = 'Processing'
        """, (order_id,))

        return {
            "success": True,
            "message": "Order successfully cancelled.",
            "order_id": row["order_id"],
            "customer": row["customer"],
            "item": row["item"],
            "status": "Cancelled"
        }


# ---------------- CALL RECORD FUNCTIONS ----------------

def create_call_record(call_id, started_at=None, language="Auto",
                       voice_settings=None):
    started_at = started_at or datetime.now(timezone.utc).isoformat()

    with connect() as conn:
        conn.execute("""
            INSERT INTO calls (
                call_id, started_at, language, voice_settings
            )
            VALUES (?, ?, ?, ?)
        """, (
            call_id,
            started_at,
            language,
            json.dumps(voice_settings or {})
        ))

    return get_call_by_id(call_id)


def update_call_record(call_id, **fields):
    allowed_fields = {
        "ended_at",
        "customer_intent",
        "order_id",
        "customer_verified",
        "resolution_status",
        "tools_used",
        "handed_off_to_human",
        "handoff_details",
        "language",
        "customer_sentiment",
        "voice_settings",
        "transcript",
        "call_summary",
        "duration_seconds",
    }

    updates = {}

    for key, value in fields.items():
        if key not in allowed_fields:
            continue

        if key in {
            "tools_used",
            "handoff_details",
            "voice_settings",
            "transcript",
        }:
            value = json.dumps(value if value is not None else {})

        elif key in {
            "customer_verified",
            "handed_off_to_human",
            "duration_seconds",
        }:
            value = int(value or 0)

        updates[key] = value

    if not updates:
        return get_call_by_id(call_id)

    assignments = ", ".join(f"{key} = ?" for key in updates)
    values = list(updates.values())
    values.append(call_id)

    with connect() as conn:
        conn.execute(
            f"UPDATE calls SET {assignments} WHERE call_id = ?",
            values
        )

    return get_call_by_id(call_id)


def _decode_call(row):
    if row is None:
        return None

    record = dict(row)

    for field, default in (
        ("tools_used", []),
        ("handoff_details", {}),
        ("voice_settings", {}),
        ("transcript", []),
    ):
        try:
            record[field] = json.loads(record.get(field) or json.dumps(default))
        except (TypeError, ValueError):
            record[field] = default

    record["customer_verified"] = bool(record["customer_verified"])
    record["handed_off_to_human"] = bool(record["handed_off_to_human"])

    return record


def get_all_calls():
    with connect() as conn:
        rows = conn.execute("""
            SELECT *
            FROM calls
            ORDER BY started_at DESC
        """).fetchall()

        return [_decode_call(row) for row in rows]


def get_call_by_id(call_id):
    with connect() as conn:
        row = conn.execute("""
            SELECT *
            FROM calls
            WHERE call_id = ?
        """, (call_id,)).fetchone()

        return _decode_call(row)


def reset_demo_data():
    with connect() as conn:
        conn.execute("DELETE FROM orders")

        conn.executemany("""
            INSERT INTO orders
            (order_id, customer, phone_last4, item, value_inr,
             payment_method, status, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, SAMPLE_ORDERS)
