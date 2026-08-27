// ============================================================
// review.ts
// 역할: diff(코드 변경분) 하나를 받아 Claude에게 리뷰를 요청하고,
//       리뷰 텍스트 + 사용한 토큰/걸린 시간을 함께 돌려준다.
// ============================================================

import Anthropic from "@anthropic-ai/sdk"; // Claude API를 쉽게 쓰게 해주는 공식 라이브러리
import "dotenv/config"; // .env 파일을 읽어 process.env에 넣어줌 (API 키 로딩)

// Anthropic 클라이언트 생성.
// 인자를 안 넣으면 자동으로 process.env.ANTHROPIC_API_KEY 를 찾아 씀.
const client = new Anthropic();

// ------------------------------------------------------------
// 프롬프트를 만드는 함수.
// diff를 받아서, 리뷰 규칙과 함께 하나의 지시문 문자열로 조립한다.
// 이 규칙들이 봇의 "성격"을 결정한다. (여기를 바꾸면 봇 행동이 바뀜)
// ------------------------------------------------------------
function buildPrompt(diff: string): string {
    return `당신은 시니어 개발자입니다. 아래 diff를 리뷰하세요.

규칙:
- 에러가 전혀 처리되지 않은 경우(누락)만 지적합니다.
- 에러가 이미 처리되고 있다면, 더 세분화하거나 개선할 여지가 있어도 지적하지 마세요. 그건 "없음"입니다.
- 스타일, 네이밍, 성능, 리팩터링 제안은 모두 무시합니다.
- 각 지적에 [높음/중간/낮음] 심각도를 매기세요.
- 지적할 게 하나도 없으면 정확히 "없음"이라고만 답하세요.
- 추측하지 말고 diff에 실제로 보이는 것만 근거로 삼으세요.

diff:
${diff}`;
}

// ------------------------------------------------------------
// 리뷰 결과를 담는 타입(형태 정의).
// 단순히 텍스트만이 아니라, 비용/성능 측정을 위해
// 토큰 수와 소요 시간도 함께 담는다.
// ------------------------------------------------------------
export type ReviewResult = {
    text: string;         // Claude가 쓴 리뷰 내용
    inputTokens: number;  // 입력에 쓴 토큰 수 (요금 계산용)
    outputTokens: number; // 출력에 쓴 토큰 수 (요금 계산용, 입력보다 비쌈)
    latencyMs: number;    // API 호출에 걸린 시간(밀리초)
};

// ------------------------------------------------------------
// 핵심 함수: diff 하나를 받아 리뷰 결과를 돌려준다.
// async/await: API 응답을 기다려야 하므로 비동기 함수.
// ------------------------------------------------------------
export async function reviewDiff(diff: string): Promise<ReviewResult> {
    const start = Date.now(); // 호출 직전 시각을 기록 (시간 측정 시작)

    // Claude API 호출. 여기서 실제로 크레딧이 차감된다.
    const message = await client.messages.create({
        model: "claude-sonnet-4-6", // 사용할 모델
        max_tokens: 1500,           // 응답 최대 길이 (너무 길어지는 것 방지)
        messages: [{ role: "user", content: buildPrompt(diff) }], // 우리가 만든 프롬프트 전달
    });

    const latencyMs = Date.now() - start; // 응답 받은 시각 - 시작 시각 = 걸린 시간

    // 응답은 여러 블록으로 올 수 있어 첫 블록을 꺼낸다.
    // block이 없을 수도(undefined) 있으니 안전하게 확인 후 텍스트만 추출.
    const block = message.content[0];
    const text = block && block.type === "text" ? block.text : "";

    // 텍스트 + 측정값을 묶어서 반환.
    // message.usage 안에 API가 알려주는 실제 토큰 사용량이 들어있다.
    return {
        text,
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        latencyMs,
    };
}