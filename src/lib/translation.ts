import { translateAudioChunk as translateWithGemini } from "./gemini";

const DEEPGRAM_API_KEY = import.meta.env.VITE_DEEPGRAM_API_KEY;
const GROQ_API_KEY = import.meta.env.VITE_GROQ_API_KEY;

// Helper to convert base64 to Blob for API calls
const base64ToBlob = (base64: string, mimeType: string) => {
  const byteCharacters = atob(base64);
  const byteNumbers = new Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i);
  }
  const byteArray = new Uint8Array(byteNumbers);
  return new Blob([byteArray], { type: mimeType });
};

async function translateWithGroq(base64Audio: string, mimeType: string): Promise<string> {
    try {
        const blob = base64ToBlob(base64Audio, mimeType);
        const formData = new FormData();
        formData.append('file', blob, 'audio.webm');
        formData.append('model', 'whisper-large-v3');
        // 'translations' endpoint automatically translates to English, but we want Vietnamese
        // So we transcribe first, then use Gemini for text-to-text (high quota safety)
        formData.append('response_format', 'json');

        const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${GROQ_API_KEY}`
            },
            body: formData
        });

        if (!response.ok) throw new Error(`Groq API Error: ${response.statusText}`);
        const data = await response.json();
        const text = data.text;
        
        if (text) {
          const utf8Text = unescape(encodeURIComponent(text));
          return await translateWithGemini(btoa(utf8Text), "text/plain");
        }
        return "";
    } catch (err) {
        console.error("Groq Error:", err);
        return "";
    }
}

async function translateWithDeepgram(base64Audio: string, mimeType: string): Promise<string> {
    try {
        const blob = base64ToBlob(base64Audio, mimeType);
        const queryParams = new URLSearchParams({
            model: 'nova-2',
            smart_format: 'true',
            detect_language: 'true',
        });

        const response = await fetch(`https://api.deepgram.com/v1/listen?${queryParams.toString()}`, {
            method: 'POST',
            headers: {
                'Authorization': `Token ${DEEPGRAM_API_KEY}`,
                'Content-Type': mimeType
            },
            body: blob
        });

        if (!response.ok) throw new Error(`Deepgram API Error: ${response.statusText}`);
        const data = await response.json();
        const text = data.results?.channels[0]?.alternatives[0]?.transcript;
        
        if (text) {
            const utf8Text = unescape(encodeURIComponent(text));
            return await translateWithGemini(btoa(utf8Text), "text/plain");
        }
        return "";
    } catch (err) {
        console.error("Deepgram Error:", err);
        return "";
    }
}

export async function translateAudio(base64Audio: string, mimeType: string): Promise<string> {
  // 1. Try Groq (Fastest Whisper)
  if (GROQ_API_KEY) {
    const result = await translateWithGroq(base64Audio, mimeType);
    if (result) return result;
  }

  // 2. Try Deepgram
  if (DEEPGRAM_API_KEY) {
    const result = await translateWithDeepgram(base64Audio, mimeType);
    if (result) return result;
  }

  // 3. Fallback to Gemini Multimodal
  return await translateWithGemini(base64Audio, mimeType);
}
