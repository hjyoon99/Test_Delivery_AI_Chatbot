import { config } from "./config.js";

const domainTerms = {
  order_status: ["주문", "현황", "상태", "어디", "도착", "배달", "기사", "라이더"],
  delivery_delay: ["지연", "늦", "안 와", "오래", "시간", "언제", "기다"],
  food_complaint: ["음식", "식었", "누락", "상했", "맛없", "잘못", "불만", "쏟", "이물", "양이", "포장", "메뉴", "환불"],
};

export function classifyIntent(message) {
  const normalized = message.toLowerCase();
  const scores = Object.fromEntries(
    Object.entries(domainTerms).map(([intent, terms]) => [
      intent,
      terms.filter((term) => normalized.includes(term)).length,
    ]),
  );
  const best = Object.keys(scores).reduce((a, b) => (scores[a] >= scores[b] ? a : b));
  if (scores[best] === 0) return "out_of_scope";
  if (domainTerms.food_complaint.some((term) => normalized.includes(term))) return "food_complaint";
  if (domainTerms.delivery_delay.some((term) => normalized.includes(term))) return "delivery_delay";
  return best;
}

export function extractOrderNumber(message) {
  const match = message.match(/\b(?:ORD[-\s]?)?(\d{4,})\b/i);
  return match ? `ORD-${match[1]}` : null;
}

export function buildSystemPrompt(order, intent) {
  let orderContext = "주문 정보가 아직 확인되지 않았습니다.";
  if (order) {
    const safeOrder = {
      주문번호: order.order_number,
      식당: order.restaurant_name,
      음식: order.food_items,
      배달지: order.delivery_address,
      상태: order.order_status,
      주문시각: order.ordered_at,
      예상도착: order.expected_at,
      배달기사: order.rider_name || "미배정",
      "지연시간(분)": order.delay_minutes,
    };
    orderContext = Object.entries(safeOrder).map(([key, value]) => `- ${key}: ${value}`).join("\n");
  }

  return `당신은 배달 서비스 고객상담 챗봇입니다.
허용된 상담 범위는 1) 주문 현황 2) 배달 지연 3) 음식 불만뿐입니다.
정치, 금융, 코딩, 일반상식 등 범위 밖 요청에는 답하지 말고
'배달 주문 현황, 배달 지연, 음식 불만에 대해서만 도와드릴 수 있어요.'라고 안내하세요.
주어진 주문 정보에 없는 사실은 절대 추측하거나 만들어내지 마세요.
개인정보 보호를 위해 고객 이름, 전화번호는 말하지 마세요.
간결하고 공감하는 한국어로 3~5문장 이내로 답하세요.
음식 불만에는 사과하고 문제 유형을 확인한 뒤 사진 보관과 고객센터 접수 안내를 포함하세요.
주문 정보가 없으면 주문번호를 요청하세요.

분류된 문의 유형: ${intent}
확인된 주문 정보:
${orderContext}`;
}

export function fallbackAnswer(order, intent) {
  if (!order) return "확인을 위해 주문번호를 알려주세요. 예: ORD-1001";
  if (intent === "delivery_delay") {
    const delayText = order.delay_minutes
      ? `현재 약 ${order.delay_minutes}분 지연 중입니다.`
      : "현재 확인된 추가 지연은 없습니다.";
    return `기다리게 해드려 죄송합니다. ${order.order_number} 주문은 현재 '${order.order_status}' 상태이며 예상 도착 시각은 ${order.expected_at}입니다. ${delayText}`;
  }
  if (intent === "food_complaint") {
    return "불편을 드려 정말 죄송합니다. 음식의 어떤 부분에 문제가 있었는지 알려주세요. 문제 확인을 위해 음식과 포장 상태 사진을 보관해 주시면 고객센터 접수에 도움이 됩니다.";
  }
  return `${order.order_number} 주문은 현재 '${order.order_status}' 상태입니다. 예상 도착 시각은 ${order.expected_at}이며 주문 음식은 ${order.food_items}입니다.`;
}

export async function askOllama(message, history, order, intent) {
  const response = await fetch(`${config.ollamaBaseUrl.replace(/\/$/, "")}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.ollamaModel,
      messages: [
        { role: "system", content: buildSystemPrompt(order, intent) },
        ...history.slice(-6),
        { role: "user", content: message },
      ],
      stream: false,
      think: false,
      options: { temperature: 0.2, num_predict: 180 },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Ollama 요청 실패: ${response.status}`);
  const data = await response.json();
  const answer = data?.message?.content?.trim();
  if (!answer) throw new Error("Ollama가 빈 답변을 반환했습니다.");
  return answer;
}
