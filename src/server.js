import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { askOllama, classifyIntent, extractOrderNumber, fallbackAnswer } from "./chat.js";
import { config, rootDir } from "./config.js";
import { getHistory, getOrder, initDb, listOrders, saveMessage } from "./database.js";

const indexHtml = fs.readFileSync(path.join(rootDir, "static", "index.html"));

function sendJson(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1_000_000) throw Object.assign(new Error("요청이 너무 큽니다."), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("올바른 JSON 요청이 아닙니다."), { status: 400 });
  }
}

async function sendEvaluationEvent(payload) {
  if (!config.evaluationWebhookUrl) return;
  try {
    await fetch(config.evaluationWebhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // 평가 시스템 장애가 고객 상담을 중단시키지 않도록 격리합니다.
  }
}

async function handleChat(request, response) {
  const body = await readJson(request);
  if (typeof body.message !== "string" || body.message.trim().length < 1 || body.message.length > 1000) {
    return sendJson(response, 422, { detail: "message는 1~1000자의 문자열이어야 합니다." });
  }
  if (body.session_id != null && typeof body.session_id !== "string") {
    return sendJson(response, 422, { detail: "session_id는 문자열이어야 합니다." });
  }
  if (body.order_number != null && typeof body.order_number !== "string") {
    return sendJson(response, 422, { detail: "order_number는 문자열이어야 합니다." });
  }

  const message = body.message.trim();
  const sessionId = body.session_id || randomUUID();
  const intent = classifyIntent(message);
  const orderNumber = body.order_number || extractOrderNumber(message);
  const order = orderNumber ? getOrder(orderNumber) : null;
  let answer;

  if (intent === "out_of_scope") {
    answer = "배달 주문 현황, 배달 지연, 음식 불만에 대해서만 도와드릴 수 있어요.";
  } else if (orderNumber && !order) {
    answer = `${orderNumber} 주문을 찾지 못했어요. 주문번호를 다시 확인해 주세요.`;
  } else {
    try {
      answer = await askOllama(message, getHistory(sessionId), order, intent);
    } catch {
      answer = fallbackAnswer(order, intent);
    }
  }

  saveMessage(sessionId, "user", message, orderNumber, intent);
  saveMessage(sessionId, "assistant", answer, orderNumber, intent);

  const evaluationPayload = {
    event: "chat.completed",
    session_id: sessionId,
    order_number: orderNumber,
    intent,
    input: message,
    output: answer,
    model: intent === "out_of_scope" ? "rule-based" : config.ollamaModel,
  };
  const queued = Boolean(config.evaluationWebhookUrl);
  if (queued) void sendEvaluationEvent(evaluationPayload);

  sendJson(response, 200, {
    session_id: sessionId,
    answer,
    intent,
    order_number: orderNumber,
    evaluation_queued: queued,
  });
}

async function handleRequest(request, response) {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  try {
    if (request.method === "GET" && url.pathname === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return response.end(indexHtml);
    }
    if (request.method === "GET" && url.pathname === "/api/health") {
      let ollamaOk = false;
      try {
        const check = await fetch(`${config.ollamaBaseUrl.replace(/\/$/, "")}/api/tags`, {
          signal: AbortSignal.timeout(2_000),
        });
        ollamaOk = check.ok;
      } catch {}
      return sendJson(response, 200, {
        app: "ok",
        ollama: ollamaOk ? "ok" : "unavailable",
        model: config.ollamaModel,
        evaluation_webhook: Boolean(config.evaluationWebhookUrl),
      });
    }
    if (request.method === "GET" && url.pathname === "/api/orders") {
      return sendJson(response, 200, listOrders());
    }
    if (request.method === "GET" && url.pathname.startsWith("/api/orders/")) {
      const orderNumber = decodeURIComponent(url.pathname.slice("/api/orders/".length));
      const order = getOrder(orderNumber);
      return order
        ? sendJson(response, 200, order)
        : sendJson(response, 404, { detail: "주문을 찾을 수 없습니다." });
    }
    if (request.method === "POST" && url.pathname === "/api/chat") {
      return await handleChat(request, response);
    }
    return sendJson(response, 404, { detail: "요청한 경로를 찾을 수 없습니다." });
  } catch (error) {
    console.error(error);
    return sendJson(response, error.status || 500, { detail: error.status ? error.message : "서버 오류가 발생했습니다." });
  }
}

initDb();
const server = http.createServer(handleRequest);
server.listen(config.port, config.host, () => {
  console.log(`배달 상담 챗봇: http://${config.host}:${config.port}`);
});
