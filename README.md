# Ollama 배달 고객 상담 챗봇 (Node.js)

주문 현황, 배달 지연, 음식 불만 세 가지 도메인에 한정된 로컬 테스트 애플리케이션입니다.
Node.js, SQLite, Ollama로 구성되어 있으며 JS 기반 평가 SDK 연결용 웹훅을 제공합니다.

## 1. 준비

Node.js 22.5 이상과 [Ollama](https://ollama.com/)가 필요합니다.

```bash
ollama pull qwen3.5:4b
ollama serve
```

별도 터미널에서 애플리케이션을 실행합니다.

```bash
cp .env.example .env
npm start
```

브라우저에서 <http://127.0.0.1:8000>을 여세요. API 문서는
아래의 API 예시를 참고하세요. 외부 npm 패키지를 사용하지 않아 `npm install`은 필요 없습니다.

## 테스트 데이터

| 주문번호 | 상태 | 식당 |
|---|---|---|
| ORD-1001 | 배달 중, 10분 지연 | 행복치킨 강남점 |
| ORD-1002 | 조리 중 | 오늘도파스타 |
| ORD-1003 | 배달 완료 | 정성한식 |

DB는 첫 실행 때 `data/delivery.db`에 자동 생성됩니다.

## API 예시

```bash
curl -X POST http://127.0.0.1:8000/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"ORD-1001 주문이 왜 늦나요?"}'
```

주요 엔드포인트:

- `POST /api/chat`: 상담 요청
- `GET /api/orders`: 테스트 주문 목록
- `GET /api/orders/{order_number}`: 단일 주문 조회
- `GET /api/health`: 앱/Ollama 연결 상태

## 평가 에이전트 연결

`.env`의 `EVALUATION_WEBHOOK_URL`에 SDK 래퍼 API 또는 n8n Webhook URL을 넣으면
각 상담 완료 후 아래 이벤트가 비동기로 전송됩니다. 평가 서비스 장애는 상담 응답에
영향을 주지 않습니다.

```json
{
  "event": "chat.completed",
  "session_id": "...",
  "order_number": "ORD-1001",
  "intent": "delivery_delay",
  "input": "배달이 왜 늦나요?",
  "output": "죄송합니다...",
  "model": "qwen3.5:4b"
}
```

모델이나 Ollama 주소는 `.env`의 `OLLAMA_MODEL`, `OLLAMA_BASE_URL`로 변경할 수 있습니다.

개발 중 파일 변경을 자동 반영하려면 `npm run dev`, 테스트는 `npm test`를 실행하세요.
