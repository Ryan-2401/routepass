// 서버에서만 읽는 API 키. 키가 없으면 해당 기능은 데모/생략으로 동작합니다.
// 키는 .env.local 파일에만 넣고 GitHub에 절대 올리지 마세요.
import "server-only";

export const env = {
  geminiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-flash-latest",
  // 기본 모델이 붐빌 때 차례로 시도할 모델 (쉼표로 구분)
  geminiFallbackModels: (process.env.GEMINI_FALLBACK_MODELS || "gemini-flash-lite-latest")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean),
  // Gemini가 붐빌 때 쓰는 예비 AI (선택). 있으면 자동으로 사용
  groqKey: process.env.GROQ_API_KEY || "",
  tavilyKey: process.env.TAVILY_API_KEY || "",
  serpApiKey: process.env.SERPAPI_KEY || "",
  travelpayoutsToken: process.env.TRAVELPAYOUTS_TOKEN || "",
  dataGoKrKey: process.env.DATA_GO_KR_KEY || "",
  contactEmail: process.env.CONTACT_EMAIL || "student-project@example.com",
};

export function keyStatus() {
  return {
    gemini: !!env.geminiKey,
    groq: !!env.groqKey,
    tavily: !!env.tavilyKey,
    serpapi: !!env.serpApiKey,
    travelpayouts: !!env.travelpayoutsToken,
    mofa: !!env.dataGoKrKey,
    model: env.geminiFallbackModels[0] ?? env.geminiModel,
  };
}
