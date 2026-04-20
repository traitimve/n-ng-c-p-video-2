import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

// Simple global rate limiter for 15 RPM (Free Tier Limit)
// We set a window of 60 seconds and allow max 14 calls to be safe.
// Set a safer MAX_RPM to stay well under the 15 RPM free tier limit.
const MAX_RPM = 10;
const REQUEST_WINDOW_MS = 60000;
const requestTimestamps: number[] = [];

async function checkRateLimit() {
  const now = Date.now();
  // Clean up old timestamps
  while (requestTimestamps.length > 0 && requestTimestamps[0] <= now - REQUEST_WINDOW_MS) {
    requestTimestamps.shift();
  }

  if (requestTimestamps.length >= MAX_RPM) {
    // If we've hit the limit, wait until the oldest request falls out of the window
    const firstRequestTime = requestTimestamps[0];
    const waitTime = (firstRequestTime + REQUEST_WINDOW_MS) - now + 1000; // Add 1s buffer
    
    if (waitTime > 0) {
      console.warn(`[Gemini Rate Limit] Reached ${MAX_RPM} RPM. Sleeping for ${Math.ceil(waitTime/1000)}s...`);
      await delay(waitTime);
      return checkRateLimit(); // Re-verify after waiting
    }
  }

  requestTimestamps.push(Date.now());
}

export async function translateAudioChunk(
  base64Audio: string, 
  mimeType: string, 
  retryCount = 0
): Promise<string> {
  // Guard: Skip if audio data is too small (likely silence/noise)
  if (!base64Audio || (mimeType !== "text/plain" && base64Audio.length < 800)) {
    return "";
  }

  try {
    await checkRateLimit();
    const currentModel = "gemini-1.5-flash"; 
    
    console.log(`[Gemini] Calling ${currentModel} (${mimeType}, Attempt ${retryCount + 1})...`);
    
    if (mimeType === "text/plain") {
        const textToTranslate = decodeURIComponent(escape(atob(base64Audio)));
        const response = await ai.models.generateContent({
            model: currentModel,
            contents: [{ 
                role: "user", 
                parts: [{ text: `Translate to Vietnamese naturally: ${textToTranslate}` }] 
            }],
            config: {
                temperature: 0.1,
                systemInstruction: "You are a professional translator. Output ONLY translation.",
            }
        });
        return response.text?.trim() || "";
    }

    const response = await ai.models.generateContent({
      model: currentModel,
      contents: [
        {
          inlineData: {
            data: base64Audio,
            mimeType: mimeType,
          },
        },
        {
            text: "Dịch audio sang Tiếng Việt tự nhiên. Chỉ in kết quả."
        }
      ],
      config: {
        temperature: 0.1,
        systemInstruction: "You are an expert real-time interpreter into Vietnamese. Output ONLY translated text. If silent, return empty string.",
      }
    });

    return response.text?.trim() || "";
  } catch (error: any) {
    const errorStr = JSON.stringify(error).toLowerCase();
    const isQuotaError = errorStr.includes("quota") || errorStr.includes("429") || errorStr.includes("exhausted");
    
    if (isQuotaError) {
      console.error("[Gemini Quota Error DETECTED]");
      if (retryCount < 1) {
        const backoff = 10000 + Math.random() * 5000; // 10-15s backoff
        console.warn(`[Gemini] Quota hit. Backing off for ${Math.round(backoff/1000)}s...`);
        await delay(backoff);
        return translateAudioChunk(base64Audio, mimeType, retryCount + 1);
      }
      return "⚠️ Hệ thống đang tạm nghỉ (Quá tải API Free)...";
    }
    
    console.error("[Gemini API Error]:", error);
    return "";
  }
}
