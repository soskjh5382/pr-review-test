import Anthropic from "@anthropic-ai/sdk";
import "dotenv/config";

const client = new Anthropic();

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

// diff 하나를 받아 리뷰 텍스트를 돌려주는 함수
export async function reviewDiff(diff: string): Promise<string> {
    const message = await client.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 1500,
        messages: [{ role: "user", content: buildPrompt(diff) }],
    });

    const block = message.content[0];
    return block && block.type === "text" ? block.text : "";
}