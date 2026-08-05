import test from "node:test";
import assert from "node:assert/strict";

import { classifyIntent, extractOrderNumber, fallbackAnswer } from "../src/chat.js";

test("문의 의도를 분류한다", () => {
  assert.equal(classifyIntent("배달이 왜 늦나요?"), "delivery_delay");
  assert.equal(classifyIntent("음식이 식어서 왔어요"), "food_complaint");
  assert.equal(classifyIntent("파이썬 코드를 알려줘"), "out_of_scope");
});

test("주문번호를 표준 형식으로 추출한다", () => {
  assert.equal(extractOrderNumber("1001 주문은 어디에 있나요?"), "ORD-1001");
  assert.equal(extractOrderNumber("ORD 12345 확인"), "ORD-12345");
  assert.equal(extractOrderNumber("주문번호가 없어요"), null);
});

test("Ollama 장애 시 기본 답변을 만든다", () => {
  const answer = fallbackAnswer(
    { order_number: "ORD-1001", order_status: "배달 중", expected_at: "19:00", delay_minutes: 10 },
    "delivery_delay",
  );
  assert.match(answer, /10분 지연/);
});
