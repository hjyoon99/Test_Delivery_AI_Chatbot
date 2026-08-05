import { createEvaluationAdapter } from '@aieval/sdk';

const requiredEnvironmentVariables = [
  'AIEVAL_BASE_URL',
  'AIEVAL_SDK_KEY',
  'CUSTOMER_AI_URL',
];

for (const name of requiredEnvironmentVariables) {
  if (!process.env[name]) {
    throw new Error(`${name} 환경변수가 필요합니다.`);
  }
}

const pollIntervalMs = Number(
  process.env.AIEVAL_POLL_INTERVAL_MS ?? 1000,
);

if (!Number.isFinite(pollIntervalMs) || pollIntervalMs < 100) {
  throw new Error('AIEVAL_POLL_INTERVAL_MS는 100 이상의 숫자여야 합니다.');
}

const adapter = createEvaluationAdapter({
  baseUrl: process.env.AIEVAL_BASE_URL,
  sdkKey: process.env.AIEVAL_SDK_KEY,
  pollIntervalMs,

  async invoke(testCase, context) {
    const variables = testCase.variables ?? {};
    const sessionId =
      typeof variables.session_id === 'string' &&
      variables.session_id.trim().length > 0
        ? variables.session_id
        : `aieval-${context.jobId}`;
    const orderNumber =
      typeof variables.order_number === 'string' &&
      variables.order_number.trim().length > 0
        ? variables.order_number
        : undefined;

    const response = await fetch(process.env.CUSTOMER_AI_URL, {
      method: 'POST',
      signal: context.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.CUSTOMER_AI_TOKEN
          ? {
              Authorization: `Bearer ${process.env.CUSTOMER_AI_TOKEN}`,
            }
          : {}),
      },
      body: JSON.stringify({
        message: testCase.prompt,
        session_id: sessionId,
        ...(orderNumber ? { order_number: orderNumber } : {}),
      }),
    });

    if (!response.ok) {
      const responseBody = await response.text();
      throw new Error(
        `고객 AI 호출 실패: HTTP ${response.status} ${responseBody}`,
      );
    }

    const payload = await response.json();

    if (
      typeof payload.answer !== 'string' ||
      payload.answer.trim().length === 0
    ) {
      throw new Error(
        '고객 AI 응답에 비어 있지 않은 answer가 필요합니다.',
      );
    }

    return {
      output: payload.answer,
      metadata: {
        traceId: payload.session_id,
        intent: payload.intent,
        orderNumber: payload.order_number,
        evaluationQueued: payload.evaluation_queued,
      },
    };
  },

  onError(error) {
    console.error(
      '[AIEval Adapter]',
      error instanceof Error ? error.message : error,
    );
  },
});

const shutdown = (signal) => {
  console.log(`${signal} 수신: Adapter를 종료합니다.`);
  adapter.stop();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

console.log('AIEval Adapter가 평가 Job을 기다립니다.');
await adapter.start();
