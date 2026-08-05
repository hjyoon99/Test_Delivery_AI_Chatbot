import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { rootDir } from "./config.js";

const dataDir = path.join(rootDir, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, "delivery.db"));

export function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      customer_phone_last4 TEXT NOT NULL,
      restaurant_name TEXT NOT NULL,
      food_items TEXT NOT NULL,
      delivery_address TEXT NOT NULL,
      order_status TEXT NOT NULL,
      ordered_at TEXT NOT NULL,
      expected_at TEXT NOT NULL,
      rider_name TEXT,
      delay_minutes INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      order_number TEXT,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      intent TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const { count } = db.prepare("SELECT COUNT(*) AS count FROM orders").get();
  if (count > 0) return;

  const insert = db.prepare(`
    INSERT INTO orders (
      order_number, customer_name, customer_phone_last4, restaurant_name,
      food_items, delivery_address, order_status, ordered_at, expected_at,
      rider_name, delay_minutes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const seedOrders = [
    ["ORD-1001", "김민수", "1234", "행복치킨 강남점", "후라이드치킨 1개, 콜라 1.25L", "서울시 강남구 테헤란로 123", "배달 중", "2026-08-05 18:10", "2026-08-05 19:00", "이배달", 10],
    ["ORD-1002", "이서연", "5678", "오늘도파스타", "알리오올리오 1개, 리코타샐러드 1개", "서울시 서초구 서초대로 45", "조리 중", "2026-08-05 18:35", "2026-08-05 19:25", null, 0],
    ["ORD-1003", "박지훈", "9012", "정성한식", "제육볶음 1개, 된장찌개 1개", "서울시 송파구 올림픽로 88", "배달 완료", "2026-08-05 17:20", "2026-08-05 18:10", "최고속", 0],
  ];

  db.exec("BEGIN");
  try {
    for (const order of seedOrders) insert.run(...order);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function getOrder(orderNumber) {
  return db
    .prepare("SELECT * FROM orders WHERE UPPER(order_number) = UPPER(?)")
    .get(orderNumber);
}

export function listOrders() {
  return db.prepare("SELECT * FROM orders ORDER BY id").all();
}

export function saveMessage(sessionId, role, content, orderNumber = null, intent = null) {
  db.prepare(`
    INSERT INTO conversations (session_id, order_number, role, content, intent)
    VALUES (?, ?, ?, ?, ?)
  `).run(sessionId, orderNumber, role, content, intent);
}

export function getHistory(sessionId, limit = 8) {
  return db.prepare(`
    SELECT role, content FROM conversations
    WHERE session_id = ?
    ORDER BY id DESC LIMIT ?
  `).all(sessionId, limit).reverse();
}
